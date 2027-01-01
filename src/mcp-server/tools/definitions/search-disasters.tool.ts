/**
 * @fileoverview Search ReliefWeb disasters by type, country, status, and GLIDE number.
 * @module mcp-server/tools/definitions/search-disasters
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import { countryCodesInput, parseCountryCodes } from '@/mcp-server/tools/country-codes.js';
import { dateBound, resolveBound } from '@/mcp-server/tools/date-bound.js';
import { facetSchemas, renderFacets, resolveFacets } from '@/mcp-server/tools/facets.js';
import { limitSchema, resolveLimit, SEARCH_MAX_LIMIT } from '@/mcp-server/tools/limits.js';
import { pagedPastEndNotice } from '@/mcp-server/tools/pagination.js';
import { renderPlainTextNotice } from '@/mcp-server/tools/plain-text-notice.js';
import { normalizePhrases } from '@/mcp-server/tools/search-input.js';
import { getReliefWebService } from '@/services/reliefweb/reliefweb-service.js';
import {
  isRejectedQueryError,
  rejectedQueryMessage,
  upstreamErrorData,
  upstreamErrorMessage,
} from '@/services/reliefweb/upstream-errors.js';
import {
  DISASTER_STATUSES,
  DISASTER_TYPES,
  resolveDisasterType,
  resolveVocabulary,
  unknownValueMessage,
} from '@/services/reliefweb/vocabularies.js';

const facetsSchema = facetSchemas('disasters');

export const reliefwebSearchDisasters = tool('reliefweb_search_disasters', {
  title: 'Search ReliefWeb Disasters',
  description:
    'Search active and historical disasters on ReliefWeb by type, country, status, date range, and GLIDE number. Default preset covers alert, ongoing, and past disasters. Use include_archived=true to reach alert-archive entries as well, for historical research. Returns IDs suitable for use with reliefweb_get_disaster and as disaster_id filter in reliefweb_search_reports.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  inputAliases: { query: 'text', type: 'disaster_type' },
  input: z.object({
    facets: facetsSchema.input,
    text: z
      .string()
      .optional()
      .describe(
        'Search disaster name and description. Terms use AND by default. Use double quotes for phrases, OR for alternatives and -word to exclude a word.',
      ),
    country: countryCodesInput('disasters'),
    disaster_type: z
      .string()
      .optional()
      .describe(
        `A complete name matches a whole tag, ignoring case, spacing and punctuation. Choose from ${DISASTER_TYPES.join(', ')}. Flood excludes disasters tagged only Flash Flood. Words from these names also search across tags, so Cyclone finds both Tropical Cyclone and Extratropical Cyclone.`,
      ),
    status: z
      .string()
      .optional()
      .describe(
        'Disaster status filter. One of: alert (newly declared), ongoing, past (resolved), alert-archive. Separate multiple values with commas; case, spacing, and punctuation are ignored, and any other value is rejected with the valid list. alert-archive is only reachable with include_archived=true — asking for it without that returns nothing.',
      ),
    glide: z
      .string()
      .optional()
      .describe(
        'Primary GLIDE number (global disaster identifier) for cross-system matching. A complete identifier such as EQ-2025-000043-THA also matches related GLIDE numbers, ignoring case.',
      ),
    date_from: dateBound.describe(
      'Earliest ReliefWeb page creation date. Use event_from for the event itself. Filters on date.created. A bare calendar date such as 2024-01-15 is accepted and resolves to start of that day in UTC; a datetime carrying any offset is resolved to UTC.',
    ),
    date_to: dateBound.describe(
      'Latest ReliefWeb page creation date. Use event_to for the event itself. Pair with date_from for a date range. A bare calendar date resolves to end of that day in UTC, so the range covers it in full; a datetime carrying any offset is resolved to UTC.',
    ),
    event_from: dateBound.describe(
      'Earliest event date (date.event). Use a calendar date for start of day UTC or an ISO 8601 datetime.',
    ),
    event_to: dateBound.describe(
      'Latest event date (date.event). Use a calendar date through 23:59:59 UTC or an ISO 8601 datetime.',
    ),
    sort: z
      .string()
      .optional()
      .describe(
        'Sort order. Use date.created:desc for newest pages first (default), date.event:desc for latest events, date.created:asc for oldest, score:desc for relevance.',
      ),
    include_archived: z
      .boolean()
      .optional()
      .describe(
        'Include alert-archive disasters in results, alongside alert, ongoing, and past. Uses preset=analysis. Off by default.',
      ),
    limit: limitSchema(SEARCH_MAX_LIMIT)
      .default(10)
      .describe(
        'Number of results to return (1–1000, default 10). Larger integers are clamped to 1000 with a notice when clamping is enabled; otherwise they are rejected. Each call counts against the 1,000-calls/day quota.',
      ),
    offset: z
      .number()
      .int()
      .min(0)
      .default(0)
      .describe(
        'Zero-based offset for pagination. Use with limit and the totalCount enrichment field to page through results.',
      ),
  }),
  output: z.object({
    facets: facetsSchema.output,
    items: z
      .array(
        z
          .object({
            id: z.number().describe('ReliefWeb numeric disaster ID.'),
            name: z.string().describe('Disaster name.'),
            status: z
              .string()
              .optional()
              .describe('Disaster status: alert, ongoing, past, or alert-archive.'),
            glide: z.string().optional().describe('GLIDE number for cross-system correlation.'),
            relatedGlides: z
              .array(z.string())
              .optional()
              .describe('Complete related GLIDE numbers.'),
            dateEvent: z.string().optional().describe('Event date (ISO 8601), when available.'),
            dateCreated: z.string().optional().describe('ReliefWeb index date (ISO 8601).'),
            primaryCountry: z.string().optional().describe('Primary affected country.'),
            primaryCountryIso3: z
              .string()
              .optional()
              .describe(
                'Uppercase ISO3 code of the primary affected country — the form the country filters and reliefweb_get_country take.',
              ),
            countries: z
              .array(z.string())
              .optional()
              .describe('All countries tagged on this disaster.'),
            countryIso3s: z
              .array(z.string())
              .optional()
              .describe(
                'Uppercase ISO3 codes of the countries tagged on this disaster — the form the country filters and reliefweb_get_country take.',
              ),
            types: z.array(z.string()).optional().describe('Disaster type names.'),
            primaryType: z.string().optional().describe('Primary disaster type.'),
            urlAlias: z.string().optional().describe('Canonical ReliefWeb URL for this disaster.'),
          })
          .describe('A matching disaster record.'),
      )
      .describe('Matching disasters.'),
    appliedFilters: z
      .object({
        text: z.string().optional().describe('Full-text query the search used.'),
        country: z
          .string()
          .optional()
          .describe('Country codes as normalized: uppercased ISO3, comma-separated when several.'),
        disasterType: z
          .string()
          .optional()
          .describe('Canonical disaster type name or the word search applied across type tags.'),
        status: z
          .string()
          .optional()
          .describe('Status filter applied, in canonical spelling (comma-joined when multiple).'),
        glide: z.string().optional().describe('GLIDE number filter applied.'),
        dateFrom: z.string().optional().describe('Earliest creation date filter applied.'),
        dateTo: z.string().optional().describe('Latest creation date filter applied.'),
        eventFrom: z.string().optional().describe('Earliest event date applied, UTC.'),
        eventTo: z.string().optional().describe('Latest event date applied, UTC.'),
        sort: z.string().describe('Sort order the query used (resolved, including the default).'),
        preset: z
          .string()
          .describe(
            'ReliefWeb preset the query used: latest (default) or analysis when include_archived.',
          ),
        limit: z.number().describe('Result limit the query used.'),
        offset: z.number().describe('Pagination offset the query used.'),
      })
      .describe(
        'The resolved filter set the query actually ran with, after normalization and defaults. Echoes back so the agent can confirm how its inputs were interpreted.',
      ),
  }),
  enrichmentTrailer: { notice: { render: renderPlainTextNotice } },
  enrichment: {
    totalCount: z.number().describe('Total disasters matching the query before pagination.'),
    notice: z
      .string()
      .optional()
      .describe(
        'Discloses requested and applied limits when clamped. For empty pages, names the match count and last reachable offset when records matched; otherwise echoes filters and suggests how to broaden.',
      ),
  },
  errors: [
    {
      reason: 'unknown_disaster_type',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'The value has no type words or contains an unsupported word.',
      recovery: `Choose a disaster type or words from these names. Valid types include ${DISASTER_TYPES.join(', ')}.`,
    },
    {
      reason: 'invalid_date',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'A date bound contains impossible calendar or time components.',
      recovery:
        'Correct the named field using a valid calendar date or ISO 8601 datetime, then call again.',
    },
    {
      reason: 'unknown_status',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'A status token does not name a ReliefWeb disaster status.',
      recovery:
        'Use the status values listed in the error message, comma-separated for more than one; case, spacing, and punctuation do not matter. alert-archive additionally needs include_archived=true.',
    },
    {
      reason: 'invalid_query',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'ReliefWeb rejected the query — possible causes include malformed text, an unrecognized sort field, or a malformed date.',
      recovery:
        'Correct the value named in the error message and call again; an unchanged retry is rejected identically. Sort fields must be real ReliefWeb field names, and dates take a calendar date or a full ISO 8601 datetime. Malformed text is another possible cause: use plain keywords, balanced parentheses, and complete boolean expressions in text.',
    },
    {
      reason: 'upstream_error',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The ReliefWeb API was unreachable, timed out, or returned an error or malformed response.',
      recovery:
        'Wait a moment and retry. If the message names a configuration or quota problem — an unapproved appname, or the 1,000 calls/day limit — that must be resolved before any retry can succeed.',
    },
  ],

  async handler(requestedInput, ctx) {
    const { limit, notice } = resolveLimit(
      requestedInput.limit,
      SEARCH_MAX_LIMIT,
      'reliefweb_search_disasters',
      ctx,
    );
    const input = { ...requestedInput, text: normalizePhrases(requestedInput.text), limit };
    ctx.log.info('reliefweb_search_disasters', {
      text: input.text,
      country: input.country,
      disasterType: input.disaster_type,
      limit: input.limit,
    });

    const countryCodes = parseCountryCodes(input.country);
    const country = countryCodes?.join(',');
    const invalidDate = (message: string) => ctx.fail('invalid_date', message);
    const dateFrom = resolveBound(input.date_from, 'date_from', invalidDate);
    const dateTo = resolveBound(input.date_to, 'date_to', invalidDate);
    const eventFrom = resolveBound(input.event_from, 'event_from', invalidDate);
    const eventTo = resolveBound(input.event_to, 'event_to', invalidDate);

    const { value: disasterType, unmatched } = resolveDisasterType(input.disaster_type);
    if (unmatched.length)
      throw ctx.fail('unknown_disaster_type', `Unknown disaster type "${input.disaster_type}".`);
    const status = resolveVocabulary(input.status, DISASTER_STATUSES, { multiValue: true });
    if (status.unmatched.length > 0) {
      throw ctx.fail(
        'unknown_status',
        unknownValueMessage('status', status.unmatched, DISASTER_STATUSES),
      );
    }

    const bounds = { ...(eventFrom ? { eventFrom } : {}), ...(eventTo ? { eventTo } : {}) };
    const appliedFilters = {
      ...bounds,
      ...(input.text?.trim() ? { text: input.text } : {}),
      ...(country ? { country } : {}),
      ...(disasterType ? { disasterType } : {}),
      ...(status.value ? { status: status.value } : {}),
      ...(input.glide?.trim() ? { glide: input.glide } : {}),
      ...(dateFrom ? { dateFrom } : {}),
      ...(dateTo ? { dateTo } : {}),
      sort: input.sort?.trim() || 'date.created:desc',
      preset: input.include_archived ? 'analysis' : 'latest',
      limit: input.limit,
      offset: input.offset,
    };

    const notices: string[] = [];
    const result = await getReliefWebService()
      .searchDisasters(
        {
          ...resolveFacets(input.facets, 'reliefweb_search_disasters', ctx, notices),
          ...bounds,
          ...(input.text?.trim() ? { text: input.text } : {}),
          ...(countryCodes ? { country: countryCodes } : {}),
          ...(disasterType ? { disasterType } : {}),
          ...(status.value ? { status: status.value } : {}),
          ...(input.glide?.trim() ? { glide: input.glide } : {}),
          ...(dateFrom ? { dateFrom } : {}),
          ...(dateTo ? { dateTo } : {}),
          ...(input.sort?.trim() ? { sort: input.sort } : {}),
          ...(input.include_archived != null ? { includeArchived: input.include_archived } : {}),
          limit: input.limit,
          offset: input.offset,
        },
        ctx,
      )
      .catch((err: unknown) => {
        ctx.signal.throwIfAborted();
        if (isRejectedQueryError(err)) {
          throw ctx.fail('invalid_query', rejectedQueryMessage('disasters', err), undefined, {
            cause: err,
          });
        }
        throw ctx.fail(
          'upstream_error',
          upstreamErrorMessage('ReliefWeb API error while searching disasters.', err),
          upstreamErrorData(err),
          { cause: err },
        );
      });

    ctx.enrich.total(result.totalCount);

    if (result.items.length === 0 && result.totalCount > 0) {
      notices.push(
        pagedPastEndNotice({
          subject: 'disasters',
          offset: input.offset,
          totalCount: result.totalCount,
          limit: input.limit,
        }),
      );
    } else if (result.items.length === 0) {
      const filters: string[] = [];
      if (eventFrom) filters.push(`event_from=${eventFrom}`);
      if (eventTo) filters.push(`event_to=${eventTo}`);
      if (input.text) filters.push(`text="${input.text}"`);
      if (country) filters.push(`country=${country}`);
      if (disasterType) filters.push(`type="${disasterType}"`);
      if (status.value) filters.push(`status=${status.value}`);
      if (input.glide) filters.push(`glide=${input.glide}`);
      if (dateFrom) filters.push(`date_from=${dateFrom}`);
      if (dateTo) filters.push(`date_to=${dateTo}`);
      notices.push(
        `No disasters matched ${filters.length > 0 ? filters.join(', ') : 'the given filters'}. Try removing filters, using different disaster type names, or setting include_archived=true for historical data.`,
      );
    }

    if (notices.length) notice(notices.join(' '));
    return {
      items: result.items,
      appliedFilters,
      ...(result.facets ? { facets: result.facets } : {}),
    };
  },

  format: (result) => {
    const lines: string[] = [
      renderAppliedFilters(result.appliedFilters),
      ...renderFacets(result.facets),
    ];
    for (const item of result.items) {
      lines.push(`\n**${escapeMarkdownInline(item.name)}**`);
      lines.push(`**ID:** ${item.id}`);
      if (item.status) lines.push(`**Status:** ${escapeMarkdownInline(item.status)}`);
      if (item.glide) lines.push(`**GLIDE:** ${escapeMarkdownInline(item.glide)}`);
      if (item.relatedGlides?.length)
        lines.push(`**Related GLIDEs:** ${escapeMarkdownInline(item.relatedGlides.join(', '))}`);
      if (item.primaryType) lines.push(`**Type:** ${escapeMarkdownInline(item.primaryType)}`);
      if (item.types?.length)
        lines.push(`**Types:** ${escapeMarkdownInline(item.types.join(', '))}`);
      if (item.dateEvent) lines.push(`**Event date:** ${escapeMarkdownInline(item.dateEvent)}`);
      if (item.dateCreated) lines.push(`**Indexed:** ${escapeMarkdownInline(item.dateCreated)}`);
      if (item.primaryCountry)
        lines.push(`**Primary country:** ${escapeMarkdownInline(item.primaryCountry)}`);
      if (item.primaryCountryIso3)
        lines.push(`**Primary country ISO3:** ${escapeMarkdownInline(item.primaryCountryIso3)}`);
      if (item.countries?.length)
        lines.push(`**Countries:** ${escapeMarkdownInline(item.countries.join(', '))}`);
      if (item.countryIso3s?.length)
        lines.push(`**Country ISO3 codes:** ${escapeMarkdownInline(item.countryIso3s.join(', '))}`);
      if (item.urlAlias) lines.push(`**URL:** ${markdownLink(item.urlAlias, item.urlAlias)}`);
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});

/**
 * Render the resolved filter set as a single compact line. Every field is named so
 * the `format-parity` lint sees each output key reflected in `content[]`, keeping the
 * markdown surface in sync with `structuredContent` for content[]-only clients.
 */
