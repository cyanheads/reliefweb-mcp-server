/**
 * @fileoverview Report facets from HTTP request through both tool surfaces.
 * @module tests/tools/report-facets.test
 */
import { config } from '@cyanheads/mcp-ts-core/config';
import { createInMemoryStorage, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reliefwebSearchReports as reports } from '@/mcp-server/tools/definitions/search-reports.tool.js';
import { initReliefWebService } from '@/services/reliefweb/reliefweb-service.js';

beforeEach(() => {
  vi.stubEnv('RELIEFWEB_APP_NAME', 'test-app');
  initReliefWebService(config, createInMemoryStorage());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function search(input: Record<string, unknown>, response: unknown) {
  const http = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(response));
  const result = await runToolContract(reports, input);
  expect(result.isError).not.toBe(true);
  expect(http).toHaveBeenCalledTimes(1);
  const body = JSON.parse(String(http.mock.calls[0]?.[1]?.body));
  const text = result.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
  return { body, text, output: result.structuredContent };
}

it('keeps the ordinary page and its guidance free of facet metadata', async () => {
  const { body, output, text } = await search({ filter: {} }, { totalCount: 0 });
  expect(body).not.toHaveProperty('facets');
  expect(output).not.toHaveProperty('facets');
  expect(text).toContain('Ignored empty filter');
  expect(text).toContain('No reports matched');
});

it('requests term limits and a yearly histogram alongside the same report page', async () => {
  const { body, output, text } = await search(
    {
      disaster_id: 52324,
      limit: 1,
      facets: [{ field: 'source.shortname' }, { field: 'date.original' }],
    },
    {
      totalCount: 722,
      data: [{ id: 4240873, fields: { title: 'Report' } }],
      embedded: {
        facets: {
          'source.shortname': { data: [{ value: 'IFRC', count: 47 }], missing: 0, more: true },
          'date.original': {
            data: [{ value: '2025-01-01T00:00:00+00:00', epoch_ms: 1735689600000, count: 673 }],
            missing: 0,
            more: false,
          },
        },
      },
    },
  );
  expect(body).toMatchObject({ limit: 1, filter: { field: 'disaster.id', value: 52324 } });
  expect(body.facets).toEqual([
    { field: 'source.shortname', limit: 10 },
    { field: 'date.original', interval: 'year', sort: 'value:desc' },
  ]);
  expect(output).toMatchObject({
    totalCount: 722,
    items: [{ title: 'Report' }],
    facets: {
      'source.shortname': { buckets: [{ value: 'IFRC', count: 47 }], missing: 0, more: true },
      'date.original': {
        buckets: [{ value: '2025-01-01T00:00:00+00:00', count: 673 }],
        missing: 0,
        more: false,
      },
    },
  });
  for (const value of [
    'Report',
    'IFRC',
    '47',
    '2025-01-01T00:00:00+00:00',
    '673',
    'missing=0',
    'more=true',
    'more=false',
  ])
    expect(text).toContain(value);
});

it('retains every notice past the end and slices monthly dates in upstream order', async () => {
  const { body, output, text } = await search(
    {
      limit: 1001,
      offset: 9999,
      filter: {},
      facets: [
        { field: 'date.original', interval: 'month', limit: 1 },
        { field: 'country.iso3', limit: 101 },
        { field: 'primary_country.iso3', limit: 102 },
      ],
    },
    {
      totalCount: 722,
      embedded: {
        facets: {
          'date.original': {
            data: [
              { value: '2025-04', count: 322 },
              { value: '2025-03', count: 155 },
            ],
            more: false,
          },
          'country.iso3': { data: [{ value: 'mmr', count: 713 }] },
          'primary_country.iso3': { data: [{ value: 'tha', count: 97 }] },
        },
      },
    },
  );
  expect(body.facets).toEqual([
    { field: 'date.original', interval: 'month', sort: 'value:desc' },
    { field: 'country.iso3', limit: 100 },
    { field: 'primary_country.iso3', limit: 100 },
  ]);
  expect(output).toMatchObject({
    facets: {
      'date.original': { buckets: [{ value: '2025-04', count: 322 }], more: true },
      'country.iso3': { buckets: [{ value: 'MMR', count: 713 }] },
      'primary_country.iso3': { buckets: [{ value: 'THA', count: 97 }] },
    },
  });
  for (const message of [
    'Requested limit 1001; applied limit 1000.',
    'country.iso3: Requested limit 101; applied limit 100.',
    'primary_country.iso3: Requested limit 102; applied limit 100.',
    'Ignored empty filter',
    'last page starts at offset 0',
  ]) {
    expect(output).toMatchObject({ notice: expect.stringContaining(message) });
    expect(text).toContain(message);
  }
  for (const value of ['MMR', 'THA', 'more=true', '2025-04']) expect(text).toContain(value);
  expect(text).not.toContain('2025-03');
});

it('distinguishes empty buckets and measured zero from unavailable data', async () => {
  const { output, text } = await search(
    {
      facets: ['format.name', 'theme.name', 'disaster_type.name', 'source.type.name'].map(
        (field) => ({ field }),
      ),
    },
    {
      totalCount: 0,
      embedded: {
        facets: {
          'format.name': { data: [], missing: 0, more: false },
          'theme.name': { data: null, missing: null, more: null },
          'source.type.name': { missing: 2 },
        },
      },
    },
  );
  expect(output).toHaveProperty('facets', {
    'format.name': { buckets: [], missing: 0, more: false },
    'theme.name': {},
    'disaster_type.name': {},
    'source.type.name': { missing: 2 },
  });
  for (const value of [
    'No reports matched',
    'No buckets',
    'Buckets unavailable',
    'missing=0',
    'more=false',
    'missing=unknown',
    'more=unknown',
    'missing=2',
  ])
    expect(text).toContain(value);
});

it('rejects invalid facet requests before fetching', async () => {
  const http = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({}));
  const field = 'country.iso3';
  for (const facets of [
    [{ field }, { field }],
    [{ field: 'unknown' }],
    [{ field, interval: 'month' }],
    [{ field: 'date.original', interval: 'week' }],
    ...[0, -1, 1.5].map((limit) => [{ field, limit }]),
  ]) {
    const input: Record<string, unknown> = { facets };
    const failure = await runToolContract(reports, input);
    expect(failure.isError).toBe(true);
    expect(failure.structuredContent).toMatchObject({
      error: { code: -32602, data: { reason: 'invalid_arguments' } },
    });
    expect(JSON.stringify(failure.content)).toContain('invalid_arguments');
  }
  expect(http).not.toHaveBeenCalled();
});

it('honors strict limits for both bucket types', async () => {
  vi.stubEnv('RELIEFWEB_CLAMP_LIMITS', 'false');
  vi.resetModules();
  const {
    reliefwebSearchReports: { input },
  } = await import('@/mcp-server/tools/definitions/search-reports.tool.js');
  for (const field of ['theme.name', 'date.original']) {
    expect(input.safeParse({ facets: [{ field, limit: 100 }] }).success).toBe(true);
    for (const limit of [101, 0, -1, 1.5])
      expect(input.safeParse({ facets: [{ field, limit }] }).success).toBe(false);
  }
});
