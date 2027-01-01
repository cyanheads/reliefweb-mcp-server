/**
 * @fileoverview Resolve organization names through the archive directory and inspect outgoing predicates.
 * @module tests/tools/source-filter.test
 */
import { config } from '@cyanheads/mcp-ts-core/config';
import {
  createInMemoryStorage,
  createMockContext,
  runToolContract,
} from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reliefwebSearchJobs as jobs } from '@/mcp-server/tools/definitions/search-jobs.tool.js';
import { reliefwebSearchReports as reports } from '@/mcp-server/tools/definitions/search-reports.tool.js';
import { reliefwebSearchTraining as training } from '@/mcp-server/tools/definitions/search-training.tool.js';
import {
  getReliefWebService,
  initReliefWebService,
} from '@/services/reliefweb/reliefweb-service.js';

const data = [
  [277, 'Anti-Slavery International', 'Anti-Slavery International'],
  [488, 'Advocacy Project', 'AP'],
  [519, 'Government of Sudan', 'Govt. Sudan'],
  [535, 'African Centre', 'ACCORD'],
  [1503, 'UN Office', 'OCHA'],
  [1741, 'World Food Programme', 'WFP'],
  [1772, 'International Centre', 'ICDDR,B'],
  [1840, 'Associated Press', 'AP'],
  [1979, "UN Children's Fund", 'UNICEF'],
  [2904, 'Médecins Sans Frontières', 'MSF'],
  [3693, 'Hope Foundation', 'HF'],
  [14753, 'Hope Foundation', 'Hope'],
  [15344, 'Accord Worldwide', 'Accord'],
  [50931, 'Youth Opportunity & Transformation in Africa', 'YOTA'],
].map(([id, name, shortname]) => ({ id: String(id), fields: { id, name, shortname } }));
beforeEach(() => {
  vi.stubEnv('RELIEFWEB_APP_NAME', 'test-app');
  initReliefWebService(config, createInMemoryStorage());
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    Response.json(
      String(url).includes('/sources?')
        ? { totalCount: data.length, data }
        : { totalCount: 0, data: [] },
    ),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
function posted() {
  return JSON.parse(String(vi.mocked(fetch).mock.lastCall?.[1]?.body));
}

function directoryPage(offset: number) {
  return Response.json({
    totalCount: 2001,
    data: Array.from({ length: Math.min(1000, 2001 - offset) }, (_, i) => {
      const id = offset + i + 1;
      return { id, fields: { id, name: `Source ${id}`, shortname: `S${id}` } };
    }),
  });
}

it('publishes a complete ordered snapshot, reuses it across searches and expires it', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.mocked(fetch)
    .mockResolvedValueOnce(directoryPage(0))
    .mockResolvedValueOnce(directoryPage(1000))
    .mockResolvedValueOnce(directoryPage(2000));
  await runToolContract(reports, { source: 'Source 2001' });
  expect(posted().filter).toEqual({ field: 'source.id', value: 2001 });
  for (const [i, offset] of [0, 1000, 2000].entries()) {
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[i]?.[1]?.body))).toMatchObject({
      offset,
      limit: 1000,
      preset: 'analysis',
      sort: ['id:asc'],
    });
  }
  await runToolContract(jobs, { source: 'S1' });
  expect(posted().filter).toEqual({ field: 'source.id', value: 1 });
  expect(fetch).toHaveBeenCalledTimes(5);
  vi.setSystemTime(Date.now() + 6 * 60 * 60 * 1000);
  await runToolContract(jobs, { source: 'WFP' });
  expect(fetch).toHaveBeenCalledTimes(7);
  expect(posted().filter).toEqual({ field: 'source.id', value: 1741 });
});

it.each([
  { totalCount: 2001, data: [] },
  { totalCount: 2002, data: [{ id: 1001, fields: { name: 'Changed', shortname: 'C' } }] },
  { totalCount: 2001, data: [{ id: 2000, fields: { name: 'Duplicate', shortname: 'D' } }] },
  { totalCount: 2001, data: [{ id: 2001, fields: { name: 'Missing' } }] },
  {
    totalCount: 2001,
    data: [{ id: 2001, fields: { id: 3, name: 'Misidentified', shortname: 'M' } }],
  },
])('keeps an incomplete last page out of the cache', async (last) => {
  vi.mocked(fetch)
    .mockResolvedValueOnce(directoryPage(0))
    .mockResolvedValueOnce(directoryPage(1000))
    .mockResolvedValueOnce(Response.json(last));
  const result = await runToolContract(jobs, { source: 'S1' });
  expect(posted().filter).toEqual({ field: 'source.shortname', value: 'S1' });
  expect(result.structuredContent).toMatchObject({
    notice: expect.stringContaining('unavailable'),
  });
  expect(JSON.stringify(result.content)).toContain('unavailable');
  expect(JSON.stringify(result.content)).not.toContain('no exact directory match');
  await runToolContract(jobs, { source: 'WFP' });
  expect(posted().filter).toEqual({ field: 'source.id', value: 1741 });
});

