/**
 * @fileoverview Browse source organizations that contribute content to ReliefWeb.
 * @module mcp-server/tools/definitions/list-sources
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import { limitSchema, resolveLimit, SEARCH_MAX_LIMIT } from '@/mcp-server/tools/limits.js';
import { pagedPastEndNotice } from '@/mcp-server/tools/pagination.js';
import { renderPlainTextNotice } from '@/mcp-server/tools/plain-text-notice.js';
import { normalizePhrases, optionalVocabulary } from '@/mcp-server/tools/search-input.js';
import { getReliefWebService } from '@/services/reliefweb/reliefweb-service.js';
import {
  isRejectedQueryError,
  rejectedQueryMessage,
  upstreamErrorData,
  upstreamErrorMessage,
} from '@/services/reliefweb/upstream-errors.js';

export const reliefwebListSources = tool('reliefweb_list_sources', {
  title: 'List ReliefWeb Sources',
  description:
    'Browse ReliefWeb organizations by name or type. Returns names, short names, status, types and URLs when available. Includes active and inactive sources by default. Set include_archived=true for archived organizations too. Use a name or shortname with the source filter on reports, jobs or training.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  inputAliases: { query: 'text' },
  input: z.object({
    text: z
      .string()
      .optional()
      .describe(
        'Search organization names and short names. Terms use AND by default. Use double quotes for phrases, OR for alternatives and -word to exclude a word.',
      ),
    include_archived: z
      .boolean()
      .optional()
      .describe(
        'Include archived organizations alongside active and inactive sources. Defaults to false.',
      ),
    type: optionalVocabulary([
      'Non-governmental Organization',
      'International Organization',
      'Academic and Research Institution',
      'Other',
      'Government',
      'Media',
      'Red Cross/Red Crescent Movement',
    ]).describe(
      'Organization type. One of: Non-governmental Organization, International Organization, Academic and Research Institution, Other, Government, Media, Red Cross/Red Crescent Movement. Filters on type.name.',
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
    appliedFilters: z
      .object({
        text: z.string().optional().describe('Name query sent to ReliefWeb.'),
        type: z.string().optional().describe('Canonical organization type.'),
        preset: z
          .string()
          .describe('Directory scope, minimal by default or analysis with archives.'),
        limit: z.number().describe('Applied page size.'),
        offset: z.number().describe('Zero-based page offset.'),
      })
      .describe('Effective organization filters and pagination.'),
    items: z
      .array(
        z
          .object({
            id: z.number().describe('ReliefWeb numeric source ID.'),
            name: z.string().describe('Full organization name.'),
            status: z
              .string()
              .optional()
              .describe('Directory status, active, inactive or archive.'),
            shortname: z
              .string()
              .optional()
              .describe(
                'Organization short name — use this value in the source filter for other search tools.',
              ),
            types: z.array(z.string()).optional().describe('Organization type names.'),
            url: z.string().optional().describe('Organization ReliefWeb profile URL.'),
            homepage: z.string().optional().describe('Organization website URL.'),
          })
          .describe('A source organization contributing content to ReliefWeb.'),
      )
      .describe('Source organizations contributing content to ReliefWeb.'),
  }),
  enrichmentTrailer: { notice: { render: renderPlainTextNotice } },
  enrichment: {
    totalCount: z.number().describe('Total sources matching the query before pagination.'),
    notice: z
      .string()
      .optional()
      .describe(
        'Discloses requested and applied limits when clamped. For empty pages, names the match count and last reachable offset when records matched; otherwise echoes filters and suggests how to broaden.',
      ),
  },
  errors: [
    {
      reason: 'invalid_query',
      code: JsonRpcErrorCode.InvalidParams,
      when: 'ReliefWeb rejected the request as malformed rather than failing to serve it.',
      recovery:
        'Correct the value named in the error message and call again; an unchanged retry is rejected identically. Malformed text is another possible cause: use plain keywords, balanced parentheses, and complete boolean expressions in text.',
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
      'reliefweb_list_sources',
      ctx,
    );
    const input = { ...requestedInput, text: normalizePhrases(requestedInput.text), limit };
    ctx.log.info('reliefweb_list_sources', {
      text: input.text,
      type: input.type,
      limit: input.limit,
    });

    const params = {
      ...(input.text?.trim() ? { text: input.text } : {}),
      ...(input.type ? { type: input.type } : {}),
      limit: input.limit,
      offset: input.offset,
    };
    const result = await getReliefWebService()
      .listSources({ ...params, includeArchived: input.include_archived === true }, ctx)
      .catch((err: unknown) => {
        ctx.signal.throwIfAborted();
        if (isRejectedQueryError(err)) {
          throw ctx.fail('invalid_query', rejectedQueryMessage('sources', err), undefined, {
            cause: err,
          });
        }
        throw ctx.fail(
          'upstream_error',
          upstreamErrorMessage('ReliefWeb API error while listing sources.', err),
          upstreamErrorData(err),
          { cause: err },
        );
      });

    ctx.enrich.total(result.totalCount);

    if (result.items.length === 0 && result.totalCount > 0) {
      notice(
        pagedPastEndNotice({
          subject: 'sources',
          offset: input.offset,
          totalCount: result.totalCount,
          limit: input.limit,
        }),
      );
    } else if (result.items.length === 0) {
      const filters: string[] = [];
      const suggestions: string[] = [];
      if (params.text) {
        filters.push(`text="${params.text}"`);
        suggestions.push('broaden or remove the text filter');
      }
      if (input.type) {
        filters.push(`type="${input.type}"`);
        suggestions.push('choose a different organization type');
      }
      if (!input.include_archived)
        suggestions.push('set include_archived=true to search archived organizations');
      if (!suggestions.length) suggestions.push('retry the directory request');
      notice(
        `No sources matched ${filters.length > 0 ? filters.join(', ') : 'the given filters'}. Try to ${suggestions.join(', or ')}.`,
      );
    }

    return {
      items: result.items,
      appliedFilters: { ...params, preset: input.include_archived ? 'analysis' : 'minimal' },
    };
  },

  format: (result) => {
    const { text, type, preset, limit, offset } = result.appliedFilters;
    const parts = [];
    if (text) parts.push(`text="${escapeMarkdownInline(text)}"`);
    if (type) parts.push(`type="${escapeMarkdownInline(type)}"`);
    parts.push(`preset=${escapeMarkdownInline(preset)}`, `limit=${limit}`, `offset=${offset}`);
    const lines = [`**Applied filters:** ${parts.join(', ')}`];
    for (const item of result.items) {
      const namePart = item.shortname
        ? `**${escapeMarkdownInline(item.shortname)}** — ${escapeMarkdownInline(item.name)}`
        : `**${escapeMarkdownInline(item.name)}**`;
      const typePart = item.types?.length
        ? ` (${escapeMarkdownInline(item.types.join(', '))})`
        : '';
      const statusPart = item.status ? ` — ${escapeMarkdownInline(item.status)}` : '';
      lines.push(`- ${namePart} [${item.id}]${typePart}${statusPart}`);
      if (item.homepage) lines.push(`  Website: ${markdownLink(item.homepage, item.homepage)}`);
      if (item.url) lines.push(`  ReliefWeb: ${markdownLink(item.url, item.url)}`);
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
