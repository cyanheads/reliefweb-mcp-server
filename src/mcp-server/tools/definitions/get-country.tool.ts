/**
 * @fileoverview Fetch a ReliefWeb country profile by ISO3 code. Oversized profiles return a
 * section outline instead, which a `sections` re-call resolves; an `archive` call returns a
 * bounded page of one curated list's archived entries in place of the profile.
 * @module mcp-server/tools/definitions/get-country
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import { iso3Input } from '@/mcp-server/tools/country-codes.js';
import {
  documentOrOutline,
  OUTLINE_NOTICE,
  OUTLINE_SECTIONS,
  renderOutline,
  sectionsInput,
} from '@/mcp-server/tools/document-sections.js';
import { resolveLimit } from '@/mcp-server/tools/limits.js';
import { renderPlainTextNotice } from '@/mcp-server/tools/plain-text-notice.js';
import {
  ARCHIVE_MAX_LIMIT,
  ARCHIVE_PAGE,
  archiveInput,
  archivePage,
  CURATED_REPORT_ID,
  curatedLinkLines,
  PROFILE_KIND,
  renderArchive,
  SELECTOR_CONFLICT,
} from '@/mcp-server/tools/profile-archive.js';
import { getReliefWebService } from '@/services/reliefweb/reliefweb-service.js';

/** Kept on every `sections` selection so a slice is still attributable to its record. */
const COUNTRY_IDENTITY = ['id', 'name', 'iso3', 'urlAlias'];

/** Separates the two selectors where a caller reading only the schema would meet them. */
const SECTIONS_VS_ARCHIVE =
  ' This names parts of the profile itself and never reaches archived entries — use archive for those.';

/**
 * Every field the full arm can carry. Declared required here and made `.partial()` in
 * `output` for outlines with selected fields and archive pages carrying only identity.
 */
const CountryFields = z.object({
  id: z.number().describe('ReliefWeb numeric country ID.'),
  name: z.string().describe('Country name.'),
  iso3: z.string().describe('ISO 3166-1 alpha-3 code, uppercase.'),
  status: z.string().describe('Humanitarian situation status.'),
  urlAlias: z.string().describe('Canonical ReliefWeb URL for this country page.'),
  profileOverview: z
    .string()
    .describe(
      'Editorial overview, absent when ReliefWeb supplies none. Use situation reports for a written summary.',
    ),
  keyContent: z
    .array(
      z
        .object({
          title: z.string().describe('Link title.'),
          url: z.string().describe('Link URL.'),
          reportId: CURATED_REPORT_ID,
        })
        .describe('A curated key content link.'),
    )
    .describe(
      'Currently-active curated key content links maintained by ReliefWeb editors — the present curated set. The archived entries are reachable with archive: { list: "keyContent" }.',
    ),
  appealsResponsePlans: z
    .array(
      z
        .object({
          title: z.string().describe('Appeal or response plan title.'),
          url: z.string().describe('Link URL.'),
          date: z.string().optional().describe('Publication date.'),
          reportId: CURATED_REPORT_ID,
        })
        .describe('An appeal or response plan entry.'),
    )
    .describe(
      'Currently-active humanitarian appeals and response plans for this country — the present set. The archived entries are reachable with archive: { list: "appealsResponsePlans" }.',
    ),
  usefulLinks: z
    .array(
      z
        .object({
          title: z.string().describe('Link title.'),
          url: z.string().describe('Link URL.'),
          reportId: CURATED_REPORT_ID,
        })
        .describe('A useful external link.'),
    )
    .describe(
      'Currently-active useful external links curated by ReliefWeb editors — the present set. The archived entries are reachable with archive: { list: "usefulLinks" }.',
    ),
});

const CountryOutput = z.object({
  kind: PROFILE_KIND,
  ...CountryFields.partial().shape,
  sections: OUTLINE_SECTIONS,
  outlineNotice: OUTLINE_NOTICE,
  archive: ARCHIVE_PAGE,
});

const notFoundMessage = (iso3: string) =>
  `No country profile found for ISO3 code "${iso3}". Look up the code by country name with reliefweb_list_countries text, or browse the full listing there.`;

