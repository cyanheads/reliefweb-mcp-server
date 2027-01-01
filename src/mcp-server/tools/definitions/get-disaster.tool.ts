/**
 * @fileoverview Fetch a single ReliefWeb disaster record by ID with full details.
 * Oversized records return a section outline instead, which a `sections` re-call resolves;
 * an `archive` call returns a bounded page of one curated list's archived entries in place
 * of the record.
 * @module mcp-server/tools/definitions/get-disaster
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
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
const DISASTER_IDENTITY = ['id', 'name', 'urlAlias'];

/** Separates the two selectors where a caller reading only the schema would meet them. */
const SECTIONS_VS_ARCHIVE =
  ' This names parts of the record itself and never reaches archived entries — use archive for those.';

/**
 * Every field the full arm can carry. Declared required here and made `.partial()` in
 * `output` so an outline can include only the whole sections that fit.
 */
const DisasterFields = z.object({
  id: z.number().describe('ReliefWeb numeric disaster ID.'),
  name: z.string().describe('Disaster name.'),
  status: z.string().describe('Disaster status: alert, ongoing, past, or alert-archive.'),
  glide: z.string().describe('GLIDE number for cross-system correlation.'),
  relatedGlides: z.array(z.string()).describe('Complete related GLIDE numbers.'),
  dateEvent: z.string().describe('Event date (ISO 8601), when available.'),
  dateCreated: z.string().describe('ReliefWeb index date (ISO 8601).'),
  primaryCountry: z.string().describe('Primary affected country.'),
  primaryCountryIso3: z
    .string()
    .describe(
      'Uppercase ISO3 code of the primary affected country — the form the country filters and reliefweb_get_country take.',
    ),
  countries: z.array(z.string()).describe('All countries tagged on this disaster.'),
  countryIso3s: z
    .array(z.string())
    .describe(
      'Uppercase ISO3 codes of the countries tagged on this disaster — the form the country filters and reliefweb_get_country take.',
    ),
  types: z.array(z.string()).describe('Disaster type names.'),
  primaryType: z.string().describe('Primary disaster type.'),
  urlAlias: z.string().describe('Canonical ReliefWeb URL for this disaster.'),
  description: z.string().describe('Full disaster description text.'),
  profileOverview: z
    .string()
    .describe(
      'Editorial overview. Omitted by default when it equals or starts the description. Request profileOverview in sections to read it as stored.',
    ),
  profileOverviewInDescription: z
    .literal(true)
    .describe(
      'The description starts with the complete overview and continues with more text, typically a list of appeals, key content or useful links. Select profileOverview for the exact original.',
    ),
  profileOverviewSameAsDescription: z
    .literal(true)
    .describe(
      'Present and true when the profile overview is identical to description: the text is returned once, as description, and profileOverview is omitted. Absent when the overview differs or the record has none.',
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
      'Currently-active curated key content links from the ReliefWeb editorial team — the present curated set. The archived entries are reachable with archive: { list: "keyContent" }.',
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
      'Currently-active appeals and response plans linked to this disaster — the present set. The archived entries are reachable with archive: { list: "appealsResponsePlans" }.',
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

const DisasterOutput = z.object({
  kind: PROFILE_KIND,
  ...DisasterFields.partial().shape,
  sections: OUTLINE_SECTIONS,
  outlineNotice: OUTLINE_NOTICE,
  archive: ARCHIVE_PAGE,
});

export const reliefwebGetDisaster = tool('reliefweb_get_disaster', {
  title: 'Get ReliefWeb Disaster',
  description:
    "Fetch a disaster record by ReliefWeb numeric ID including description, affected countries, primary and related GLIDE numbers, profile overview, key content links, and active appeals or response plans. Use after reliefweb_search_disasters to retrieve full details. Each curated list also has an archive, which the record leaves out. Two alternative selectors, at most one per call: sections names parts of the record to return, archive pages one list's archived entries in place of the record. An overview identical to description (profileOverviewSameAsDescription) or at its start (profileOverviewInDescription) appears only in description by default. Select profileOverview to read it as stored. An oversized record includes the smallest whole sections that fit and an index of all section names and byte sizes.",
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  inputAliases: { disaster_id: 'id' },
  input: z.object({
    id: z
      .number()
      .int()
      .positive()
      .describe('ReliefWeb numeric disaster ID. Obtained from reliefweb_search_disasters results.'),
    sections: sectionsInput('disaster', SECTIONS_VS_ARCHIVE),
    archive: archiveInput('disaster'),
  }),
  output: DisasterOutput,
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
      when: 'No disaster found with the given ID.',
      recovery:
        'Verify the ID is a valid ReliefWeb numeric disaster ID from reliefweb_search_disasters results.',
    },
    {
      reason: 'selector_conflict',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The call supplied both sections and archive, which select different things.',
      recovery:
        "Send sections to slice the record, or archive to page one curated list's archived entries — not both in one call.",
    },
  ],

  async handler(input, ctx) {
    if (input.archive && input.sections?.length) {
      throw ctx.fail('selector_conflict', SELECTOR_CONFLICT);
    }
    ctx.log.info('reliefweb_get_disaster', {
      id: input.id,
      sections: input.sections,
      archive: input.archive?.list,
    });

    if (input.archive) {
      const { list, offset } = input.archive;
      const { limit } = resolveLimit(
        input.archive.limit,
        ARCHIVE_MAX_LIMIT,
        'reliefweb_get_disaster',
        ctx,
      );
      const found = await getReliefWebService().getDisasterArchive(input.id, list, ctx);
      if (!found) {
        throw ctx.fail(
          'not_found',
          `No disaster found with ID ${input.id}. Verify the ID from reliefweb_search_disasters.`,
        );
      }
      const { entries, ...identity } = found;
      return {
        ...identity,
        kind: 'archive' as const,
        archive: archivePage(list, entries, offset, limit),
      };
    }

    const disaster = await getReliefWebService().getDisaster(
      input.id,
      ctx,
      input.sections?.length ? 'selection' : 'default',
    );
    if (!disaster) {
      throw ctx.fail(
        'not_found',
        `No disaster found with ID ${input.id}. Verify the ID from reliefweb_search_disasters.`,
      );
    }
    return documentOrOutline(disaster, input.sections, DISASTER_IDENTITY);
  },

  format: (result) => [
    ...(result.id != null ? renderDisaster(result) : []),
    ...renderOutline(result),
    ...renderArchive(result),
  ],
});

/**
 * Renders the full arm — keyed on `id` presence by the caller, never on `kind`, so the
 * parity walk (one synthetic sample carrying every optional field at once) reaches both
 * arms.
 */
function renderDisaster(result: z.infer<typeof DisasterOutput>) {
  const lines: string[] = [`**${escapeMarkdownInline(result.name ?? `Disaster ${result.id}`)}**`];
  lines.push(`**ID:** ${result.id}`);
  lines.push(`**Mode:** ${result.kind}`);
  if (result.status) lines.push(`**Status:** ${escapeMarkdownInline(result.status)}`);
  if (result.glide) lines.push(`**GLIDE:** ${escapeMarkdownInline(result.glide)}`);
  if (result.relatedGlides?.length)
    lines.push(`**Related GLIDEs:** ${escapeMarkdownInline(result.relatedGlides.join(', '))}`);
  if (result.primaryType)
    lines.push(`**Primary type:** ${escapeMarkdownInline(result.primaryType)}`);
  if (result.types?.length)
    lines.push(`**Types:** ${escapeMarkdownInline(result.types.join(', '))}`);
  if (result.dateEvent) lines.push(`**Event date:** ${escapeMarkdownInline(result.dateEvent)}`);
  if (result.dateCreated) lines.push(`**Indexed:** ${escapeMarkdownInline(result.dateCreated)}`);
  if (result.primaryCountry)
    lines.push(`**Primary country:** ${escapeMarkdownInline(result.primaryCountry)}`);
  if (result.primaryCountryIso3)
    lines.push(`**Primary country ISO3:** ${escapeMarkdownInline(result.primaryCountryIso3)}`);
  if (result.countries?.length)
    lines.push(`**Countries:** ${escapeMarkdownInline(result.countries.join(', '))}`);
  if (result.countryIso3s?.length)
    lines.push(`**Country ISO3 codes:** ${escapeMarkdownInline(result.countryIso3s.join(', '))}`);
  if (result.urlAlias) lines.push(`**URL:** ${markdownLink(result.urlAlias, result.urlAlias)}`);
  if (result.description) lines.push(`\n## Description\n\n${result.description}`);
  if (result.profileOverview) lines.push(`\n## Overview\n\n${result.profileOverview}`);
  if (result.profileOverviewSameAsDescription)
    lines.push('\n**Profile overview:** same as description');
  if (result.profileOverviewInDescription)
    lines.push('\n**Profile overview:** included at the start of the description');
  lines.push(...curatedLinkLines(result));
  return [{ type: 'text' as const, text: lines.join('\n') }];
}
