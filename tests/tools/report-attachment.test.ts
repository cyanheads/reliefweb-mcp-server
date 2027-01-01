/**
 * @fileoverview Report PDFs through the real service, worker and MCP contract.
 * @module tests/tools/report-attachment
 */
import { config } from '@cyanheads/mcp-ts-core/config';
import { createInMemoryStorage, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { Parser } from 'commonmark';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reliefwebGetReport } from '@/mcp-server/tools/definitions/get-report.tool.js';
import { initReliefWebService } from '@/services/reliefweb/reliefweb-service.js';

const url = 'https://reliefweb.int/attachments/example/brief.pdf';
const origin = 'https://example.org/brief';
const file = {
  url,
  filename: 'brief.pdf',
  pagecount: 30,
  filesize: '1405',
  description: 'A *brief*',
  mimetype: 'application/pdf',
};
const fields = { title: 'Brief', origin, file: [{}, file] };
const first = { id: 1, attachment: { file: 2 } };

beforeEach(() => {
  vi.stubEnv('RELIEFWEB_APP_NAME', 'operator-test');
  initReliefWebService(config, createInMemoryStorage());
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected request'));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
function metadata(data: unknown = fields) {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ data: [{ id: 1, fields: data }] }));
}

function content(result: Awaited<ReturnType<typeof runToolContract>>) {
  return result.content.map((block) => (block.type === 'text' ? block.text : '')).join('\n');
}