function renderAppliedFilters(f: {
  text?: string | undefined;
  country?: string | undefined;
  disasterType?: string | undefined;
  status?: string | undefined;
  glide?: string | undefined;
  dateFrom?: string | undefined;
  dateTo?: string | undefined;
  eventFrom?: string | undefined;
  eventTo?: string | undefined;
  sort: string;
  preset: string;
  limit: number;
  offset: number;
}): string {
  const parts: string[] = [];
  if (f.text != null) parts.push(`text="${escapeMarkdownInline(f.text)}"`);
  if (f.country != null) parts.push(`country=${escapeMarkdownInline(f.country)}`);
  if (f.disasterType != null) parts.push(`disasterType="${escapeMarkdownInline(f.disasterType)}"`);
  if (f.status != null) parts.push(`status=${f.status}`);
  if (f.glide != null) parts.push(`glide=${escapeMarkdownInline(f.glide)}`);
  if (f.dateFrom != null) parts.push(`dateFrom=${f.dateFrom}`);
  if (f.dateTo != null) parts.push(`dateTo=${f.dateTo}`);
  if (f.eventFrom) parts.push(`eventFrom=${f.eventFrom}`);
  if (f.eventTo) parts.push(`eventTo=${f.eventTo}`);
  parts.push(
    `sort=${escapeMarkdownInline(f.sort)}`,
    `preset=${f.preset}`,
    `limit=${f.limit}`,
    `offset=${f.offset}`,
  );
  return `**Applied filters:** ${parts.join(', ')}`;
}