export const reliefwebGetCountry = tool('reliefweb_get_country', {
  title: 'Get ReliefWeb Country Profile',
  description:
    'Fetch a ReliefWeb country profile by ISO3 code for status and any active key content, appeals, response plans and useful links. For a written summary, use reliefweb_search_reports with country and format="Situation Report". Profiles omit archived links. Use archive to page one list\'s archived entries or sections to read parts of the profile in full. These selectors are mutually exclusive. An oversized profile includes the smallest whole sections that fit and an index of every section and its byte size.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    iso3: iso3Input(
      "ISO 3166-1 alpha-3 country code, three letters in any case (e.g., SYR, AFG, UKR). Used to look up the country's ReliefWeb profile; find a code by country name with reliefweb_list_countries text.",
    ),
    sections: sectionsInput('country', SECTIONS_VS_ARCHIVE),
    archive: archiveInput('country'),
  }),
  output: CountryOutput,
  enrichmentTrailer: { notice: { render: renderPlainTextNotice } },
  enrichment: {
    notice: z
      .string()
      .optional()
      .describe('Requested and applied archive limits when the page size was clamped.'),
  },
  errors: [
    {
      reason: 'upstream_error',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The ReliefWeb API was unreachable, timed out, or returned an error or malformed response.',
      recovery:
        'Wait and retry after the indicated delay. If ReliefWeb reports an unapproved appname or exhausted quota, resolve that first.',
      thrownBy: 'service',
    },
    {
      reason: 'not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'No country profile found for the given ISO3 code.',
      recovery:
        'Check the ISO3 code (e.g., SYR, AFG, UKR): look it up by country name with reliefweb_list_countries text (text: "Syria"), or browse the full listing there.',
    },
    {
      reason: 'selector_conflict',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The call supplied both sections and archive, which select different things.',
      recovery:
        "Send sections to slice the profile, or archive to page one curated list's archived entries — not both in one call.",
    },
  ],

  async handler(input, ctx) {
    const iso3 = input.iso3.toUpperCase();
    if (input.archive && input.sections?.length) {
      throw ctx.fail('selector_conflict', SELECTOR_CONFLICT);
    }
    ctx.log.info('reliefweb_get_country', {
      iso3,
      sections: input.sections,
      archive: input.archive?.list,
    });

    if (input.archive) {
      const { list, offset } = input.archive;
      const { limit } = resolveLimit(
        input.archive.limit,
        ARCHIVE_MAX_LIMIT,
        'reliefweb_get_country',
        ctx,
      );
      const found = await getReliefWebService().getCountryArchive(iso3, list, ctx);
      if (!found) throw ctx.fail('not_found', notFoundMessage(iso3));
      const { entries, ...identity } = found;
      return {
        ...identity,
        kind: 'archive' as const,
        archive: archivePage(list, entries, offset, limit),
      };
    }

    const country = await getReliefWebService().getCountry(iso3, ctx);
    if (!country) throw ctx.fail('not_found', notFoundMessage(iso3));
    return documentOrOutline(country, input.sections, COUNTRY_IDENTITY);
  },

  format: (result) => [
    ...(result.id != null ? renderCountry(result) : []),
    ...renderOutline(result),
    ...renderArchive(result),
  ],
});

/**
 * Renders the record arm — keyed on `id` presence by the caller, never on `kind`, so the
 * parity walk (one synthetic sample carrying every optional field at once) reaches every
 * arm.
 */
function renderCountry(result: z.infer<typeof CountryOutput>) {
  const lines: string[] = [`**${escapeMarkdownInline(result.name ?? `Country ${result.id}`)}**`];
  lines.push(`**ID:** ${result.id}`);
  lines.push(`**Mode:** ${result.kind}`);
  if (result.iso3) lines.push(`**ISO3:** ${escapeMarkdownInline(result.iso3)}`);
  if (result.status) lines.push(`**Status:** ${escapeMarkdownInline(result.status)}`);
  if (result.urlAlias) lines.push(`**URL:** ${markdownLink(result.urlAlias, result.urlAlias)}`);
  if (result.profileOverview) lines.push(`\n## Overview\n\n${result.profileOverview}`);
  lines.push(...curatedLinkLines(result));
  return [{ type: 'text' as const, text: lines.join('\n') }];
}
