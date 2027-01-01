/**
 * @fileoverview Check canonical inputs against the actual ReliefWeb POST and both result surfaces.
 * @module tests/tools/search-filters.test
 */
import { z } from '@cyanheads/mcp-ts-core';
import { config } from '@cyanheads/mcp-ts-core/config';
import { createInMemoryStorage, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reliefwebListCountries as countries } from '@/mcp-server/tools/definitions/list-countries.tool.js';
import { reliefwebListSources as sources } from '@/mcp-server/tools/definitions/list-sources.tool.js';
import { reliefwebSearchDisasters as disasters } from '@/mcp-server/tools/definitions/search-disasters.tool.js';
import { reliefwebSearchJobs as jobs } from '@/mcp-server/tools/definitions/search-jobs.tool.js';
import { reliefwebSearchReports as reports } from '@/mcp-server/tools/definitions/search-reports.tool.js';
import { reliefwebSearchTraining as training } from '@/mcp-server/tools/definitions/search-training.tool.js';
import { normalizePhrases } from '@/mcp-server/tools/search-input.js';
import { initReliefWebService } from '@/services/reliefweb/reliefweb-service.js';
import { contractError } from '../helpers/contract-error.js';

beforeEach(() => {
  vi.stubEnv('RELIEFWEB_APP_NAME', 'test-app');
  initReliefWebService(config, createInMemoryStorage());
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json({ totalCount: 0, data: [] }),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
function posted() {
  return JSON.parse(String(vi.mocked(fetch).mock.lastCall?.[1]?.body));
}

it.each([
  ['“alpha” „beta“ ‟gamma” «delta»', '"alpha" "beta" "gamma" "delta"'],
  ['„low” »reverse«', '"low" "reverse"'],
  ['“mixed» «unclosed', '“mixed» «unclosed'],
  ['Côte d’Ivoire “lost “paired” “open', 'Côte d’Ivoire “lost "paired" “open'],
  ['“one» and «two”', '“one» and «two”'],
  ['“alpha” OR "beta" and ‘single’', '"alpha" OR "beta" and ‘single’'],
  ['„a“ “b” «c» »d« ‟e”', '"a" "b" "c" "d" "e"'],
  ['no «match', 'no «match'],
  ['”leading and “trailing', '”leading and “trailing'],
])('converts only complete phrase pairs in %s', (input, expected) => {
  expect(normalizePhrases(input)).toBe(expected);
});

it.each([
  [false, 'minimal', 'inactive', 283, 'AusAID', 'Australian Agency for International Development'],
  [true, 'analysis', 'archive', 431, 'DART', 'Canadian Forces Disaster Assistance Response Team'],
] as const)(
  'lists sources under include_archived=%s',
  async (include_archived, preset, status, id, text, name) => {
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        totalCount: 11,
        data: [
          {
            id: String(id),
            fields: {
              name,
              shortname: text,
              status,
            },
          },
        ],
      }),
    );
    const result = await runToolContract(sources, {
      text,
      type: 'government',
      include_archived,
      limit: 2,
      offset: 10,
    });
    expect(posted()).toMatchObject({
      preset,
      fields: { include: expect.arrayContaining(['status']) },
      query: { fields: ['name', 'shortname'], value: text },
      filter: { field: 'type.name', value: 'Government' },
      sort: ['name:asc'],
      limit: 2,
      offset: 10,
    });
    expect(result.structuredContent).toMatchObject({
      items: [{ id, status }],
      appliedFilters: { preset, text, type: 'Government', limit: 2, offset: 10 },
    });
    for (const value of [status, preset, text, 'Government', 'limit=2', 'offset=10'])
      expect(JSON.stringify(result.content)).toContain(value);
  },
);

it('only recommends archives for a genuine miss on the default preset', async () => {
  for (const include_archived of [false, true]) {
    const result = await runToolContract(sources, { type: 'Media', limit: 1001, include_archived });
    expect(result.structuredContent).toMatchObject({ appliedFilters: { limit: 1000 } });
    expect(JSON.stringify(result.content).includes('include_archived=true')).toBe(
      !include_archived,
    );
    expect(JSON.stringify(result.content)).not.toContain('Try to try');
  }
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ totalCount: 1, data: [] }));
  const past = await runToolContract(sources, { offset: 5 });
  expect(past.structuredContent).toMatchObject({ notice: expect.stringContaining('offset 0') });
  expect(JSON.stringify(past.content)).not.toContain('include_archived=true');
});

it('finds YOTA with archived sources enabled', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(
    Response.json({
      totalCount: 1,
      data: [
        {
          id: '50931',
          fields: {
            status: 'archive',
            shortname: 'YOTA',
            name: 'Youth Opportunity & Transformation in Africa',
          },
        },
      ],
    }),
  );
  const result = await runToolContract(sources, { text: 'YOTA', include_archived: true });
  expect(result.structuredContent).toMatchObject({
    items: [{ id: 50931, status: 'archive' }],
    appliedFilters: { preset: 'analysis', text: 'YOTA' },
  });
  expect(JSON.stringify(result.content)).toContain('archive');
});

