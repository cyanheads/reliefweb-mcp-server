/**
 * @fileoverview Classification and message-building for ReliefWeb HTTP failures — folds
 * ReliefWeb's own JSON error text into the thrown error so it survives to the tool error
 * response, and tells a rejected query apart from a service problem.
 * @module services/reliefweb/upstream-errors
 */

import { STATUS_CODES } from 'node:http';
import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';

const errorBody = z.object({ error: z.object({ message: z.string().trim().min(1) }) });

/** Override the transient upstream_error hint for permanent failures. */
export const nonRetryable = {
  retryable: false,
  recovery: {
    hint: 'Do not retry automatically. Check ReliefWeb availability and the API response before retrying.',
  },
} as const;

/** Carry only the retry fields the tool can act on. */
export function upstreamErrorData(error: unknown) {
  const { retryAfter, retryable } = error instanceof McpError ? (error.data ?? {}) : {};
  return {
    ...(typeof retryAfter === 'number' &&
      Number.isFinite(retryAfter) &&
      retryAfter >= 0 && { retryAfter }),
    ...(retryable === false && nonRetryable),
  };
}

/** Rebuild the status message without the URL, keeping the captured response on the logged cause. */
export function upstreamHttpError(
  error: McpError,
  data: Record<string, unknown>,
  appName: string,
  code = error.code,
): McpError {
  const detail = parseReliefWebErrorMessage(error.data?.body, appName);
  const status = error.data?.status;
  const statusText = error.data?.statusText;
  const label =
    typeof status === 'number' && statusText && statusText === STATUS_CODES[status]
      ? ` ${statusText}`
      : '';
  const message = `ReliefWeb returned HTTP ${status}${label}.`;
  return new McpError(
    code,
    detail ? `${message} ${detail}` : message,
    { ...upstreamErrorData(error), ...data, ...(detail && { upstreamMessage: detail }) },
    { cause: error },
  );
}

/** Normalize once, after retry classification. Preserve HTTP codes for rejected queries and GET misses. */
export function upstreamFailure(
  error: unknown,
  data: Record<string, unknown>,
  appName: string,
  operation: 'search' | 'lookup' | 'item',
): McpError {
  if (error instanceof McpError && error.data?.reason === 'upstream_error') return error;
  if (error instanceof McpError && typeof error.data?.status === 'number') {
    const missing = error.code === JsonRpcErrorCode.NotFound;
    const rejected = isRejectedQueryError(error);
    const preserve = (operation === 'item' && missing) || (operation === 'search' && rejected);
    return upstreamHttpError(
      error,
      {
        ...data,
        reason: 'upstream_error',
        ...(!preserve && (missing || rejected) && nonRetryable),
      },
      appName,
      preserve ? error.code : JsonRpcErrorCode.ServiceUnavailable,
    );
  }
  const timedOut = error instanceof McpError && error.code === JsonRpcErrorCode.Timeout;
  return new McpError(
    JsonRpcErrorCode.ServiceUnavailable,
    timedOut ? 'ReliefWeb request timed out.' : 'Could not reach the ReliefWeb API.',
    { ...data, reason: 'upstream_error' },
    { cause: error },
  );
}

/**
 * True when ReliefWeb rejected the request itself rather than failing to serve it. These
 * are the caller's to fix: an identical retry is rejected identically, so they must not
 * carry the wait-and-retry guidance that a 5xx, timeout, or rate-limit block earns. Auth
 * and rate-limit statuses stay on the service contract — neither is a query the caller
 * can correct, though both still surface ReliefWeb's own explanation in the message.
 */
export function isRejectedQueryError(err: unknown): boolean {
  if (!(err instanceof McpError)) return false;
  return (
    err.code === JsonRpcErrorCode.InvalidParams ||
    err.code === JsonRpcErrorCode.InvalidRequest ||
    err.code === JsonRpcErrorCode.ValidationError
  );
}

/** ReliefWeb's own explanation of a failure, when `upstreamHttpError` captured one. */
function upstreamDetail(err: unknown): string | undefined {
  const detail = err instanceof McpError ? err.data?.upstreamMessage : undefined;
  return typeof detail === 'string' && detail.length > 0 ? detail : undefined;
}

/**
 * Tool-facing message for a rejected query, quoting ReliefWeb's explanation when it sent
 * one. `subject` names what was being queried (e.g. `'reports'`).
 */
export function rejectedQueryMessage(subject: string, err: unknown): string {
  const detail = upstreamDetail(err);
  return detail
    ? `ReliefWeb rejected the ${subject} query: ${detail}`
    : `ReliefWeb rejected the ${subject} query.`;
}

/**
 * Tool-facing message for a service-side failure, appending ReliefWeb's explanation when it
 * sent one. A 403 names an unapproved appname and a 429 names the limit that was hit — the
 * error text path renders only `message` plus the recovery hint, so a detail left anywhere
 * in `data` is invisible to a client reading `content[]`.
 */
export function upstreamErrorMessage(message: string, err: unknown): string {
  if (err instanceof McpError && err.data?.reason === 'upstream_error') return err.message;
  const detail = upstreamDetail(err);
  return detail ? `${message} ${detail}` : message;
}

/** Extracts `error.message` from ReliefWeb's JSON error envelope, when the body carries one. */
function parseReliefWebErrorMessage(body: unknown, appName: string): string | undefined {
  if (typeof body !== 'string' || !body.trimStart().startsWith('{')) return;
  try {
    const parsed = errorBody.safeParse(JSON.parse(body));
    if (!parsed.success) return;
    const { message } = parsed.data.error;
    if (message.includes(appName) || message.includes(encodeURIComponent(appName))) return;
    if (message.includes('://') && message.includes('?')) return;
    if (
      /[<>\r\n@]|(?:appname|authorization|api[_-]?key|token|password)\s*[:=]|bearer\s/i.test(
        message,
      )
    )
      return;
    return message;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return;
  }
}