it('coalesces a refresh while cancelling only the departing caller', async () => {
  const page = Promise.withResolvers<Response>();
  vi.mocked(fetch).mockReturnValueOnce(page.promise);
  const controller = new AbortController();
  const service = getReliefWebService();
  const first = service.searchJobs(
    { source: 'OCHA' },
    createMockContext({ signal: controller.signal }),
  );
  const second = service.searchReports({ source: 'WFP' }, createMockContext());
  controller.abort();
  await expect(first).rejects.toBe(controller.signal.reason);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(vi.mocked(fetch).mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
  page.resolve(Response.json({ totalCount: data.length, data }));
  await second;
  expect(posted().filter).toEqual({ field: 'source.id', value: 1741 });
});

function stallDirectory() {
  vi.mocked(fetch).mockImplementationOnce(
    (_, options) =>
      new Promise<Response>((_, reject) => {
        const signal = options?.signal;
        signal?.addEventListener('abort', () => reject(signal.reason));
      }),
  );
}

it('aborts the refresh when the last caller leaves and permits a new lookup', async () => {
  stallDirectory();
  const controller = new AbortController();
  const service = getReliefWebService();
  const pending = service.searchJobs(
    { source: 'OCHA' },
    createMockContext({ signal: controller.signal }),
  );
  const reason = new DOMException('Cancelled directory lookup', 'AbortError');
  controller.abort(reason);
  await expect(pending).rejects.toBe(reason);
  expect(vi.mocked(fetch).mock.calls[0]?.[1]?.signal?.reason).toBe(reason);
  expect(vi.mocked(fetch).mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(1);
  await service.searchJobs({ source: 'WFP' }, createMockContext());
  expect(posted().filter).toEqual({ field: 'source.id', value: 1741 });
});

it('shares one lookup deadline across pages and leaves time for a disclosed fallback', async () => {
  vi.useFakeTimers();
  vi.mocked(fetch).mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 6000));
    return directoryPage(0);
  });
  stallDirectory();
  const pending = runToolContract(reports, { source: 'WFP' });
  await vi.advanceTimersByTimeAsync(7999);
  expect(fetch).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(2);
  expect(vi.mocked(fetch).mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
  const result = await pending;
  expect(result.structuredContent).toMatchObject({
    notice: expect.stringContaining('unavailable'),
  });
  expect(posted().filter).toEqual({ field: 'source.shortname', value: 'WFP' });
});

it.each([
  [reports, 'Govt. Sudan', 'Govt. Sudan', 519],
  [jobs, 'World Food Programme', 'WFP', 1741],
  [training, 'unicef', 'UNICEF', 1979],
  [reports, 'ICDDR,B', 'ICDDR,B', 1772],
  [reports, 'ICDDR, B', 'ICDDR,B', 1772],
  [reports, 'Anti — Slavery International', 'Anti-Slavery International', 277],
  [jobs, 'YOTA', 'YOTA', 50931],
  [reports, 'UN Children’s Fund', 'UNICEF', 1979],
  [reports, 'Medecins  Sans Frontieres', 'MSF', 2904],
  [reports, 'Accord', 'Accord', [535, 15344]],
  [reports, 'Hope Foundation', 'Hope Foundation', [3693, 14753]],
  [reports, 'Associated Press', 'Associated Press', 1840],
  [training, 'Advocacy Project', 'Advocacy Project', 488],
  [jobs, 'AP', 'AP', [488, 1840]],
  [reports, 'Accord Worldwide', 'Accord Worldwide', 15344],
] as const)('matches %s %s by ID', async (tool, source, echo, value) => {
  const result = await runToolContract(tool, { source });
  const filter = posted().filter;
  expect(filter.conditions ?? [filter]).toContainEqual({
    field: 'source.id',
    value,
    ...(Array.isArray(value) ? { operator: 'OR' } : {}),
  });
  expect(result.structuredContent).toMatchObject({
    appliedFilters: { source: echo },
    notice: expect.stringContaining(`source="${echo}"`),
  });
  expect(result.content).toContainEqual(
    expect.objectContaining({ text: expect.stringContaining(echo) }),
  );
});

it.each([reports, jobs, training])(
  'keeps the same IDs when reusing a compound source on %s',
  async (tool) => {
    for (const source of ['OCHA,Associated Press', 'International Centre,World Food Programme']) {
      const result = await runToolContract(tool, { source });
      const original = posted().filter;
      expect(JSON.stringify(original)).toContain('source.id');
      const echo = tool.output.parse(result.structuredContent).appliedFilters?.source;
      expect(echo).toBe(source);
      await runToolContract(tool, { source: echo });
      expect(posted().filter).toEqual(original);
    }
  },
);

it('requires every resolved group and retains adjacent filters', async () => {
  await runToolContract(reports, {
    source: 'OCHA,World Food Programme,Accord',
    language: 'English',
  });
  expect(posted().filter).toEqual({
    operator: 'AND',
    conditions: [
      { field: 'language.code', value: 'en' },
      { field: 'source.id', value: 1503 },
      { field: 'source.id', value: 1741 },
      { field: 'source.id', operator: 'OR', value: [535, 15344] },
    ],
  });
});

it.each(['Red Cross', 'OCHA,Red Cross', 'WFP,'])(
  'preserves all words of %s when any group misses',
  async (source) => {
    const result = await runToolContract(reports, { source, limit: 1001, filter: {} });
    expect(posted().filter).toEqual({ field: 'source.shortname', value: source });
    expect(result.structuredContent).toMatchObject({ appliedFilters: { source } });
    for (const part of [
      'reliefweb_list_sources',
      'word search',
      '1000',
      'Ignored empty filter',
      'No reports matched',
    ]) {
      expect(result.structuredContent).toMatchObject({ notice: expect.stringContaining(part) });
      expect(JSON.stringify(result.content)).toContain(part);
    }
  },
);
