/**
 * @fileoverview Fetch a single ReliefWeb report by ID with full body text and metadata.
 * Read whole sections of oversized records or pages of an attached PDF.
 * @module mcp-server/tools/definitions/get-report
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
import { LINKED_DISASTERS, linkedDisastersLine } from '@/mcp-server/tools/linked-disasters.js';
import { renderPlainTextNotice } from '@/mcp-server/tools/plain-text-notice.js';
import {
  attachmentInput,
  PDF_PAGE_LIMIT,
  renderAttachment,
  renderFiles,
  reportAttachment,
  reportFiles,
} from '@/mcp-server/tools/report-attachments.js';
import { reliefWebDeadlineMs } from '@/services/reliefweb/reliefweb-request.js';
import { getReliefWebService } from '@/services/reliefweb/reliefweb-service.js';
import { readReportPdf } from '@/services/reliefweb/report-pdf.js';

/** Kept on every `sections` selection so a slice is still attributable to its record. */
const REPORT_IDENTITY = ['id', 'title', 'urlAlias'];

/** The outline and section selections can carry any subset of these fields. */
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
  languages: z.array(z.string()).describe('ReliefWeb language codes (ot means Other).'),
  urlAlias: z.string().describe('Canonical ReliefWeb URL for this report.'),
  originUrl: z.string().describe('Original publication link or reference supplied by ReliefWeb.'),
  files: reportFiles,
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
  kind: z
    .enum(['full', 'outline', 'attachment'])
    .describe(
      'Whole report or selected sections, section index with fitting fields, or selected PDF pages.',
    ),
  attachment: reportAttachment,
  ...ReportFields.partial().shape,
  sections: OUTLINE_SECTIONS,
  outlineNotice: OUTLINE_NOTICE,
});

export const reliefwebGetReport = tool('reliefweb_get_report', {
  title: 'Get ReliefWeb Report',
  description:
    'Fetch a report by ID from reliefweb_search_reports with its body, publication reference and ordered file details. Search results omit the body, which can run to tens of KB. Oversized records include a section index with byte sizes and the smallest whole sections that fit. Use sections to retrieve any fields in full. To read PDF text instead, pass attachment with the file number and optional page range. Only attachment downloads a file.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  inputAliases: { report_id: 'id' },
  input: z.object({
    id: z
      .number()
      .int()
      .positive()
      .describe('ReliefWeb numeric report ID. Obtained from reliefweb_search_reports results.'),
    sections: sectionsInput('report', ' Omit attachment when selecting sections.'),
    attachment: attachmentInput,
  }),
  output: ReportOutput,
  enrichmentTrailer: { notice: { render: renderPlainTextNotice } },
  enrichment: {
    notice: z
      .string()
      .optional()
      .describe('How to read a bodyless report or the requested and applied PDF page limits.'),
  },
  errors: [
    {
      reason: 'selector_conflict',
      code: JsonRpcErrorCode.ValidationError,
      when: 'Both sections and attachment were supplied.',
      recovery: 'Choose sections for report fields or attachment for PDF pages.',
    },
    {
      reason: 'invalid_attachment',
      code: JsonRpcErrorCode.InvalidParams,
      thrownBy: 'service',
      when: 'The selected file is missing or lacks a direct ReliefWeb attachment URL.',
      recovery: 'Omit attachment and choose a file number with a direct ReliefWeb URL from files.',
    },
    {
      reason: 'invalid_attachment_page',
      code: JsonRpcErrorCode.InvalidParams,
      thrownBy: 'service',
      when: 'The requested page exceeds the PDF page count.',
      recovery: 'Set attachment.page between 1 and the last page shown.',
    },
    {
      reason: 'not_pdf',
      code: JsonRpcErrorCode.InvalidParams,
      thrownBy: 'service',
      when: 'The selected file is not a PDF.',
      recovery: 'Select a PDF from files or open the original file directly.',
    },
    {
      reason: 'attachment_too_large',
      code: JsonRpcErrorCode.InvalidParams,
      thrownBy: 'service',
      when: 'The selected PDF exceeds 50 MB.',
      recovery: 'Choose a smaller file or open the file URL directly.',
    },
    {
      reason: 'attachment_download_failed',
      code: JsonRpcErrorCode.ServiceUnavailable,
      thrownBy: 'service',
      when: 'The attachment download failed or timed out.',
      recovery: 'Check the file URL in files or retry the download later.',
    },
    {
      reason: 'attachment_parse_failed',
      code: JsonRpcErrorCode.SerializationError,
      thrownBy: 'service',
      when: 'The PDF could not be read within the request budget.',
      recovery: 'Request fewer pages or open the original PDF directly.',
    },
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
      when: 'No report found with the given ID.',
      recovery:
        'Verify the ID is a valid ReliefWeb numeric ID obtained from search results. Use reliefweb_search_reports to discover valid IDs.',
    },
  ],

  async handler(input, ctx) {
    const deadlineMs = reliefWebDeadlineMs();
    if (input.attachment && input.sections)
      throw ctx.fail('selector_conflict', 'Use only one of sections and attachment.');
    ctx.log.info('reliefweb_get_report', { id: input.id, sections: input.sections });
    const report = await getReliefWebService().getReport(input.id, ctx, deadlineMs);
    if (!report) {
      throw ctx.fail(
        'not_found',
        `No report found with ID ${input.id}. Verify the ID is a valid ReliefWeb numeric ID.`,
      );
    }
    if (input.attachment) {
      const { limit } = resolveLimit(
        input.attachment.limit,
        PDF_PAGE_LIMIT,
        'reliefweb_get_report',
        ctx,
      );
      const attachment = await readReportPdf(
        report,
        { ...input.attachment, limit },
        ctx.signal,
        deadlineMs,
      );
      const { id, title, urlAlias } = report;
      return { kind: 'attachment' as const, id, title, ...(urlAlias && { urlAlias }), attachment };
    }
    if (!report.body && report.files?.length)
      ctx.enrich.notice(
        'No report body was supplied. To read a PDF, set attachment.file to its 1-based position in files. Use attachment.page and attachment.limit to select pages.',
      );
    return documentOrOutline(report, input.sections, REPORT_IDENTITY);
  },

  format: (result) => [...renderReport(result), ...renderOutline(result)],
});

/** An outline may retain fields even if the title or ID did not fit. */
function renderReport(result: z.infer<typeof ReportOutput>) {
  const lines: string[] = [];
  if (result.title) lines.push(`**${escapeMarkdownInline(result.title)}**`);
  if (result.id != null) lines.push(`**ID:** ${result.id}`, `**Mode:** ${result.kind}`);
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
  if (result.originUrl) lines.push(markdownLink('Original publication', result.originUrl));
  lines.push(...renderFiles(result.files, result.fileUrls));
  if (result.attachment) lines.push(...renderAttachment(result.attachment));
  if (result.body) lines.push(`\n---\n\n${result.body}`);
  return lines.length ? [{ type: 'text' as const, text: lines.join('\n') }] : [];
}
