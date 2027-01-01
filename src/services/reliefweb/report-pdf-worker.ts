/**
 * @fileoverview Isolate PDF.js CPU work so the caller can interrupt parsing.
 * @module services/reliefweb/report-pdf-worker
 */
import { type MessagePort, parentPort, workerData } from 'node:worker_threads';
import { extractText, getDocumentProxy, getResolvedPDFJS } from 'unpdf';

/** A single in-memory document transferred to this worker. */
export interface PdfJob {
  bytes: Uint8Array<ArrayBuffer>;
  pages: number[];
  total: number;
}

async function parse({ bytes, pages, total }: PdfJob, port: MessagePort) {
  const options = { verbosity: 0, stopAtErrors: true };
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  if (bytes.length === total) {
    pdf = await getDocumentProxy(bytes, options);
  } else {
    const { PDFDataRangeTransport } = await getResolvedPDFJS();
    const range = new PDFDataRangeTransport(total, bytes, true);
    range.requestDataRange = (begin, end) => port.postMessage({ begin, end });
    port.on('message', ({ begin, bytes }: { begin: number; bytes: Uint8Array }) =>
      range.onDataRange(begin, bytes),
    );
    pdf = await getDocumentProxy(
      { range, rangeChunkSize: bytes.length, disableStream: true, disableAutoFetch: true },
      options,
    );
  }
  try {
    return await extractText(pdf, { pages });
  } finally {
    await pdf.loadingTask.destroy();
  }
}

/** Final worker reply after all requested byte ranges have arrived. */
export type PdfResult = Awaited<ReturnType<typeof parse>>;
if (parentPort) parentPort.postMessage(await parse(workerData, parentPort));