it.each([
  [reports, 'theme'],
  [reports, 'format'],
  [jobs, 'theme'],
  [jobs, 'job_type'],
  [jobs, 'career_category'],
  [training, 'career_category'],
  [disasters, 'status'],
] as const)('rejects separator-only filters on %s %s', async (tool, key) => {
  for (const value of [',', ' , , ']) {
    const error = await contractError(tool, { [key]: value });
    expect(error.data?.reason).toBe(`unknown_${key}`);
    expect(error.message).toContain('Valid values');
    expect(fetch).not.toHaveBeenCalled();
  }
  expect((await runToolContract(tool, { [key]: '  ' })).isError).not.toBe(true);
});

it.each([
  [reports, 'language', 'pt', 'English'],
  [training, 'language', 'pt', 'English'],
  [training, 'training_language', 'de', 'Other'],
  [jobs, 'experience', 'years', '10+ years'],
  [jobs, 'experience', '0.2', '0-2 years'],
  [disasters, 'disaster_type', 'Floods', 'Flood'],
  [disasters, 'disaster_type', 'Hurricane', 'Tropical Cyclone'],
] as const)('rejects unsupported %s %s %s', async (tool, key, value, option) => {
  const result = await runToolContract(tool, { [key]: value });
  expect(result.structuredContent).toMatchObject({
    error: {
      code: -32602,
      data: { reason: `unknown_${key}`, recovery: { hint: expect.stringContaining(option) } },
    },
  });
  expect(JSON.stringify(result.content)).toContain(option);
  expect(fetch).not.toHaveBeenCalled();
});

it('keeps listing and delivery languages independent', async () => {
  const result = await runToolContract(training, {
    language: 'French',
    training_language: 'OTHER',
  });
  expect(posted().filter.conditions).toEqual(
    expect.arrayContaining([
      { field: 'language.code', value: 'fr' },
      { field: 'training_language.code', value: 'ot' },
    ]),
  );
  expect(result.structuredContent).toMatchObject({
    appliedFilters: { language: 'fr', trainingLanguage: 'ot' },
  });
  expect(JSON.stringify(result.content)).toContain('trainingLanguage=ot');
});

it('combines years, ranges and N/A without widening an individual level', async () => {
  const result = await runToolContract(jobs, { experience: 'N / A, 7 years, 10+' });
  expect(posted().filter).toEqual({
    field: 'experience.name.exact',
    operator: 'OR',
    value: ['N/A', '5-9 years', '10+ years'],
  });
  expect(result.structuredContent).toMatchObject({
    appliedFilters: { experience: 'N/A,5-9 years,10+ years' },
  });
  expect(JSON.stringify(result.content)).toContain('N/A,5-9 years,10+ years');
});

it('uses exact OR for experience ranges', async () => {
  const result = await runToolContract(jobs, { experience: '3–4 years, 10+' });
  expect(posted().filter).toEqual({
    field: 'experience.name.exact',
    value: ['3-4 years', '10+ years'],
    operator: 'OR',
  });
  expect(result.structuredContent).toMatchObject({
    appliedFilters: { experience: '3-4 years,10+ years' },
  });
  expect(JSON.stringify(result.content)).toContain('3-4 years,10+ years');
});

it.each([
  [training, 'format', 'on site', 'on-site', 'hybrid'],
  [sources, 'type', 'non governmental organization', 'Non-governmental Organization', 'Academia'],
  [
    sources,
    'type',
    'Red Cross Red Crescent Movement',
    'Red Cross/Red Crescent Movement',
    'Academia',
  ],
] as const)(
  'preserves optional enum for %s %s %s',
  async (tool, key, value, canonical, unknown) => {
    const schema = z.toJSONSchema(tool.input, { io: 'input' });
    expect(schema.required ?? []).not.toContain(key);
    expect(schema.properties?.[key]).toMatchObject({ enum: expect.arrayContaining([canonical]) });
    for (const blank of ['', '  '])
      expect(tool.input.parse({ [key]: blank })).not.toHaveProperty(key, expect.anything());
    expect((await contractError(tool, { [key]: unknown })).message).toContain(canonical);
    expect(fetch).not.toHaveBeenCalled();
    const result = await runToolContract(tool, { [key]: value });
    expect(JSON.stringify(posted().filter)).toContain(canonical);
    expect(result.structuredContent).toMatchObject({ appliedFilters: { [key]: canonical } });
    expect(JSON.stringify(result.content)).toContain(canonical);
  },
);

it.each([jobs, training, reports, disasters, sources, countries])(
  'normalizes phrases before requesting and echoing on $name',
  async (tool) => {
    const query = 'before “cholera outbreak” OR «health care» -word after';
    const text = 'before "cholera outbreak" OR "health care" -word after';
    const args: Record<string, unknown> = { query };
    const result = await runToolContract(tool, args);
    expect(posted().query).toMatchObject({ value: text, operator: 'AND' });
    if (tool !== countries)
      expect(result.structuredContent).toMatchObject({ appliedFilters: { text } });
    expect(result.structuredContent).toMatchObject({ notice: expect.stringContaining(text) });
    expect(result.content).toContainEqual(
      expect.objectContaining({ text: expect.stringContaining(text) }),
    );
  },
);
