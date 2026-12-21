/**
 * @fileoverview ReliefWeb term and date aggregations on report searches.
 * @module services/reliefweb/report-facets
 */
import { z } from '@cyanheads/mcp-ts-core';

/** Report fields with server-side bucket limits. */
export const termField = z.enum([
  'source.shortname',
  'source.type.name',
  'country.iso3',
  'primary_country.iso3',
  'format.name',
  'theme.name',
  'disaster_type.name',
]);

/** Date histograms reject a limit on the wire. */
export type FacetQuery =
  | { field: z.infer<typeof termField>; limit: number }
  | { field: 'date.original'; interval: 'year' | 'month' };

const bucket = z.object({
  value: z.string().describe('Term or start of the date interval.'),
  count: z.int().nonnegative().describe('Matching reports in this bucket.'),
});
const metadata = {
  missing: z
    .int()
    .nonnegative()
    .nullish()
    .describe('Matching reports without this field, when known.'),
  more: z.boolean().nullish().describe('Whether additional buckets exist, when known.'),
};
const rawFacets = z
  .record(z.string(), z.object({ data: z.array(bucket).nullish(), ...metadata }).nullish())
  .nullish();

/** Each requested key is present. Missing measurements are omitted. */
export const reportFacets = z.partialRecord(
  z.enum([...termField.options, 'date.original']),
  z.object({
    buckets: z
      .array(bucket)
      .optional()
      .describe('Buckets in ReliefWeb order. Omitted if unavailable.'),
    ...metadata,
  }),
);

/** Preserve upstream truncation and flag any additional buckets cut locally. */
export function normalizeFacets(
  raw: unknown,
  requests: (FacetQuery & { limit: number })[],
): z.infer<typeof reportFacets> {
  const facets: z.infer<typeof reportFacets> = Object.create(null);
  const source = rawFacets.parse(raw);
  for (const { field, limit } of requests) {
    const { data, missing, more: upstreamMore } = source?.[field] ?? {};
    const truncated = field === 'date.original' && data && data.length > limit;
    const buckets = truncated ? data.slice(0, limit) : data;
    const more = truncated ? true : upstreamMore;
    if (field === 'country.iso3' || field === 'primary_country.iso3') {
      for (const entry of buckets ?? []) entry.value = entry.value.toUpperCase();
    }
    facets[field] = {
      ...(buckets ? { buckets } : {}),
      ...(missing != null ? { missing } : {}),
      ...(more != null ? { more } : {}),
    };
  }
  return facets;
}
