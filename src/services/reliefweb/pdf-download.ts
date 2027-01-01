/**
 * @fileoverview Download a PDF in bounded ranges pinned to a single representation.
 * @module services/reliefweb/pdf-download
 */
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { httpErrorFromResponse, withRetry } from '@cyanheads/mcp-ts-core/utils';
import type { ReportFile } from './types.js';
import { upstreamErrorData } from './upstream-errors.js';

const CHUNK_BYTES = 2_097_152;
const MAX_BYTES = 50_000_000;

function tooLarge(bytes: number, source: 'reported' | 'received') {
  const size =
    source === 'reported' ? `Reported size: ${bytes} bytes.` : `Received at least ${bytes} bytes.`;
  return new McpError(JsonRpcErrorCode.InvalidParams, `The attachment exceeds 50 MB. ${size}`, {
    reason: 'attachment_too_large',
    ...(source === 'reported' ? { sizeBytes: bytes } : { receivedBytes: bytes }),
  });
}

function notPdf() {
  return new McpError(JsonRpcErrorCode.InvalidParams, 'The selected attachment is not a PDF.', {
    reason: 'not_pdf',
  });
}

function downloadFailure(message: string, retryable = true, retryAfter?: number) {
  return new McpError(
    JsonRpcErrorCode.ServiceUnavailable,
    !retryable || retryAfter === undefined ? message : `${message} Retry after ${retryAfter} s.`,
    {
      reason: 'attachment_download_failed',
      retryable,
      ...(!retryable && {
        recovery: { hint: 'Check the file URL in files or choose another attachment.' },
      }),
      ...(retryable && retryAfter !== undefined && { retryAfter }),
    },
  );
}

interface ByteRange {
  begin: number;
  end: number;
  version?: { etag: string; total: number };
}

function inconsistent() {
  return downloadFailure('ReliefWeb returned inconsistent attachment ranges.', false);
}

function validateRange(headers: Headers, range: ByteRange | undefined) {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(headers.get('content-range') ?? '');
  if (!range || !match) throw inconsistent();
  const total = Number(match[3]);
  if (total > MAX_BYTES) throw tooLarge(total, 'reported');
  const end = Math.min(range.end, total);
  const etag = headers.get('etag');
  if (
    range.begin >= end ||
    Number(match[1]) !== range.begin ||
    Number(match[2]) !== end - 1 ||
    (headers.get('content-encoding')?.toLowerCase() ?? 'identity') !== 'identity' ||
    (range.version && (range.version.total !== total || range.version.etag !== etag))
  )
    throw inconsistent();
  return { total, length: end - range.begin, etag };
}

async function download(url: URL, signal: AbortSignal, remainingMs: number, range?: ByteRange) {
  const attempt = new AbortController();
  const timer = setTimeout(() => attempt.abort(), Math.min(20_000, remainingMs));
  const combined = AbortSignal.any([signal, attempt.signal]);
  try {
    const response = await fetch(url, {
      signal: combined,
      redirect: 'manual',
      headers: {
        Accept: 'application/pdf',
        // ReliefWeb can return 404 for the default Node fetch identity.
        'User-Agent': 'reliefweb-mcp-server (+https://github.com/cyanheads/reliefweb-mcp-server)',
        'Accept-Encoding': 'identity',
        ...(range && { Range: `bytes=${range.begin}-${range.end - 1}` }),
        ...(range?.version && { 'If-Range': range.version.etag }),
      },
    });
    if ((response.status !== 200 && response.status !== 206) || !response.body) {
      await response.body?.cancel();
      const status = response.status;
      const { retryAfter } = upstreamErrorData(
        await httpErrorFromResponse(response, { captureBody: false }),
      );
      throw downloadFailure(
        `Attachment download returned HTTP ${status}.`,
        [408, 429, 500, 502, 503, 504].includes(status),
        retryAfter,
      );
    }
    const declared = Number(response.headers.get('content-length'));

    let partial: ReturnType<typeof validateRange> | undefined;
    try {
      if (declared > MAX_BYTES) throw tooLarge(declared, 'reported');
      if (response.status === 206) {
        partial = validateRange(response.headers, range);
        if (response.headers.has('content-length') && declared !== partial.length)
          throw inconsistent();
        if (
          partial.length < partial.total &&
          !/^"[\x21\x23-\x7e\x80-\xff]*"$/.test(partial.etag ?? '')
        ) {
          await response.body.cancel();
          return null;
        }
      } else if (range?.version || response.headers.has('content-range')) throw inconsistent();
    } catch (error) {
      await response.body.cancel();
      throw error;
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      combined.throwIfAborted();
      size += chunk.byteLength;
      if (size > MAX_BYTES) throw tooLarge(size, 'received');
      if (partial && size > partial.length) throw inconsistent();
      chunks.push(chunk);
    }
    combined.throwIfAborted();
    if (partial && size !== partial.length) throw inconsistent();
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    if (!range?.begin && !Buffer.from(bytes.buffer, 0, Math.min(1024, size)).includes('%PDF-'))
      throw notPdf();
    return {
      bytes,
      version:
        partial?.etag && partial.total > size
          ? { etag: partial.etag, total: partial.total }
          : undefined,
    };
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof McpError) throw error;
    if (attempt.signal.aborted) throw downloadFailure('The attachment download timed out.');
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw downloadFailure('ReliefWeb did not deliver the attachment.');
  } finally {
    clearTimeout(timer);
  }
}

async function request(url: URL, signal: AbortSignal, deadlineMs: number, range?: ByteRange) {
  const remaining = deadlineMs - Date.now();
  if (remaining <= 0) throw downloadFailure('The attachment download timed out.');
  try {
    return await withRetry(({ signal, remainingMs }) => download(url, signal, remainingMs, range), {
      signal,
      deadlineMs: remaining,
      operation: 'ReliefWeb attachment download',
    });
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof McpError && error.data?.reason === 'retry_deadline_exceeded')
      throw downloadFailure('The attachment download timed out.');
    throw error;
  }
}

/** Check the attachment metadata before opening a connection. Fall back to one whole response when a partial response cannot be pinned. */
export async function openPdf(url: URL, file: ReportFile, signal: AbortSignal, deadlineMs: number) {
  if (file.sizeBytes !== undefined && file.sizeBytes > MAX_BYTES)
    throw tooLarge(file.sizeBytes, 'reported');
  if (
    file.mimeType &&
    !['application/pdf', 'application/octet-stream'].includes(file.mimeType.toLowerCase())
  )
    throw notPdf();

  const initial =
    (await request(url, signal, deadlineMs, { begin: 0, end: CHUNK_BYTES })) ??
    (await request(url, signal, deadlineMs));
  if (!initial) throw inconsistent();
  const { bytes, version } = initial;
  return {
    bytes,
    total: version?.total ?? bytes.length,
    async read(begin: number, end: number, signal: AbortSignal) {
      if (!version || begin < CHUNK_BYTES || end <= begin || end > version.total)
        throw inconsistent();
      const result = await request(url, signal, deadlineMs, { begin, end, version });
      if (!result) throw inconsistent();
      return result.bytes;
    },
  };
}
