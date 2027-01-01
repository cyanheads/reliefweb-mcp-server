/**
 * @fileoverview ReliefWeb transport behavior through real handlers and abort-aware fetch.
 * @module tests/services/reliefweb-request.test
 */

import { config } from '@cyanheads/mcp-ts-core/config';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import {
  createInMemoryStorage,
  createMockContext,
  runToolContract,
} from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countryResource } from '@/mcp-server/resources/definitions/country.resource.js';
import { disasterResource } from '@/mcp-server/resources/definitions/disaster.resource.js';
import { reportResource } from '@/mcp-server/resources/definitions/report.resource.js';
import { reliefwebGetCountry } from '@/mcp-server/tools/definitions/get-country.tool.js';
import { reliefwebGetDisaster } from '@/mcp-server/tools/definitions/get-disaster.tool.js';
import { reliefwebGetJob } from '@/mcp-server/tools/definitions/get-job.tool.js';
import { reliefwebGetReport } from '@/mcp-server/tools/definitions/get-report.tool.js';
import { reliefwebGetTraining } from '@/mcp-server/tools/definitions/get-training.tool.js';
import { reliefwebListCountries } from '@/mcp-server/tools/definitions/list-countries.tool.js';
import { reliefwebListSources } from '@/mcp-server/tools/definitions/list-sources.tool.js';
import { reliefwebSearchDisasters } from '@/mcp-server/tools/definitions/search-disasters.tool.js';
import { reliefwebSearchJobs } from '@/mcp-server/tools/definitions/search-jobs.tool.js';
import { reliefwebSearchReports } from '@/mcp-server/tools/definitions/search-reports.tool.js';
import { reliefwebSearchTraining } from '@/mcp-server/tools/definitions/search-training.tool.js';
import {
  getReliefWeb,
  postReliefWeb,
  reliefWebDeadlineMs,
} from '@/services/reliefweb/reliefweb-request.js';
import {
  getReliefWebService,
  initReliefWebService,
} from '@/services/reliefweb/reliefweb-service.js';

beforeEach(() => {
  vi.stubEnv('RELIEFWEB_APP_NAME', 'operator-test');
  vi.useFakeTimers();
  initReliefWebService(config, createInMemoryStorage());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function stall(stage: string) {
  const mock = vi.fn((_url: unknown, init: RequestInit) => {
    const signal = init.signal!;
    if (stage === 'headers') {
      return new Promise<Response>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
      });
    }
    return Promise.resolve(
      new Response(
        new ReadableStream({
          start(controller) {
            signal.addEventListener('abort', () => controller.error(signal.reason));
          },
        }),
      ),
    );
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

it.each([
  [{ data: [], totalCount: 4 }, { offset: 4 }],
  [{ totalCount: 4 }, { offset: 5 }],
  [{ totalCount: 4, count: 0, data: [] }, { limit: 0 }],
] as const)('accepts empty pages when no rows are due (%j)', async (page, query) => {
  vi.stubGlobal('fetch', async () => Response.json(page));
  expect(await postReliefWeb('jobs', query, createMockContext())).toMatchObject({
    totalCount: 4,
    data: [],
  });
});

const row = { id: '1', fields: { id: 1, title: 'Report' } };
it.each([
  { totalCount: 0, data: [row] },
  { totalCount: 1, data: [] },
  { totalCount: 1, data: [row], count: 0 },
  { totalCount: 1, data: [{ id: 1, fields: { id: 2 } }] },
  { totalCount: 1, data: [{ fields: {} }] },
])('rejects contradictory or unidentified records (%j)', async (page) => {
  vi.stubGlobal('fetch', async () => Response.json(page));
  const service = getReliefWebService();
  const ctx = createMockContext();
  for (const read of [
    () => service.searchReports({}, ctx),
    () => service.getReport(1, ctx),
    () => service.getJob(1, ctx),
    () => service.getCountryArchive('SYR', 'keyContent', ctx),
  ]) {
    await expect(read()).rejects.toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      data: { reason: 'upstream_error', retryable: false },
    });
  }
});

it('checks the requested identity and the remaining page size', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({ totalCount: 1, data: [{ ...row, fields: { iso3: 'syr' } }] }),
  );
  const ctx = createMockContext();
  const service = getReliefWebService();
  for (const read of [
    () => service.getCountry('MOZ', ctx),
    () => service.getDisasterArchive(2, 'keyContent', ctx),
    () => service.getTraining(2, ctx),
    () => service.listSources({ offset: 1 }, ctx),
  ]) {
    await expect(read()).rejects.toMatchObject({ data: { reason: 'upstream_error' } });
  }
});

