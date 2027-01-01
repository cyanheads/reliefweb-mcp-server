/**
 * @fileoverview Bounded in-memory reads of a single ReliefWeb PDF attachment.
 * @module services/reliefweb/report-pdf
 */
import { on } from 'node:events';
import { extname } from 'node:path';
import { Worker } from 'node:worker_threads';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { openPdf } from './pdf-download.js';
import type { PdfJob, PdfResult } from './report-pdf-worker.js';
import type { ReportDetail } from './types.js';

async function readPages(
  pdf: Awaited<ReturnType<typeof openPdf>>,
  pages: number[],
  signal: AbortSignal,
  deadlineMs: number,
) {
  const failed = new McpError(JsonRpcErrorCode.SerializationError, 'The PDF could not be read.', {
    reason: 'attachment_parse_failed',
  });
  const timedOut = new McpError(JsonRpcErrorCode.SerializationError, 'PDF extraction timed out.', {
    reason: 'attachment_parse_failed',
  });
  if (deadlineMs <= Date.now()) throw timedOut;
  const stop = new AbortController();
  const combined = AbortSignal.any([signal, stop.signal]);
  const job = { bytes: pdf.bytes, total: pdf.total, pages } satisfies PdfJob;
  const worker = new Worker(
    new URL(`./report-pdf-worker${extname(import.meta.url)}`, import.meta.url),
    {
      workerData: job,
      transferList: [job.bytes.buffer],
      execArgv: [],
    },
  );
  const parseTimer = () => setTimeout(() => stop.abort(timedOut), deadlineMs - Date.now());
  let timer = parseTimer();
  worker.once('error', () => stop.abort(failed));
  worker.once('exit', () => stop.abort(failed));
  try {
    // PDF.js coalesces missing chunks. Serve those requests serially under the same deadline.
    for await (const [message] of on(worker, 'message', { signal: combined })) {
      const reply: PdfResult | { begin: number; end: number } = message;
      if ('text' in reply) return reply;
      const { begin, end } = reply;
      // The download owns the deadline while PDF.js waits for data.
      clearTimeout(timer);
      const bytes = await pdf.read(begin, end, combined);
      combined.throwIfAborted();
      timer = parseTimer();
      worker.postMessage({ begin, bytes }, [bytes.buffer]);
    }
    throw failed;
  } catch (error) {
    combined.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

/** Select by metadata position only. Page bounds come from the PDF itself. */
export async function readReportPdf(
  report: ReportDetail,
  selection: { file: number; page: number; limit: number },
  signal: AbortSignal,
  deadlineMs: number,
) {
  signal.throwIfAborted();
  const { file, page, limit } = selection;
  const selected = report.files?.[file - 1];
  if (!selected)
    throw new McpError(
      JsonRpcErrorCode.InvalidParams,
      `Report ${report.id} has ${report.files?.length ?? 0} listed files. File ${file} is unavailable.`,
      { reason: 'invalid_attachment' },
    );
  const url = selected.url ? URL.parse(selected.url) : null;
  if (
    !selected.url ||
    url?.origin !== 'https://reliefweb.int' ||
    url.username ||
    url.password ||
    !url.pathname.startsWith('/attachments/') ||
    url.pathname === '/attachments/' ||
    url.search ||
    url.hash
  ) {
    throw new McpError(
      JsonRpcErrorCode.InvalidParams,
      'The file lacks a direct ReliefWeb attachment URL.',
      { reason: 'invalid_attachment' },
    );
  }
  const pdf = await openPdf(url, selected, signal, deadlineMs);
  signal.throwIfAborted();
  const numbers = Array.from({ length: limit }, (_, i) => page + i);
  const { text, totalPages: pageCount } = await readPages(pdf, numbers, signal, deadlineMs);
  signal.throwIfAborted();
  if (page > pageCount)
    throw new McpError(
      JsonRpcErrorCode.InvalidParams,
      `Page ${page} is past the last page (${pageCount}).`,
      { reason: 'invalid_attachment_page', pageCount },
    );
  const pages = text.map((value, i) => ({
    page: page + i,
    text: value,
    ...(!value.trim() && { noExtractableText: true as const }),
  }));
  const nextPage = page + pages.length;
  return {
    file,
    url: selected.url,
    ...(selected.filename && { filename: selected.filename }),
    pageCount,
    pages,
    ...(nextPage <= pageCount && { nextPage }),
  };
}
