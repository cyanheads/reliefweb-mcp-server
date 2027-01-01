/**
 * @fileoverview File metadata and PDF page schemas and their Markdown representations.
 * @module mcp-server/tools/report-attachments
 */
import { z } from '@cyanheads/mcp-ts-core';
import { escapeMarkdownInline, markdown, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import { limitSchema } from './limits.js';

/** Maximum PDF pages returned in one response. */
export const PDF_PAGE_LIMIT = 100;

/** Select one PDF by position in the report's file metadata. */
export const attachmentInput = z
  .strictObject({
    file: z
      .int()
      .positive()
      .describe('One-based position in files, including entries with incomplete metadata.'),
    page: z.int().positive().default(1).describe('First page, numbered from 1. Defaults to 1.'),
    limit: limitSchema(PDF_PAGE_LIMIT)
      .default(10)
      .describe(
        'Pages to read, default 10. Values above 100 are clamped with a notice or rejected when clamping is disabled.',
      ),
  })
  .optional()
  .describe('Read pages of a ReliefWeb PDF up to 50 MB. Omit sections when using attachment.');

const url = z.string().describe('Direct file URL.');
const filename = z.string().describe('Filename supplied by ReliefWeb.');

/** Ordered even when some fields are unavailable. */
export const reportFiles = z
  .array(
    z
      .object({
        url: url.optional(),
        filename: filename.optional(),
        description: z
          .string()
          .optional()
          .describe('File description, often identifying a language or volume.'),
        mimeType: z.string().optional().describe('Reported media type.'),
        sizeBytes: z.number().optional().describe('Reported size in bytes.'),
        pageCount: z.number().optional().describe('Reported number of pages.'),
      })
      .describe('One file in report order.'),
  )
  .describe('Files in selection order. The first entry is attachment.file 1.');

/** Page count comes from the downloaded document. */
export const reportAttachment = z
  .object({
    file: z.number().describe('One-based position in files.'),
    url,
    filename: filename.optional(),
    pageCount: z.number().describe('Number of pages in the PDF.'),
    pages: z
      .array(
        z
          .object({
            page: z.number().describe('One-based page number.'),
            text: z.string().describe('Extracted page text in reading order reported by the PDF.'),
            noExtractableText: z
              .literal(true)
              .optional()
              .describe('No non-whitespace text was extracted. The cause is unknown.'),
          })
          .describe('One PDF page.'),
      )
      .describe('Requested pages in order.'),
    nextPage: z
      .number()
      .optional()
      .describe('Pass as attachment.page for the next range in this file.'),
  })
  .optional()
  .describe('PDF text for the selected file and page range.');

/** Keep fileUrls selectable by itself. With both sections, each link belongs on its file. */
export function renderFiles(
  files: z.infer<typeof reportFiles> | undefined,
  fileUrls: string[] | undefined,
) {
  const linked = new Set<string>();
  const lines = (files ?? []).map((file, index) => {
    const details: string[] = [];
    if (file.url) {
      linked.add(file.url);
      details.push(markdownLink(file.filename ?? file.url, file.url));
    } else if (file.filename) details.push(escapeMarkdownInline(file.filename));
    if (file.description) details.push(escapeMarkdownInline(file.description));
    if (file.mimeType) details.push(escapeMarkdownInline(file.mimeType));
    if (file.sizeBytes != null) details.push(`${file.sizeBytes} bytes`);
    if (file.pageCount != null) details.push(`${file.pageCount} pages`);
    return `**File ${index + 1}:** ${details.join(' · ') || 'Metadata unavailable'}`;
  });
  const remaining = fileUrls?.filter((value) => !linked.has(value));
  if (remaining?.length)
    lines.push(`**Files:** ${remaining.map((value) => markdownLink(value, value)).join(', ')}`);
  return lines;
}

/** Fences expand to keep any backticks in the extracted text literal. */
export function renderAttachment(attachment: NonNullable<z.infer<typeof reportAttachment>>) {
  const lines = [
    `**File ${attachment.file}:** ${markdownLink(attachment.filename ?? attachment.url, attachment.url)} · ${attachment.pageCount} pages`,
  ];
  for (const entry of attachment.pages) {
    lines.push(`\n**Page ${entry.page}**`);
    if (entry.noExtractableText) lines.push('No extractable text.');
    if (entry.text) lines.push(markdown().codeBlock(entry.text).build());
  }
  if (attachment.nextPage) lines.push(`\n**nextPage:** ${attachment.nextPage}`);
  return lines;
}
