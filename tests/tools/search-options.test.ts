/**
 * @fileoverview Search options across the ReliefWeb HTTP and tool contracts.
 * @module tests/tools/search-options.test
 */
import { config } from '@cyanheads/mcp-ts-core/config';
import { createInMemoryStorage, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reliefwebGetDisaster } from '@/mcp-server/tools/definitions/get-disaster.tool.js';
import { reliefwebGetJob } from '@/mcp-server/tools/definitions/get-job.tool.js';
import { reliefwebGetTraining } from '@/mcp-server/tools/definitions/get-training.tool.js';
import { reliefwebSearchDisasters as disasters } from '@/mcp-server/tools/definitions/search-disasters.tool.js';
import { reliefwebSearchJobs as jobs } from '@/mcp-server/tools/definitions/search-jobs.tool.js';
import { reliefwebSearchReports as reports } from '@/mcp-server/tools/definitions/search-reports.tool.js';
import { reliefwebSearchTraining as training } from '@/mcp-server/tools/definitions/search-training.tool.js';
import { initReliefWebService } from '@/services/reliefweb/reliefweb-service.js';

beforeEach(() => {
  vi.stubEnv('RELIEFWEB_APP_NAME', 'test-app');
  initReliefWebService(config, createInMemoryStorage());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function call(
  tool: Parameters<typeof runToolContract>[0],
  input: Record<string, unknown>,
  response: unknown,
) {
  const http = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(response));
  const result = await runToolContract(tool, input);
  expect(result.isError).not.toBe(true);
  expect(http).toHaveBeenCalledTimes(1);
  const body = JSON.parse(String(http.mock.calls[0]?.[1]?.body ?? '{}'));
  const text = result.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
  return { body, text, output: result.structuredContent };
}

it.each([reports, jobs, training, disasters])(
  '$name classifies malformed facet measurements without exposing parser output',
  async (tool) => {
    const field = 'country.iso3';
    const http = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        totalCount: 0,
        embedded: { facets: { [field]: { data: [{ value: 'syr', count: 'private' }] } } },
      }),
    );
    const result = await runToolContract(tool, { facets: [{ field }] });
    expect(http).toHaveBeenCalledOnce();
    expect(result.structuredContent).toMatchObject({
      error: { data: { reason: 'upstream_error', retryable: false } },
    });
    expect(JSON.stringify(result.content)).toContain('Do not retry automatically');
    expect(JSON.stringify(result)).not.toMatch(/private|Zod|invalid_type/);
  },
);

it('keeps a partial GLIDE search on the primary field', async () => {
  const { body } = await call(disasters, { glide: 'EQ' }, { totalCount: 0 });
  expect(body.filter).toEqual({ field: 'glide', value: 'EQ' });
  expect(body).not.toHaveProperty('facets');
});

it('ANDs a nested raw expression with named filters', async () => {
  const filter = {
    operator: 'OR',
    conditions: [
      { field: 'file', negate: true },
      { field: 'disaster_type.name.exact', value: 'Epidemic' },
    ],
  };
  const { body, output, text } = await call(reports, { country: 'SDN', filter }, { totalCount: 0 });
  expect(body.filter).toEqual({
    operator: 'AND',
    conditions: [{ field: 'country.iso3.exact', value: 'sdn' }, filter],
  });
  expect(output).toMatchObject({ appliedFilters: { rawFilter: true } });
  expect(text).toContain('rawFilter=true');
});

it.each([
  [jobs, 'date.created', 'week', 'experience.name'],
  [training, 'date.start', 'month', 'training_language.name'],
  [disasters, 'date.event', 'year', 'primary_type.name'],
] as const)(
  '$1 counts across all matches on a past-end page',
  async (tool, field, interval, term) => {
    const { body, output, text } = await call(
      tool,
      {
        offset: 10,
        facets: [
          { field, limit: 1, interval },
          { field: term, limit: 101 },
          { field: 'country.iso3' },
        ],
      },
      {
        totalCount: 4,
        embedded: {
          facets: {
            [field]: {
              data: [
                { value: '2026', count: 0 },
                { value: '2025', count: 1 },
              ],
              missing: 3,
              more: false,
            },
            [term]: { data: [], missing: 4, more: false },
            'country.iso3': { data: [{ value: 'sdn', count: 3 }] },
          },
        },
      },
    );
    expect(body.facets).toEqual([
      { field, interval, sort: 'value:desc' },
      { field: term, limit: 100 },
      { field: 'country.iso3', limit: 10 },
    ]);
    if (tool === training)
      expect(body.filter).toMatchObject({
        operator: 'OR',
        conditions: [{ field: 'date.start' }, { field: 'date.start', negate: true }],
      });
    expect(output).toMatchObject({
      notice: expect.stringContaining(`${term}: Requested limit 101`),
      facets: {
        [field]: { buckets: [{ value: '2026', count: 0 }], more: true, missing: 3 },
        [term]: { buckets: [], more: false, missing: 4 },
        'country.iso3': { buckets: [{ value: 'SDN', count: 3 }] },
      },
    });
    for (const word of [
      `${term}: Requested limit 101`,
      'last page',
      'SDN',
      '2026: 0',
      'missing=3',
      'more=true',
      'more=false',
      'missing=unknown',
      'No buckets',
    ])
      expect(text).toContain(word);
    expect(text).not.toContain('2025');
  },
);

