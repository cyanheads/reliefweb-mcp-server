/**
 * @fileoverview Startup limit policy and per-call clamping with composable notices.
 * @module mcp-server/tools/limits
 */
import { type Context, z } from '@cyanheads/mcp-ts-core';
import { createCounter } from '@cyanheads/mcp-ts-core/utils';
import { getLimitConfig } from '@/config/server-config.js';

/** ReliefWeb's ceiling for a search or reference-list page. */
export const SEARCH_MAX_LIMIT = 1000;

const clampLimits = getLimitConfig().clampLimits;
const clamps = createCounter(
  'reliefweb.limit.clamps',
  'Page and facet limits reduced to the supported ceiling',
  '{clamps}',
);

/** Positive integer schema; the startup switch controls only its upper bound. */
export function limitSchema(maximum: number) {
  const schema = z.number().int().min(1);
  return clampLimits ? schema : schema.max(maximum);
}

/** Applies the same startup policy and telemetry to page and facet ceilings. */
export function clampLimit(
  requested: number,
  maximum: number,
  tool: string,
  ctx: Context,
  field?: string,
) {
  const limit = clampLimits ? Math.min(requested, maximum) : requested;
  const clampNotice =
    limit < requested ? `Requested limit ${requested}; applied limit ${limit}.` : undefined;
  if (clampNotice) {
    ctx.log.info(field ? 'ReliefWeb facet limit clamped' : 'ReliefWeb page limit clamped', {
      tool,
      requested,
      applied: limit,
      ...(field ? { field } : {}),
    });
    clamps.add(1, { tool, maximum });
  }
  return { limit, clampNotice };
}

/** Applies the page ceiling before work and composes its disclosure with later guidance. */
export function resolveLimit(requested: number, maximum: number, tool: string, ctx: Context) {
  const { limit, clampNotice } = clampLimit(requested, maximum, tool, ctx);
  const notice = (message?: string) => {
    const text = [clampNotice, message].filter(Boolean).join(' ');
    if (text) ctx.enrich.notice(text);
  };
  notice();
  return { limit, notice };
}
