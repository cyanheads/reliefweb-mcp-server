/**
 * @fileoverview Resolve organization names against a complete, archive-inclusive ReliefWeb directory.
 * @module services/reliefweb/source-directory
 */
import { type Context, z } from '@cyanheads/mcp-ts-core';
import { McpError, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { postReliefWeb } from './reliefweb-request.js';
import type { FilterCondition } from './types.js';

const PAGE_SIZE = 1000;
const DIRECTORY_TTL_MS = 6 * 60 * 60 * 1000;
const LOOKUP_MS = 8000;
const sourceFields = z.object({
  id: z.int().positive().optional(),
  name: z.string().trim().min(1),
  shortname: z.string().trim().min(1),
});
type Index = Map<string, Map<number, string>>;
type Loading = { controller: AbortController; result: Promise<Index>; readers: number };

/** Additional metadata returned alongside a source-filtered page. */
export interface SourceMetadata {
  sourceEcho?: string;
  sourceNotice?: string;
}

function key(value: string) {
  // Drop combining marks before normalization and those introduced by decomposing accented letters.
  return value
    .replace(/\p{M}/gu, '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[’‘]/g, "'")
    .replace(/[“”„‟«»]/g, '"')
    .replace(/[\p{Pd}−]/gu, '-')
    .replace(/\s+/g, ' ')
    .replace(/ ?([,-]) ?/g, '$1')
    .trim()
    .toLowerCase();
}

function resolveGroups(index: Index, input: string) {
  const whole = index.get(key(input));
  return whole ? [whole] : input.split(',').map((part) => index.get(key(part)));
}

function incomplete() {
  return serviceUnavailable('ReliefWeb returned an incomplete source directory.');
}

async function load(ctx: Context, deadlineMs: number) {
  const index: Index = new Map();
  let expected: number | undefined;
  let lastId = 0;
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = await postReliefWeb(
      'sources',
      {
        preset: 'analysis',
        fields: { include: ['id', 'name', 'shortname'] },
        sort: ['id:asc'],
        limit: PAGE_SIZE,
        offset,
      },
      ctx,
      deadlineMs,
    );
    expected ??= page.totalCount;
    if (
      !expected ||
      page.totalCount !== expected ||
      page.data.length !== Math.min(PAGE_SIZE, expected - offset)
    )
      throw incomplete();
    for (const { id, fields } of page.data) {
      const parsed = sourceFields.safeParse(fields);
      if (
        !parsed.success ||
        id <= lastId ||
        (parsed.data.id !== undefined && parsed.data.id !== id)
      )
        throw incomplete();
      lastId = id;
      const { name, shortname } = parsed.data;
      for (const label of [name, shortname]) {
        const folded = key(label);
        if (!folded) throw incomplete();
        const matches = index.get(folded) ?? new Map<number, string>();
        matches.set(id, shortname);
        index.set(folded, matches);
      }
    }
    if (offset + page.data.length === expected) return index;
  }
}

/** One shared snapshot per service. The last departing reader cancels any outstanding refresh. */
export class SourceDirectory {
  private snapshot?: { index: Index; expiresMs: number };
  private loading: Loading | undefined;

  private async read(ctx: Context, deadlineMs: number) {
    ctx.signal.throwIfAborted();
    if (this.snapshot && Date.now() < this.snapshot.expiresMs) return this.snapshot.index;
    if (!this.loading) {
      const controller = new AbortController();
      const result = load(
        { ...ctx, signal: controller.signal },
        Math.min(deadlineMs, Date.now() + LOOKUP_MS),
      )
        .then((index) => {
          controller.signal.throwIfAborted();
          this.snapshot = { index, expiresMs: Date.now() + DIRECTORY_TTL_MS };
          return index;
        })
        .finally(() => {
          if (this.loading?.controller === controller) this.loading = undefined;
        });
      this.loading = { controller, result, readers: 0 };
    }
    const active = this.loading;
    active.readers++;
    const cancelled = Promise.withResolvers<never>();
    const abort = () => cancelled.reject(ctx.signal.reason);
    ctx.signal.addEventListener('abort', abort, { once: true });
    try {
      return await Promise.race([active.result, cancelled.promise]);
    } finally {
      ctx.signal.removeEventListener('abort', abort);
      if (--active.readers === 0 && this.loading === active) {
        this.loading = undefined;
        active.controller.abort(ctx.signal.reason);
      }
    }
  }

  /** Append all source predicates together or preserve the original analyzed search intact. */
  async apply(
    source: string,
    conditions: FilterCondition[],
    ctx: Context,
    deadlineMs: number,
  ): Promise<SourceMetadata> {
    const fallback = (reason: string) => {
      conditions.push({ field: 'source.shortname', value: source });
      return {
        sourceNotice: `${reason} Used a broader word search on source short names. Check reliefweb_list_sources for the full or short name.`,
      };
    };
    let index: Index;
    try {
      index = await this.read(ctx, deadlineMs);
    } catch (error) {
      ctx.signal.throwIfAborted();
      if (!(error instanceof McpError)) throw error;
      return fallback('The ReliefWeb source directory was unavailable.');
    }
    ctx.signal.throwIfAborted();
    const groups = resolveGroups(index, source);
    const predicates: FilterCondition[] = [];
    const echoes: string[] = [];
    for (const matches of groups) {
      if (!matches) return fallback('At least one source name had no exact directory match.');
      const ids = [...matches.keys()];
      predicates.push(
        ids.length === 1
          ? { field: 'source.id', value: ids[0] as number }
          : { field: 'source.id', operator: 'OR', value: ids },
      );
      const names = new Set(matches.values());
      if (names.size === 1) echoes.push(...names);
    }
    for (const predicate of predicates) conditions.push(predicate);
    if (echoes.length !== groups.length) return { sourceEcho: source };
    // A short name can belong to several organizations or contain a list separator.
    const echo = echoes.join(',');
    const replay = resolveGroups(index, echo);
    const equivalent =
      groups.length === replay.length &&
      groups.every((group, i) => {
        const resolved = replay[i];
        return (
          group &&
          resolved &&
          group.size === resolved.size &&
          [...group.keys()].every((id) => resolved.has(id))
        );
      });
    return { sourceEcho: equivalent ? echo : source };
  }
}