it.each([jobs, training, disasters])(
  '$name rejects unsupported facets before fetching',
  async (tool) => {
    const http = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({}));
    const term = { field: 'country.iso3' };
    for (const facets of [
      [term, term],
      [{ ...term, interval: 'month' }],
      [{ field: 'date.original' }],
      [
        {
          field: tool === training ? 'date.start' : tool === jobs ? 'date.created' : 'date.event',
          interval: tool === jobs ? 'day' : 'week',
        },
      ],
    ]) {
      const input: Record<string, unknown> = { facets };
      const result = await runToolContract(tool, input);
      expect(result.structuredContent).toMatchObject({
        error: { data: { reason: 'invalid_arguments' } },
      });
      expect(JSON.stringify(result.content)).toContain('invalid_arguments');
    }
    expect(http).not.toHaveBeenCalled();
  },
);

it.each([jobs, disasters])('$name resolves both bounds for an archive query', async (tool) => {
  const key = tool === jobs ? 'date' : 'event';
  const from = '2026-01-01T01:00:00+00:00';
  const to = '2026-03-31T23:59:59+00:00';
  const { body, output, text } = await call(
    tool,
    {
      include_archived: true,
      country: 'SDN',
      [`${key}_from`]: '2026-01-01T04:00+03:00',
      [`${key}_to`]: '2026-03-31',
      ...(tool === disasters ? { date_from: '2025-01-01' } : {}),
    },
    { totalCount: 0 },
  );
  expect(body).toMatchObject({
    preset: 'analysis',
    sort: ['date.created:desc'],
    filter: {
      operator: 'AND',
      conditions: [
        { field: 'country.iso3.exact', value: 'sdn' },
        ...(tool === disasters
          ? [{ field: 'date.created', value: { from: '2025-01-01T00:00:00+00:00' } }]
          : []),
        { field: tool === jobs ? 'date.created' : 'date.event', value: { from, to } },
      ],
    },
  });
  expect(output).toMatchObject({
    appliedFilters: { [`${key}From`]: from, [`${key}To`]: to },
    notice: expect.stringContaining(`${key}_from=${from}`),
  });
  for (const word of [`${key}From=${from}`, `${key}To=${to}`, `${key}_to=${to}`])
    expect(text).toContain(word);
});

it.each([
  [jobs, 'date_from', 'date_to', 'date.created'],
  [disasters, 'event_from', 'event_to', 'date.event'],
] as const)(
  '$1 allows an open-ended range and an unavailable histogram',
  async (tool, lower, upper, field) => {
    const { body, output, text } = await call(
      tool,
      { [lower]: '2026-01-01', [upper]: '   ', facets: [{ field }] },
      { totalCount: 0 },
    );
    expect(body.preset).toBe('latest');
    expect(body.filter).toEqual({ field, value: { from: '2026-01-01T00:00:00+00:00' } });
    expect(body.facets).toEqual([{ field, interval: 'year', sort: 'value:desc' }]);
    expect(output).toHaveProperty('facets', { [field]: {} });
    expect(text).toContain('Buckets unavailable');
    expect(text).toContain('more=unknown');
  },
);

it.each([jobs, disasters])('$name rejects impossible bounds locally', async (tool) => {
  const http = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({}));
  for (const suffix of ['from', 'to']) {
    const field = (tool === jobs ? 'date_' : 'event_') + suffix;
    const result = await runToolContract(tool, { [field]: '2026-02-29' });
    expect(result.structuredContent).toMatchObject({ error: { data: { reason: 'invalid_date' } } });
    for (const surface of [result.structuredContent, result.content]) {
      const rendered = JSON.stringify(surface);
      expect(rendered).toContain(field);
      expect(rendered).toContain('calendar date');
      expect(rendered).toContain('ISO 8601');
    }
  }
  expect(http).not.toHaveBeenCalled();
});

