/**
 * @fileoverview ReliefWeb term and date aggregations across filtered search results.
 * @module services/reliefweb/search-facets
 */
import { z } from '@cyanheads/mcp-ts-core';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { nonRetryable } from './upstream-errors.js';

/** Supported buckets per endpoint. Only job posting dates support weeks. */
export const facetFields = {
  reports: {
    terms: [
      'source.shortname',
      'source.type.name',
      'country.iso3',
      'primary_country.iso3',
      'format.name',
      'theme.name',
      'disaster_type.name',
    ],
    date: 'date.original',
  },
  jobs: {
    terms: [
      'source.shortname',
      'source.type.name',
      'country.iso3',
      'type.name',
      'career_categories.name',
      'experience.name',
      'theme.name',
    ],
    date: 'date.created',
  },
  training: {
    terms: [
      'source.shortname',
      'source.type.name',
      'country.iso3',
      'format.name',
      'cost',
      'type.name',
      'career_categories.name',
      'theme.name',
      'training_language.name',
    ],
    date: 'date.start',
  },
  disasters: {
    terms: ['type.name', 'primary_type.name', 'country.iso3', 'status'],
    date: 'date.event',
  },
} as const;
type Fields = (typeof facetFields)[keyof typeof facetFields];

/** The caller's limit applies locally to dates. */
export type FacetRequest = { limit: number } & (
  | { field: Fields['terms'][number] }
  | { field: Fields['date']; interval: 'year' | 'month' | 'week' }
);

/** ReliefWeb accepts a limit only for terms. */
export function facetQuery(requests: FacetRequest[] | undefined) {
  if (!requests?.length) return {};
  return {
    facets: requests.map((f) =>
      'interval' in f ? { field: f.field, interval: f.interval, sort: 'value:desc' as const } : f,
    ),
  };
}

/** Wire shape after stripping date limits. */
export type FacetQuery = NonNullable<ReturnType<typeof facetQuery>['facets']>[number];

const bucket = z.object({
  value: z.string().describe('Term or start of the date interval.'),
  count: z.int().nonnegative().describe('Matching records in this bucket.'),
});
const metadata = {
  missing: z
    .int()
    .nonnegative()
    .nullish()
    .describe('Matching records without this field, when known.'),
  more: z.boolean().nullish().describe('Whether additional buckets exist, when known.'),
};
const rawFacets = z
  .record(z.string(), z.object({ data: z.array(bucket).nullish(), ...metadata }).nullish())
  .nullish();

/** Missing measurements are omitted. */
export const facetResult = z.object({
  buckets: z
    .array(bucket)
    .optional()
    .describe('Terms in ReliefWeb order or newest dates first. Omitted if unavailable.'),
  ...metadata,
});

/** Every requested key is present even if its measurements are unavailable. */
export type Facets = Partial<Record<FacetRequest['field'], z.infer<typeof facetResult>>>;

/** Preserve upstream truncation and flag any additional buckets cut locally. */
export function normalizeFacets(raw: unknown, requests: FacetRequest[]): Facets {
  const facets: Facets = Object.create(null);
  const source = rawFacets.safeParse(raw);
  if (!source.success)
    throw serviceUnavailable('ReliefWeb returned malformed facet data.', {
      reason: 'upstream_error',
      ...nonRetryable,
    });
  for (const { field, limit } of requests) {
    const { data, missing, more: upstreamMore } = source.data?.[field] ?? {};
    const truncated = field.startsWith('date.') && data && data.length > limit;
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