it('keeps usable links on both halves of a sparse profile', async () => {
  const link = { title: 'Appeal', url: 'https://reliefweb.int/node/54' };
  const entries = [null, { title: 42, url: [link.url] }, { ...link, date: {} }];
  vi.stubGlobal('fetch', async () =>
    Response.json({
      data: [
        {
          id: 1,
          fields: {
            name: 'Country',
            profile: { appeals_response_plans: { active: entries, archive: entries } },
          },
        },
      ],
    }),
  );
  const service = getReliefWebService();
  const ctx = createMockContext();
  const expected = [{ ...link, reportId: 54 }];
  expect((await service.getCountry('SYR', ctx))?.appealsResponsePlans).toEqual(expected);
  expect((await service.getCountryArchive('SYR', 'appealsResponsePlans', ctx))?.entries).toEqual(
    expected,
  );
});

it('keeps attachment positions and usable fields without coercing publisher or file metadata', async () => {
  const url = 'https://example.org/report.pdf';
  vi.stubGlobal('fetch', async () =>
    Response.json({
      data: [
        {
          id: 1,
          fields: {
            title: 'Report',
            origin: [url],
            file: [false, { url: [url] }, { url, filename: 42, filesize: {} }],
          },
        },
      ],
    }),
  );
  expect(await getReliefWebService().getReport(1, createMockContext())).toEqual({
    id: 1,
    title: 'Report',
    fileUrls: [url],
    files: [{}, {}, { url }],
  });
});

it('accepts the inner ID alone and optional metadata missing or null', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({ data: [{ fields: row.fields }], embedded: null }),
  );
  expect(await getReliefWebService().getReport(1, createMockContext())).toEqual({
    id: 1,
    title: 'Report',
  });
});

