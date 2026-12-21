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
import { getReliefWebService } from '@/services/reliefweb/reliefweb-service.js';
import {
  isRejectedQueryError,
  rejectedQueryMessage,
  upstreamErrorMessage,
} from '@/services/reliefweb/upstream-errors.js';

export const reliefwebListSources = tool('reliefweb_list_sources', {
  title: 'List ReliefWeb Sources',
  description:
    'Browse source organizations that contribute content to ReliefWeb, optionally filtered by name text or organization type. ' +
    'Returns short names, types, and URLs. ' +
    'Use the shortname value with the source filter in reliefweb_search_reports, reliefweb_search_jobs, and reliefweb_search_training.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  inputAliases: { query: 'text' },
  input: z.object({
    text: z
      .string()
      .optional()
      .describe('Full-text search query. Matches against organization name and short name.'),
    type: z
      .enum([
        'Non-governmental Organization',
        'International Organization',
        'Academic and Research Institution',
        'Other',
        'Government',
        'Media',
        'Red Cross/Red Crescent Movement',
      ])
      .optional()
      .describe(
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
    items: z
      .array(
        z
          .object({
            id: z.number().describe('ReliefWeb numeric source ID.'),
            name: z.string().describe('Full organization name.'),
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
      when: 'The ReliefWeb API was unreachable, timed out, or returned a server error.',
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
    const input = { ...requestedInput, limit };
    ctx.log.info('reliefweb_list_sources', {
      text: input.text,
      type: input.type,
      limit: input.limit,
    });

    const result = await getReliefWebService()
      .listSources(
        {
          ...(input.text?.trim() ? { text: input.text } : {}),
          ...(input.type?.trim() ? { type: input.type } : {}),
          limit: input.limit,
          offset: input.offset,
        },
        ctx,
      )
      .catch((err: unknown) => {
        if (isRejectedQueryError(err)) {
          throw ctx.fail('invalid_query', rejectedQueryMessage('sources', err), undefined, {
            cause: err,
          });
        }
        throw ctx.fail(
          'upstream_error',
          upstreamErrorMessage('ReliefWeb API error while listing sources.', err),
          undefined,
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
      if (input.text) {
        filters.push(`text="${input.text}"`);
        suggestions.push('broaden or remove the text filter');
      }
      if (input.type) {
        filters.push(`type="${input.type}"`);
        suggestions.push('try a different organization type');
      }
      notice(
        `No sources matched ${filters.length > 0 ? filters.join(', ') : 'the given filters'}. ` +
          (suggestions.length > 0
            ? `Try to ${suggestions.join(', or ')}.`
            : 'Try removing filters or paging with a smaller offset.'),
      );
    }

    return { items: result.items };
  },

  format: (result) => {
    const lines: string[] = [];
    for (const item of result.items) {
      const namePart = item.shortname
        ? `**${escapeMarkdownInline(item.shortname)}** — ${escapeMarkdownInline(item.name)}`
        : `**${escapeMarkdownInline(item.name)}**`;
      const typePart = item.types?.length
        ? ` (${escapeMarkdownInline(item.types.join(', '))})`
        : '';
      lines.push(`- ${namePart} [${item.id}]${typePart}`);
      if (item.homepage) lines.push(`  Website: ${markdownLink(item.homepage, item.homepage)}`);
      if (item.url) lines.push(`  ReliefWeb: ${markdownLink(item.url, item.url)}`);
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