/** ASCII-only PDF with a blank page and embedded Markdown. */
function pdf(count = 12, gapBytes = 0) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${count} /Kids [${Array.from({ length: count }, (_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  for (let page = 1; page <= count; page++) {
    const stream =
      page === 2 ? '' : `BT /F1 12 Tf 50 600 Td (Page ${page} \`\`\` [link] *bold*) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  }
  let body = '%PDF-1.4\n';
  const offsets = objects.map((value, index) => {
    if (index === 7 || index === 9) body += ' '.repeat(gapBytes);
    const offset = body.length;
    body += `${index + 1} 0 obj\n${value}\nendobj\n`;
    return `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  return new Response(
    `${body}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\nstartxref\n${body.length}\n%%EOF`,
    { headers: { 'content-type': 'application/pdf' } },
  );
}

it('reads a page between gaps in a large PDF', async () => {
  metadata();
  vi.mocked(fetch).mockResolvedValueOnce(pdf(4, 4_194_304));
  const result = await runToolContract(reliefwebGetReport, {
    id: 1,
    attachment: { file: 2, page: 3, limit: 1 },
  });
  expect(result.structuredContent).toMatchObject({
    attachment: { pageCount: 4, pages: [{ page: 3, text: 'Page 3 ``` [link] *bold*' }] },
  });
  expect(content(result)).toContain('Page 3 ``` [link] *bold*');
});

it('reads only the selected file, fences text and reports empty pages on both surfaces', async () => {
  metadata();
  vi.mocked(fetch).mockResolvedValueOnce(pdf());
  const result = await runToolContract(reliefwebGetReport, first);
  expect(result.structuredContent).toMatchObject({
    kind: 'attachment',
    id: 1,
    title: 'Brief',
    attachment: { file: 2, url, filename: 'brief.pdf', pageCount: 12, nextPage: 11 },
  });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(String(vi.mocked(fetch).mock.calls[1]?.[0])).toBe(url);
  expect(vi.mocked(fetch).mock.calls[1]?.[1]?.redirect).toBe('manual');
  const { attachment } = reliefwebGetReport.output.parse(result.structuredContent);
  expect(attachment?.pages).toHaveLength(10);
  expect(attachment?.pages[1]).toEqual({ page: 2, text: '', noExtractableText: true });
  const rendered = content(result);
  for (const token of [
    url,
    'brief.pdf',
    'File 2',
    '12 pages',
    'nextPage',
    '11',
    'No extractable text',
  ])
    expect(rendered).toContain(token);
  const walker = new Parser().parse(rendered).walker();
  const blocks = [];
  for (let event = walker.next(); event; event = walker.next()) {
    if (event.entering && event.node.type === 'code_block') blocks.push(event.node.literal);
  }
  expect(blocks[0]).toBe('Page 1 ``` [link] *bold*\n');
  expect(blocks).toContain('Page 10 ``` [link] *bold*\n');
  expect(rendered).not.toContain('Page 11 ```');
});

it('follows the actual page count, clamps, and stops on the final page', async () => {
  metadata();
  vi.mocked(fetch).mockResolvedValueOnce(pdf(101));
  const result = await runToolContract(reliefwebGetReport, {
    id: 1,
    attachment: { file: 2, limit: 101 },
  });
  const { attachment } = reliefwebGetReport.output.parse(result.structuredContent);
  expect(attachment?.pages).toHaveLength(100);
  expect(attachment?.nextPage).toBe(101);
  expect(result.structuredContent).toMatchObject({
    notice: 'Requested limit 101; applied limit 100.',
  });
  expect(content(result)).toContain('Requested limit 101; applied limit 100.');
  metadata();
  vi.mocked(fetch).mockResolvedValueOnce(pdf(101));
  const last = await runToolContract(reliefwebGetReport, {
    id: 1,
    attachment: { file: 2, page: 101 },
  });
  expect(last.structuredContent).toMatchObject({
    attachment: { pageCount: 101, pages: [{ page: 101 }] },
  });
  expect(last.structuredContent).not.toHaveProperty('attachment.nextPage');
  expect(content(last)).toContain('Page 101 ```');
  expect(content(last)).not.toContain('nextPage');
});

it.each(
  [undefined, ['files'], ['fileUrls'], ['files', 'fileUrls']].map((sections) => ({ sections })),
)('renders file links once without downloading for $sections', async ({ sections }) => {
  metadata();
  const result = await runToolContract(reliefwebGetReport, {
    id: 1,
    ...(sections && { sections }),
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(result.structuredContent).toMatchObject({
    notice: expect.stringContaining('attachment.file'),
  });
  const rendered = content(result);
  expect(rendered).toContain('attachment.file');
  expect(rendered.split(`(<${url}>)`)).toHaveLength(2);
  if (!sections || sections.includes('files')) {
    expect(result.structuredContent).toMatchObject({
      files: [
        {},
        {
          url,
          filename: 'brief.pdf',
          description: 'A *brief*',
          sizeBytes: 1405,
          mimeType: 'application/pdf',
          pageCount: 30,
        },
      ],
    });
    for (const token of [
      'File 1',
      'File 2',
      'brief.pdf',
      'A \\*brief\\*',
      '30 pages',
      '1405 bytes',
      'application/pdf',
    ])
      expect(rendered).toContain(token);
  } else expect(result.structuredContent).not.toHaveProperty('files');
  if (!sections || sections.includes('fileUrls'))
    expect(result.structuredContent).toMatchObject({ fileUrls: [url] });
  else expect(result.structuredContent).not.toHaveProperty('fileUrls');
  if (!sections) {
    expect(result.structuredContent).toMatchObject({ originUrl: origin });
    expect(rendered).toContain(`(<${origin}>)`);
  }
});

const chunkBytes = 2_097_152;

function partial(bytes: Uint8Array<ArrayBuffer>, begin: number, end: number, etag = '"version"') {
  return new Response(bytes.slice(begin, end), {
    status: 206,
    headers: {
      'content-range': `bytes ${begin}-${end - 1}/${bytes.length}`,
      ...(etag && { etag }),
    },
  });
}

it('fetches the index and requested page by range with the original validator', async () => {
  metadata();
  const bytes = new Uint8Array(await pdf(4, 2 * chunkBytes).arrayBuffer());
  const ranges: string[] = [];
  vi.mocked(fetch).mockImplementation(async (_, init) => {
    const headers = new Headers(init?.headers);
    const range = headers.get('range');
    if (!range) return new Response(bytes);
    ranges.push(range);
    const [begin, last] = range.slice(6).split('-');
    return partial(bytes, Number(begin), Number(last) + 1);
  });
  const result = await runToolContract(reliefwebGetReport, {
    id: 1,
    attachment: { file: 2, page: 3, limit: 1 },
  });
  expect(result.structuredContent).toMatchObject({
    attachment: { pageCount: 4, pages: [{ page: 3, text: 'Page 3 ``` [link] *bold*' }] },
  });
  expect(content(result)).toContain('Page 3 ``` [link] *bold*');
  expect(ranges).toEqual([
    'bytes=0-2097151',
    `bytes=8388608-${bytes.length - 1}`,
    'bytes=4194304-6291455',
    'bytes=6291456-8388607',
  ]);
  for (const [index, [target, init]] of vi.mocked(fetch).mock.calls.slice(1).entries()) {
    expect(String(target)).toBe(url);
    expect(init?.redirect).toBe('manual');
    const headers = new Headers(init?.headers);
    expect(headers.get('accept-encoding')).toBe('identity');
    expect(headers.get('user-agent')).toContain('reliefweb-mcp-server');
    expect(headers.get('if-range')).toBe(index === 0 ? null : '"version"');
  }
});

const chooseFile = 'Check the file URL in files or choose another attachment.';

it('accepts a complete 206 without a validator in one request', async () => {
  metadata();
  const bytes = new Uint8Array(await pdf().arrayBuffer());
  vi.mocked(fetch).mockResolvedValueOnce(partial(bytes, 0, bytes.length, ''));
  const result = await runToolContract(reliefwebGetReport, first);
  expect(result.structuredContent).toMatchObject({ attachment: { pageCount: 12 } });
  expect(content(result)).toContain('Page 10 ```');
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each(['', 'W/"weak"', 'invalid', '"one", "two"'])(
  'falls back to one whole download for ETag %j',
  async (etag) => {
    metadata();
    const bytes = new Uint8Array(await pdf(4, chunkBytes).arrayBuffer());
    vi.mocked(fetch)
      .mockResolvedValueOnce(partial(bytes, 0, chunkBytes, etag))
      .mockResolvedValueOnce(pdf(5));
    const result = await runToolContract(reliefwebGetReport, first);
    expect(result.structuredContent).toMatchObject({ attachment: { pageCount: 5 } });
    expect(content(result)).toContain('Page 5 ```');
    expect(fetch).toHaveBeenCalledTimes(3);
    const headers = new Headers(vi.mocked(fetch).mock.calls[2]?.[1]?.headers);
    expect(headers.has('range')).toBe(false);
    expect(headers.has('if-range')).toBe(false);
  },
);

it.each([
  ['bytes 0-4/50000001', 'attachment_too_large'],
  ['bytes 1-5/6', 'attachment_download_failed'],
  ['bytes 0-4/*', 'attachment_download_failed'],
  ['bytes 0-3/5', 'attachment_download_failed'],
  ['bytes 0-6/7', 'attachment_download_failed'],
  ['bytes 0-3/4', 'attachment_download_failed'],
  ['bytes 0-4/5', 'not_pdf'],
] as const)('validates partial response %s', async (range, reason) => {
  metadata();
  vi.mocked(fetch).mockResolvedValueOnce(
    new Response('abcde', { status: 206, headers: { 'content-range': range } }),
  );
  const result = await runToolContract(reliefwebGetReport, first);
  failure(result, reason, reason === 'attachment_download_failed' ? chooseFile : undefined);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each(['changed', 'missing', 'total', 'offset', 'ignored', 'redirect', 'truncated'])(
  'rejects a %s range during extraction',
  async (problem) => {
    metadata();
    const bytes = new Uint8Array(await pdf(4, chunkBytes).arrayBuffer());
    const begin = 2 * chunkBytes;
    const next = partial(bytes, begin, bytes.length);
    if (problem === 'changed') next.headers.set('etag', '"new"');
    if (problem === 'missing') next.headers.delete('etag');
    if (problem === 'total')
      next.headers.set('content-range', `bytes ${begin}-${bytes.length - 1}/${bytes.length + 1}`);
    if (problem === 'offset')
      next.headers.set('content-range', `bytes ${begin + 1}-${bytes.length - 1}/${bytes.length}`);
    vi.mocked(fetch)
      .mockResolvedValueOnce(partial(bytes, 0, chunkBytes))
      .mockResolvedValueOnce(
        problem === 'ignored'
          ? pdf()
          : problem === 'redirect'
            ? new Response('private-data', { status: 302, headers: { 'retry-after': '2' } })
            : problem === 'truncated'
              ? new Response('bad', { status: 206, headers: next.headers })
              : next,
      );
    const result = await runToolContract(reliefwebGetReport, first);
    failure(result, 'attachment_download_failed', chooseFile);
    expect(result.structuredContent).toMatchObject({ error: { data: { retryable: false } } });
    expect(content(result)).toContain(`Recovery: ${chooseFile}`);
    expect(content(result)).not.toContain('Retry after');
    expect(fetch).toHaveBeenCalledTimes(3);
  },
);

it.each(['abort', 'deadline'])(
  'stops an in-flight range and the waiting worker on %s',
  async (stop) => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15_000));
      return Response.json({ data: [{ id: 1, fields }] });
    });
    const bytes = new Uint8Array(await pdf(4, chunkBytes).arrayBuffer());
    const started = Promise.withResolvers<AbortSignal>();
    const caller = new AbortController();
    vi.mocked(fetch)
      .mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15_000));
        return partial(bytes, 0, chunkBytes);
      })
      .mockImplementationOnce(async (_, init) => {
        const signal = init?.signal;
        if (!signal) throw new Error('Missing range signal');
        started.resolve(signal);
        return new Promise<Response>((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
        );
      });
    const pending = runToolContract(reliefwebGetReport, first, {
      context: { signal: caller.signal },
    });
    await vi.advanceTimersByTimeAsync(30_000);
    const active = await started.promise;
    if (stop === 'abort') caller.abort();
    else await vi.advanceTimersByTimeAsync(15_000);
    const result = await pending;
    expect(active.aborted).toBe(true);
    if (stop === 'abort') {
      expect(result.structuredContent).toMatchObject({ error: { code: -32011 } });
      expect(content(result)).toContain('operation was aborted');
    } else {
      failure(result, 'attachment_download_failed');
      expect(content(result)).toContain('timed out');
    }
    expect(fetch).toHaveBeenCalledTimes(3);
  },
);

function failure(
  result: Awaited<ReturnType<typeof runToolContract>>,
  reason: string,
  override?: string,
) {
  expect(result.isError).toBe(true);
  const contract = reliefwebGetReport.errors?.find((entry) => entry.reason === reason);
  expect(contract).toBeDefined();
  const hint = override ?? contract?.recovery;
  expect(result.structuredContent).toMatchObject({
    error: { code: contract?.code, data: { reason, recovery: { hint } } },
  });
  expect(content(result)).toContain(hint);
  expect(content(result)).toContain(reason);
  expect(JSON.stringify(result)).not.toMatch(/operator-test|private-data/);
}

it.each([
  {},
  { file: 0 },
  { file: 1.2 },
  { file: 1, page: 0 },
  { file: 1, limit: -1 },
  { file: 1, limit: 1.1 },
  { file: 1, url },
])('rejects invalid selection %j before fetching', async (attachment) => {
  const input: { id: number; [key: string]: unknown } = { id: 1, attachment };
  const result = await runToolContract(reliefwebGetReport, input);
  expect(result.structuredContent).toMatchObject({
    error: { data: { reason: 'invalid_arguments' } },
  });
  expect(content(result)).toContain('invalid_arguments');
  expect(fetch).not.toHaveBeenCalled();
});

it('rejects conflicting selectors before fetching', async () => {
  failure(
    await runToolContract(reliefwebGetReport, { ...first, sections: ['files'] }),
    'selector_conflict',
  );
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  {},
  { url: 'not a URL' },
  { url: 'http://reliefweb.int/attachments/test.pdf' },
  { url: 'https://reliefweb.int.example.org/attachments/a' },
  { url: 'https://user:private-data@reliefweb.int/attachments/test.pdf' },
  { url: 'https://reliefweb.int:8443/attachments/test.pdf' },
  { url: 'https://reliefweb.int/attachments/../test.pdf' },
  { url: `${url}?token=private-data` },
])('refuses untrusted file metadata %j', async (entry) => {
  metadata({ file: [file, entry] });
  failure(await runToolContract(reliefwebGetReport, first), 'invalid_attachment');
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each([
  [[], 'invalid_attachment'],
  [[file, { ...file, mimetype: 'image/jpeg' }], 'not_pdf'],
  [[file, { ...file, filesize: '50000001' }], 'attachment_too_large'],
] as const)('rejects selection without fetching %j', async (files, reason) => {
  metadata({ file: files });
  const result = await runToolContract(reliefwebGetReport, first);
  failure(result, reason);
  if (reason === 'attachment_too_large') expect(content(result)).toContain('50000001 bytes');
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each([
  [
    () =>
      new Response('private-data', { status: 302, headers: { location: 'https://example.org' } }),
    'attachment_download_failed',
    '302',
  ],
  [
    () => new Response('private-data', { status: 429, headers: { 'retry-after': '120' } }),
    'attachment_download_failed',
    '120 s',
  ],
  [
    () => new Response('private-data', { headers: { 'content-length': '50000002' } }),
    'attachment_too_large',
    '50000002 bytes',
  ],
  [() => new Response('private-data'), 'not_pdf', 'PDF'],
  [() => new Response('%PDF-1.7 private-data'), 'attachment_parse_failed', 'PDF'],
] as const)('handles download and parse failures %s', async (response, reason, expected) => {
  metadata();
  vi.mocked(fetch).mockResolvedValueOnce(response());
  const result = await runToolContract(reliefwebGetReport, first);
  failure(result, reason, expected === '302' ? chooseFile : undefined);
  expect(content(result)).toContain(expected);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('cancels a streamed body beyond the ceiling despite a smaller declared size', async () => {
  metadata();
  const chunk = new Uint8Array(1_000_000);
  const cancel = vi.fn();
  vi.mocked(fetch).mockResolvedValueOnce(
    new Response(
      new ReadableStream({
        pull(controller) {
          controller.enqueue(chunk);
        },
        cancel,
      }),
      { headers: { 'content-length': '10' } },
    ),
  );
  const result = await runToolContract(reliefwebGetReport, first);
  failure(result, 'attachment_too_large');
  expect(content(result)).toContain('at least 51000000 bytes');
  expect(cancel).toHaveBeenCalledOnce();
});

it('reports the actual last page when the requested page is out of bounds', async () => {
  metadata();
  vi.mocked(fetch).mockResolvedValueOnce(pdf());
  const result = await runToolContract(reliefwebGetReport, {
    id: 1,
    attachment: { file: 2, page: 13 },
  });
  failure(result, 'invalid_attachment_page');
  expect(content(result)).toContain('last page (12)');
});

it('honors a strict startup ceiling', async () => {
  vi.stubEnv('RELIEFWEB_CLAMP_LIMITS', 'false');
  vi.resetModules();
  const { reliefwebGetReport: strict } = await import(
    '@/mcp-server/tools/definitions/get-report.tool.js'
  );
  expect(strict.input.safeParse({ id: 1, attachment: { file: 2, limit: 100 } }).success).toBe(true);
  expect(strict.input.safeParse({ id: 1, attachment: { file: 2, limit: 101 } }).success).toBe(
    false,
  );
});

it('bounds the entire attempt including the body, charging metadata time against retries', async () => {
  vi.useFakeTimers();
  vi.mocked(fetch)
    .mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15_000));
      return Response.json({ data: [{ id: 1, fields }] });
    })
    .mockImplementation(async (_, init) => {
      const signal = init!.signal!;
      return new Response(
        new ReadableStream({
          start(controller) {
            signal.addEventListener('abort', () => controller.error(signal.reason));
          },
        }),
      );
    });
  const pending = runToolContract(reliefwebGetReport, first);
  await vi.advanceTimersByTimeAsync(34_999);
  expect(vi.mocked(fetch).mock.calls[1]?.[1]?.signal?.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(vi.mocked(fetch).mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(vi.mocked(fetch).mock.calls[2]?.[1]?.signal?.aborted).toBe(true);
  failure(await pending, 'attachment_download_failed');
});

it('propagates cancellation during the download without retry', async () => {
  metadata();
  const controller = new AbortController();
  const started = Promise.withResolvers<void>();
  vi.mocked(fetch).mockImplementationOnce(async (_, init) => {
    const signal = init!.signal!;
    return new Response(
      new ReadableStream({
        start(stream) {
          signal.addEventListener('abort', () => stream.error(signal.reason));
          started.resolve();
        },
      }),
    );
  });
  const pending = runToolContract(reliefwebGetReport, first, {
    context: { signal: controller.signal },
  });
  await started.promise;
  controller.abort();
  const result = await pending;
  expect(result.structuredContent).toMatchObject({ error: { code: -32011 } });
  expect(content(result)).toContain('operation was aborted');
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('retries transient download failures but never repeats the metadata call', async () => {
  vi.useFakeTimers();
  metadata();
  vi.mocked(fetch)
    .mockResolvedValueOnce(new Response('private-data', { status: 503 }))
    .mockRejectedValueOnce(new TypeError('private-data'))
    .mockResolvedValueOnce(new Response('private-data', { status: 404 }));
  const pending = runToolContract(reliefwebGetReport, first);
  await vi.runAllTimersAsync();
  const result = await pending;
  failure(result, 'attachment_download_failed', chooseFile);
  expect(content(result)).toContain('404');
  expect(
    vi
      .mocked(fetch)
      .mock.calls.slice(1)
      .map(([input]) => String(input)),
  ).toEqual([url, url, url]);
});
