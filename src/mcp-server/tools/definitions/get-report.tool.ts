/**
 * @fileoverview Fetch a single ReliefWeb report by ID with full body text and metadata.
 * Oversized records return a section outline instead, which a `sections` re-call resolves.
 * @module mcp-server/tools/definitions/get-report
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import {
  documentOrOutline,
  OUTLINE_KIND,
  OUTLINE_NOTICE,
  OUTLINE_SECTIONS,
  renderOutline,
  sectionsInput,
} from '@/mcp-server/tools/document-sections.js';
import { LINKED_DISASTERS, linkedDisastersLine } from '@/mcp-server/tools/linked-disasters.js';
import { getReliefWebService } from '@/services/reliefweb/reliefweb-service.js';

/** Kept on every `sections` selection so a slice is still attributable to its record. */
const REPORT_IDENTITY = ['id', 'title', 'urlAlias'];

/**
 * Every field the full arm can carry. Declared required here and made `.partial()` in
 * `output` so the outline arm — which carries none of them — is a valid response too.
 */
const ReportFields = z.object({
  id: z.number().describe('ReliefWeb numeric report ID.'),
  title: z.string().describe('Report title.'),
  dateOriginal: z.string().describe('Source publication date (ISO 8601).'),
  dateCreated: z.string().describe('ReliefWeb index date (ISO 8601).'),
  primaryCountry: z.string().describe('Primary country name for this report.'),
  primaryCountryIso3: z
    .string()
    .describe(
      'Uppercase ISO3 code of the primary country — the form the country filters and reliefweb_get_country take.',
    ),
  countries: z.array(z.string()).describe('All countries tagged on this report.'),
  countryIso3s: z
    .array(z.string())
    .describe(
      'Uppercase ISO3 codes of the countries tagged on this report — the form the country filters and reliefweb_get_country take.',
    ),
  disasters: LINKED_DISASTERS,
  sources: z.array(z.string()).describe('Publishing organizations (short names).'),
  formats: z.array(z.string()).describe('Content format names.'),
  themes: z.array(z.string()).describe('Humanitarian theme/sector names.'),
  languages: z.array(z.string()).describe('Language codes (ISO 639-1).'),
  urlAlias: z.string().describe('Canonical ReliefWeb URL for this report.'),
  fileUrls: z.array(z.string()).describe('Direct file download URLs attached to this report.'),
  headlineSummary: z
    .string()
    .describe('Short editorial summary from the headline block, when present.'),
  body: z
    .string()
    .describe(
      'Full report body text (Markdown). Present for most reports; absent for binary-only documents.',
    ),
});

const ReportOutput = z.object({
  kind: OUTLINE_KIND,
  ...ReportFields.partial().shape,
  sections: OUTLINE_SECTIONS,
  outlineNotice: OUTLINE_NOTICE,
});

export const reliefwebGetReport = tool('reliefweb_get_report', {
  title: 'Get ReliefWeb Report',
  description:
    'Fetch a single ReliefWeb report by its numeric ID with full body text, file attachments, and all metadata. Use after reliefweb_search_reports to retrieve document content — body is excluded from search results to manage context budget. Report bodies can be 10–100KB. A record over the response budget comes back as a section outline naming every section and its byte size; re-call with sections to pull only the ones needed. Nothing is truncated on either path.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  inputAliases: { report_id: 'id' },
  input: z.object({
    id: z
      .number()
      .int()
      .positive()
      .describe('ReliefWeb numeric report ID. Obtained from reliefweb_search_reports results.'),
    sections: sectionsInput('report'),
  }),
  output: ReportOutput,
  errors: [
    {
      reason: 'not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'No report found with the given ID.',
      recovery:
        'Verify the ID is a valid ReliefWeb numeric ID obtained from search results. Use reliefweb_search_reports to discover valid IDs.',
    },
  ],

  async handler(input, ctx) {
    ctx.log.info('reliefweb_get_report', { id: input.id, sections: input.sections });
    const report = await getReliefWebService().getReport(input.id, ctx);
    if (!report) {
      throw ctx.fail(
        'not_found',
        `No report found with ID ${input.id}. Verify the ID is a valid ReliefWeb numeric ID.`,
      );
    }
    return documentOrOutline(report, input.sections, REPORT_IDENTITY);
  },

  format: (result) => [
    ...(result.id != null ? renderReport(result) : []),
    ...renderOutline(result),
  ],
});

/**
 * Renders the full arm — keyed on `id` presence by the caller, never on `kind`, so the
 * parity walk (one synthetic sample carrying every optional field at once) reaches both
 * arms.
 */
function renderReport(result: z.infer<typeof ReportOutput>) {
  const lines: string[] = [`**${escapeMarkdownInline(result.title ?? `Report ${result.id}`)}**`];
  lines.push(`**ID:** ${result.id}`);
  lines.push(`**Mode:** ${result.kind}`);
  if (result.dateOriginal)
    lines.push(`**Published:** ${escapeMarkdownInline(result.dateOriginal)}`);
  if (result.dateCreated) lines.push(`**Indexed:** ${escapeMarkdownInline(result.dateCreated)}`);
  if (result.primaryCountry)
    lines.push(`**Primary country:** ${escapeMarkdownInline(result.primaryCountry)}`);
  if (result.primaryCountryIso3)
    lines.push(`**Primary country ISO3:** ${escapeMarkdownInline(result.primaryCountryIso3)}`);
  if (result.countries?.length)
    lines.push(`**Countries:** ${escapeMarkdownInline(result.countries.join(', '))}`);
  if (result.countryIso3s?.length)
    lines.push(`**Country ISO3 codes:** ${escapeMarkdownInline(result.countryIso3s.join(', '))}`);
  if (result.disasters?.length) lines.push(linkedDisastersLine(result.disasters));
  if (result.sources?.length)
    lines.push(`**Sources:** ${escapeMarkdownInline(result.sources.join(', '))}`);
  if (result.formats?.length)
    lines.push(`**Format:** ${escapeMarkdownInline(result.formats.join(', '))}`);
  if (result.themes?.length)
    lines.push(`**Themes:** ${escapeMarkdownInline(result.themes.join(', '))}`);
  if (result.languages?.length)
    lines.push(`**Languages:** ${escapeMarkdownInline(result.languages.join(', '))}`);
  if (result.headlineSummary)
    lines.push(`\n**Summary:** ${escapeMarkdownInline(result.headlineSummary)}`);
  if (result.urlAlias) lines.push(`**URL:** ${markdownLink(result.urlAlias, result.urlAlias)}`);
  if (result.fileUrls?.length)
    lines.push(`**Files:** ${result.fileUrls.map((url) => markdownLink(url, url)).join(', ')}`);
  if (result.body) lines.push(`\n---\n\n${result.body}`);
  return [{ type: 'text' as const, text: lines.join('\n') }];
}