const glide = 'EQ-2025-000043-THA';
it.each([disasters, reliefwebGetDisaster])('$name keeps only string GLIDEs', async (tool) => {
  const { output, text } = await call(tool, tool === disasters ? {} : { id: 1 }, {
    totalCount: 1,
    data: [
      {
        id: 1,
        fields: {
          name: 'Quake',
          related_glide: tool === disasters ? glide : [null, [glide], {}, glide],
        },
      },
    ],
  });
  expect(output).toHaveProperty(tool === disasters ? 'items.0.relatedGlides' : 'relatedGlides', [
    glide,
  ]);
  expect(text).toContain(glide);
});

it.each([jobs, training, reliefwebGetJob, reliefwebGetTraining])(
  '$name preserves sparse listings and singleton labels',
  async (tool) => {
    const search = tool === jobs || tool === training;
    const { output, text } = await call(tool, search ? {} : { id: 1 }, {
      totalCount: 1,
      data: [
        {
          id: 1,
          fields: {
            title: 'Listing',
            city: search ? { name: 'Milan' } : [null, { name: 123 }, 'Milan', ['wrong']],
            status: ['expired'],
            source: [null, { shortname: {}, name: 'Publisher' }],
            country: { name: 'Italy', iso3: 'ita' },
            theme: [null, { name: 123 }, 'Health'],
          },
        },
      ],
    });
    const fields = {
      cities: ['Milan'],
      status: 'expired',
      countries: ['Italy'],
      countryIso3s: ['ITA'],
      sources: ['Publisher'],
      themes: ['Health'],
    };
    expect(output).toMatchObject(search ? { items: [fields] } : fields);
    for (const value of ['Milan', 'expired', 'Italy', 'ITA', 'Publisher', 'Health'])
      expect(text).toContain(value);
    expect(text).not.toContain('wrong');
  },
);
const earthquake = {
  id: 52324,
  fields: {
    name: 'Quake',
    related_glide: ['Removed', '(23/08/12', '-', glide, 'FL-2012-000126----'],
  },
};
it('matches a complete related GLIDE with a single exact predicate', async () => {
  const { body, output, text } = await call(
    disasters,
    { country: 'THA', glide: glide.toLowerCase() },
    {
      totalCount: 2,
      data: [earthquake, { id: 1, fields: { name: 'Test', related_glide: ['Removed'] } }],
    },
  );
  expect(body.fields.include).toContain('related_glide');
  expect(body.filter).toEqual({
    operator: 'AND',
    conditions: [
      { field: 'country.iso3.exact', value: 'tha' },
      {
        operator: 'OR',
        conditions: [
          { field: 'glide', value: glide.toLowerCase() },
          { field: 'related_glide.exact', value: glide },
        ],
      },
    ],
  });
  expect(output).toMatchObject({ items: [{ relatedGlides: [glide] }, { id: 1 }] });
  expect(output).not.toHaveProperty('items.1.relatedGlides');
  expect(text).toContain(glide);
  expect(text).not.toContain('Removed');
});
it('returns complete related GLIDEs in selected sections', async () => {
  const { output, text } = await call(
    reliefwebGetDisaster,
    { id: 52324, sections: ['relatedGlides'] },
    { data: [earthquake] },
  );
  expect(output).toMatchObject({ relatedGlides: [glide] });
  expect(text).toContain(glide);
});

const listing = {
  id: 1,
  fields: {
    title: 'Listing',
    status: 'expired',
    city: [{ name: 'Toronto' }, { name: ' ' }, {}, { name: 'Ottawa' }],
  },
};
it.each([jobs, training])('$name returns supplied cities and status only', async (tool) => {
  const { body, output, text } = await call(
    tool,
    { include_archived: tool === training },
    {
      totalCount: 2,
      data: [listing, { id: 2, fields: { title: 'Other', city: [{}, { name: ' ' }] } }],
    },
  );
  expect(body.fields.include).toEqual(expect.arrayContaining(['status', 'city.name']));
  expect(output).toHaveProperty('items', [
    { id: 1, title: 'Listing', status: 'expired', cities: ['Toronto', 'Ottawa'] },
    { id: 2, title: 'Other' },
  ]);
  for (const word of ['Toronto', 'Ottawa', 'expired']) expect(text).toContain(word);
});
it.each([reliefwebGetJob, reliefwebGetTraining])(
  '$name retains cities and status through selection',
  async (tool) => {
    const { output, text } = await call(
      tool,
      { id: 1, sections: ['cities', 'status'] },
      { totalCount: 1, data: [listing] },
    );
    expect(output).toMatchObject({ status: 'expired', cities: ['Toronto', 'Ottawa'] });
    for (const word of ['Toronto', 'Ottawa', 'expired']) expect(text).toContain(word);
  },
);