describe.each([
  ['GET', reliefwebGetReport, { id: 1 }],
  ['POST', reliefwebSearchReports, { limit: 1 }],
] as const)('%s', (_method, tool, input) => {
  it.each([
    ['bad JSON', 'private parser input', 'malformed JSON'],
    ['bad envelope', '{"error":"private"}', 'malformed response'],
    ['bad records', '{"data":[null],"totalCount":1}', 'malformed response'],
    ['HTML', '<html>private</html>', 'HTML'],
  ])('identifies %s on both surfaces', async (_, body, explanation) => {
    const mock = vi.fn(async () => new Response(body));
    vi.stubGlobal('fetch', mock);
    const pending = runToolContract(tool, input);
    await vi.runAllTimersAsync();
    const result = await pending;
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({
      error: {
        message: expect.stringContaining(explanation),
        data: { reason: 'upstream_error', recovery: { hint: expect.stringMatching(/retry/i) } },
      },
    });
    expect(result.content[0]).toMatchObject({ text: expect.stringContaining(explanation) });
    if (explanation !== 'HTML') {
      expect(result.structuredContent).toMatchObject({
        error: {
          data: {
            retryable: false,
            recovery: { hint: expect.stringMatching(/do not retry automatically/i) },
          },
        },
      });
      expect(result.content[0]).toMatchObject({
        text: expect.stringMatching(/do not retry automatically/i),
      });
    }
    expect(JSON.stringify(result)).not.toMatch(/private|operator-test|SyntaxError/);
    expect(mock).toHaveBeenCalledTimes(explanation === 'HTML' ? 4 : 1);
  });

  it('keeps numeric Retry-After and drops credential-bearing explanations', async () => {
    const mock = vi.fn(async () =>
      Response.json(
        {
          error: { message: 'See https://example.com/?appname=operator-test' },
        },
        { status: 429, headers: { 'Retry-After': '120' } },
      ),
    );
    vi.stubGlobal('fetch', mock);
    const result = await runToolContract(tool, input);
    expect(mock).toHaveBeenCalledOnce();
    expect(result.structuredContent).toMatchObject({
      error: {
        data: { reason: 'upstream_error', retryAfter: 120 },
      },
    });
    expect(result.content[0]).toMatchObject({ text: expect.stringContaining('retry after 120 s') });
    expect(JSON.stringify(result)).not.toContain('operator-test');
  });

  it.each(['headers', 'body'])('bounds stalled %s and retry backoff together', async (stage) => {
    const mock = stall(stage);
    const pending = runToolContract(tool, input);
    await vi.advanceTimersByTimeAsync(19_999);
    expect(mock.mock.calls[0]?.[1].signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(mock.mock.calls[0]?.[1].signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(mock).toHaveBeenCalledTimes(3);
    expect(mock.mock.calls[2]?.[1].signal?.aborted).toBe(true);
    const result = await pending;
    expect(result.structuredContent).toMatchObject({
      error: {
        data: { reason: 'upstream_error' },
        message: expect.stringMatching(/timed out/i),
      },
    });
    expect(result.content[0]).toMatchObject({ text: expect.stringMatching(/timed out/i) });
  });
});

it('recovers from a timeout on the next attempt', async () => {
  const mock = stall('body');
  const pending = getReliefWebService().searchReports({}, createMockContext());
  await vi.advanceTimersByTimeAsync(20_000);
  mock.mockResolvedValueOnce(Response.json({ data: [], totalCount: 0 }));
  await vi.advanceTimersByTimeAsync(2_000);
  expect(mock).toHaveBeenCalledTimes(2);
  expect(await pending).toEqual({ items: [], totalCount: 0 });
});

it.each(['headers', 'body', 'backoff'])(
  'preserves caller cancellation during %s',
  async (stage) => {
    const mock = stall(stage);
    const controller = new AbortController();
    const ctx = createMockContext({ signal: controller.signal });
    if (stage === 'backoff') mock.mockResolvedValueOnce(new Response('', { status: 503 }));
    const pending = getReliefWebService().getReport(1, ctx);
    await vi.advanceTimersByTimeAsync(1);
    controller.abort();
    await expect(pending).rejects.toBe(controller.signal.reason);
    expect(mock).toHaveBeenCalledOnce();
  },
);

it.each([
  [reliefwebGetCountry, { iso3: 'SYR' }],
  [reliefwebGetCountry, { iso3: 'SYR', archive: { list: 'keyContent' } }],
  [reliefwebGetDisaster, { id: 1 }],
  [reliefwebGetDisaster, { id: 1, archive: { list: 'keyContent' } }],
  [reliefwebGetJob, { id: 1 }],
  [reliefwebGetReport, { id: 1 }],
  [reliefwebGetTraining, { id: 1 }],
  [reliefwebListCountries, {}],
  [reliefwebListSources, {}],
  [reliefwebSearchDisasters, {}],
  [reliefwebSearchJobs, {}],
  [reliefwebSearchReports, {}],
  [reliefwebSearchTraining, {}],
] as const)(
  'carries the upstream explanation and recovery through %s (%j)',
  async (tool, input) => {
    const mock = vi.fn(async () =>
      Response.json(
        { error: { message: 'Rate limit exceeded.' } },
        {
          status: 429,
          headers: { 'Retry-After': '120' },
        },
      ),
    );
    vi.stubGlobal('fetch', mock);
    const result = await runToolContract(tool, input);
    expect(mock).toHaveBeenCalledOnce();
    expect(result.structuredContent).toMatchObject({
      error: {
        message: expect.stringContaining('Rate limit exceeded.'),
        code: JsonRpcErrorCode.ServiceUnavailable,
        data: {
          reason: 'upstream_error',
          retryAfter: 120,
          recovery: { hint: expect.stringMatching(/retry/i) },
        },
      },
    });
    const text = result.content
      .map((block) => (block.type === 'text' ? block.text : ''))
      .join('\n');
    expect(text).toContain('Rate limit exceeded.');
    expect(text).toContain('Recovery:');
    expect(text).toContain('retry after 120 s');
  },
);

it.each([reportResource, countryResource, disasterResource])(
  '$name declares recovery for a failed read',
  async (resource) => {
    vi.stubGlobal('fetch', async () =>
      Response.json({ error: { message: 'Not approved.' } }, { status: 403 }),
    );
    const ctx = createMockContext({ errors: resource.errors });
    await expect(resource.handler({ id: '1', iso3: 'SYR' }, ctx)).rejects.toMatchObject({
      message: expect.stringContaining('Not approved.'),
      code: JsonRpcErrorCode.ServiceUnavailable,
      data: { reason: 'upstream_error' },
    });
    expect(resource.errors?.find((e) => e.reason === 'upstream_error')?.recovery).toMatch(/retry/i);
  },
);

it('shares one absolute deadline between requests and starts no work once it expires', async () => {
  const mock = stall('body');
  const ctx = createMockContext();
  const deadline = reliefWebDeadlineMs();
  mock.mockResolvedValueOnce(Response.json({ data: [], totalCount: 0 }));
  await postReliefWeb('sources', {}, ctx, deadline);
  await vi.advanceTimersByTimeAsync(40_000);
  const pending = getReliefWeb('reports', 1, 'full', ctx, deadline);
  const check = expect(pending).rejects.toMatchObject({
    code: JsonRpcErrorCode.ServiceUnavailable,
    data: { reason: 'upstream_error' },
    message: expect.stringContaining('timed out'),
  });
  await vi.advanceTimersByTimeAsync(5_000);
  await check;
  expect(mock.mock.calls[1]?.[1].signal?.aborted).toBe(true);
  await expect(postReliefWeb('reports', {}, ctx, deadline)).rejects.toMatchObject({
    data: { reason: 'upstream_error' },
  });
  expect(mock).toHaveBeenCalledTimes(2);
});

it('keeps the configured appname out of a reflected explanation', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({ error: { message: 'Rejected operator-test.' } }, { status: 403 }),
  );
  const result = await runToolContract(reliefwebGetReport, { id: 1 });
  expect(result.structuredContent).toMatchObject({ error: { data: { reason: 'upstream_error' } } });
  expect(JSON.stringify(result)).not.toContain('operator-test');
});

it('preserves a missing GET as a single null result', async () => {
  const mock = vi.fn(async () => new Response('', { status: 404 }));
  vi.stubGlobal('fetch', mock);
  expect(await getReliefWebService().getReport(1, createMockContext())).toBeNull();
  expect(mock).toHaveBeenCalledOnce();
});
