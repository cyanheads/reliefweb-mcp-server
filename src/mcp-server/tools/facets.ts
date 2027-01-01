/**
 * @fileoverview Endpoint-specific search facet contracts and presentation.
 * @module mcp-server/tools/facets
 */
import { type Context, z } from '@cyanheads/mcp-ts-core';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import {
  type FacetRequest,
  type Facets,
  facetFields,
  facetResult,
} from '@/services/reliefweb/search-facets.js';
import { clampLimit, limitSchema } from './limits.js';

const maxBuckets = 100;
const bucketLimit = limitSchema(maxBuckets)
  .default(10)
  .describe(
    'Buckets to return (default 10, maximum 100). Larger limits are clamped with a notice or rejected in strict mode.',
  );

/** Keep term and date alternatives distinct in the advertised schema. */
export function facetSchemas<const E extends keyof typeof facetFields>(endpoint: E) {
  const { terms, date } = facetFields[endpoint];
  const intervals =
    endpoint === 'jobs' ? (['year', 'month', 'week'] as const) : (['year', 'month'] as const);
  const input = z
    .array(
      z
        .discriminatedUnion('field', [
          z
            .strictObject({
              field: z.enum(terms).describe('Group by this term.'),
              limit: bucketLimit,
            })
            .describe('Term counts.'),
          z
            .strictObject({
              field: z.literal(date).describe('Group by this date.'),
              interval: z.enum(intervals).default('year').describe('Time interval, default year.'),
              limit: bucketLimit,
            })
            .describe('Date counts, newest intervals first.'),
        ])
        .describe('One breakdown.'),
    )
    .refine(
      (entries) => new Set(entries.map((e) => e.field)).size === entries.length,
      'Request each facet field only once.',
    )
    .optional()
    .describe(
      `Count all matches alongside this page. Request each field once. Only ${date} takes an interval. Date limits keep the newest buckets first.`,
    );
  const output = z
    .partialRecord(z.enum([...terms, date]), facetResult)
    .optional()
    .describe('Requested counts by field across all matches. Omitted measurements are unknown.');
  return { input, output };
}

/** Apply each field limit independently of the page limit. */
export function resolveFacets(
  requests: FacetRequest[] | undefined,
  tool: string,
  ctx: Context,
  notices: string[],
) {
  if (!requests?.length) return {};
  return {
    facets: requests.map((facet) => {
      const { limit, clampNotice } = clampLimit(facet.limit, maxBuckets, tool, ctx, facet.field);
      if (clampNotice) notices.push(`${facet.field}: ${clampNotice}`);
      return { ...facet, limit };
    }),
  };
}

/** Distinguish empty counts from missing measurements on the text surface. */
export function renderFacets(facets: Facets | undefined) {
  const lines: string[] = [];
  for (const [field, facet] of Object.entries(facets ?? {})) {
    lines.push(
      `\n**${escapeMarkdownInline(field)}** missing=${facet.missing ?? 'unknown'}, more=${facet.more ?? 'unknown'}`,
    );
    if (!facet.buckets) lines.push('Buckets unavailable.');
    else if (!facet.buckets.length) lines.push('No buckets.');
    else
      for (const { value, count } of facet.buckets)
        lines.push(`- ${escapeMarkdownInline(value)}: ${count}`);
  }
  return lines;
}
