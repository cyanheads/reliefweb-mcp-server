/**
 * @fileoverview ReliefWeb API v2 transport. Retry the entire exchange within the caller's budget.
 * @module services/reliefweb/reliefweb-request
 */

import { type Context, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode, McpError, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { fetchWithTimeout, withRetry } from '@cyanheads/mcp-ts-core/utils';
import { getServerConfig } from '@/config/server-config.js';
import {
  type ContentType,
  type RawFields,
  type ReliefWebQuery,
  rawFields,
  recordId,
} from './types.js';
import { nonRetryable, upstreamFailure } from './upstream-errors.js';

const BASE_URL = 'https://api.reliefweb.int/v2';
const ATTEMPT_MS = 20_000;

/** Absolute expiry in epoch milliseconds. Pass the same value through each leg of a chained operation. */
export function reliefWebDeadlineMs(): number {
  return Date.now() + 45_000;
}

const schemas: { [K in ContentType]: z.ZodType<RawFields[K]> } = rawFields;
const envelope = z.object({
  data: z.array(z.object({ id: recordId.nullish(), fields: z.unknown() })).optional(),
  embedded: z.object({ facets: z.unknown().optional() }).nullish(),
  count: z.int().nonnegative().optional(),
  totalCount: z.int().nonnegative().optional(),
});

function malformed(kind: 'JSON' | 'response') {
  return serviceUnavailable(`ReliefWeb returned malformed ${kind}.`, {
    reason: 'upstream_error',
    ...nonRetryable,
  });
}

function parseEnvelope<K extends ContentType>(text: string, contentType: K, request: Request) {
  if (/^\s*<(!DOCTYPE\s+html|html[\s>])/i.test(text)) {
    throw serviceUnavailable('ReliefWeb returned HTML instead of JSON.', {
      reason: 'upstream_error',
    });
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) throw malformed('JSON');
    throw error;
  }
  const result = envelope.safeParse(value);
  if (!result.success) throw malformed('response');
  const { data, count, totalCount, embedded } = result.data;
  const length = data?.length ?? 0;
  if (count !== undefined && count !== length) throw malformed('response');
  if (request.method === 'POST' && request.lookup === undefined) {
    const { offset = 0, limit } = request.query;
    if (
      totalCount === undefined ||
      length > Math.max(0, totalCount - offset) ||
      (limit !== undefined && length > limit) ||
      (!length && limit !== 0 && offset < totalCount)
    )
      throw malformed('response');
  } else if (
    length > 1 ||
    (!data && totalCount !== 0) ||
    (totalCount !== undefined && totalCount !== length)
  ) {
    throw malformed('response');
  }
  const key = request.method === 'GET' ? request.id : request.lookup;
  const rows = (data ?? []).map((row) => {
    const fields = schemas[contentType].safeParse(row.fields);
    if (!fields.success) throw malformed('response');
    const id = row.id ?? fields.data.id;
    if (!id || (fields.data.id != null && id !== fields.data.id)) throw malformed('response');
    if (typeof key === 'number' && id !== key) throw malformed('response');
    if (
      typeof key === 'string' &&
      'iso3' in fields.data &&
      fields.data.iso3 &&
      fields.data.iso3.toLowerCase() !== key
    )
      throw malformed('response');
    return { id, fields: fields.data };
  });
  return { data: rows, totalCount, embedded };
}

type Request =
  | { method: 'POST'; query: ReliefWebQuery; lookup?: number | string }
  | { method: 'GET'; id: number; profile: 'full' | 'list' | 'minimal' };

async function request<K extends ContentType>(
  contentType: K,
  input: Request,
  ctx: Context,
  deadlineMs: number,
) {
  ctx.signal.throwIfAborted();
  const config = getServerConfig();
  const appName = encodeURIComponent(config.appName);
  const url =
    input.method === 'POST'
      ? `${BASE_URL}/${contentType}?appname=${appName}`
      : `${BASE_URL}/${contentType}/${input.id}?appname=${appName}&profile=${input.profile}${contentType === 'disasters' ? '&preset=analysis' : ''}`;
  const options =
    input.method === 'POST'
      ? {
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(input.query),
        }
      : { headers: { Accept: 'application/json' }, expectedStatuses: [404] };
  const remaining = deadlineMs - Date.now();
  if (remaining <= 0)
    throw serviceUnavailable('ReliefWeb request timed out.', { reason: 'upstream_error' });
  try {
    return await withRetry(
      async ({ signal }) => {
        const response = await fetchWithTimeout(url, ATTEMPT_MS, ctx, {
          ...options,
          method: input.method,
          signal,
        });
        const text = await response.text();
        ctx.signal.throwIfAborted();
        return parseEnvelope(text, contentType, input);
      },
      {
        operation: `reliefweb.${contentType}.${input.method.toLowerCase()}`,
        context: ctx,
        signal: ctx.signal,
        deadlineMs: remaining,
      },
    );
  } catch (error) {
    ctx.signal.throwIfAborted();
    throw upstreamFailure(
      error,
      input.method === 'GET' ? { contentType, id: input.id } : { contentType },
      config.appName,
      input.method === 'GET' ? 'item' : input.lookup === undefined ? 'search' : 'lookup',
    );
  }
}

/** Single-record searches, including archived records that the item endpoint cannot resolve. */
export async function postReliefWebDetail<K extends 'countries' | 'jobs' | 'training'>(
  contentType: K,
  filter: { field: 'id'; value: number } | { field: 'iso3.exact'; value: string },
  ctx: Context,
) {
  const query: ReliefWebQuery = { filter, profile: 'full', limit: 1 };
  // The item endpoint returns 404 for expired listings. Analysis includes the archive.
  if (filter.field === 'id') query.preset = 'analysis';
  const { data } = await request(
    contentType,
    { method: 'POST', query, lookup: filter.value },
    ctx,
    reliefWebDeadlineMs(),
  );
  return data[0] ?? null;
}

/** Read-only page query. An empty page may omit data, but never its match count. */
export async function postReliefWeb<K extends ContentType>(
  contentType: K,
  query: ReliefWebQuery,
  ctx: Context,
  deadlineMs = reliefWebDeadlineMs(),
) {
  const result = await request(contentType, { method: 'POST', query }, ctx, deadlineMs);
  if (result.totalCount === undefined) throw malformed('response');
  return { ...result, totalCount: result.totalCount };
}

/** An item endpoint reports a missing record with either HTTP 404 or an empty data array. */
export async function getReliefWeb<K extends ContentType>(
  contentType: K,
  id: number,
  profile: 'full' | 'list' | 'minimal',
  ctx: Context,
  deadlineMs = reliefWebDeadlineMs(),
) {
  try {
    const result = await request(contentType, { method: 'GET', id, profile }, ctx, deadlineMs);
    return result.data[0] ?? null;
  } catch (error) {
    if (error instanceof McpError && error.code === JsonRpcErrorCode.NotFound) return null;
    throw error;
  }
}
