/**
 * @fileoverview Exercise aliases through MCP argument parsing and the ReliefWeb request.
 * @module tests/tools/input-aliases.test
 */
import { z } from '@cyanheads/mcp-ts-core';
import { config } from '@cyanheads/mcp-ts-core/config';
import { createInMemoryStorage, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { initReliefWebService } from '@/services/reliefweb/reliefweb-service.js';
import { contractError } from '../helpers/contract-error.js';

beforeEach(() => {
  vi.stubEnv('RELIEFWEB_APP_NAME', 'test-app');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-18T12:00:00Z'));
  initReliefWebService(config, createInMemoryStorage());
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, options) =>
    Response.json(
      options?.method === 'POST' && JSON.parse(String(options.body)).profile !== 'full'
        ? { totalCount: 0, data: [] }
        : { data: [{ id: 1234, fields: { name: 'Flood', title: 'Field report' } }] },
    ),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const cases = [
  { tool: reliefwebSearchDisasters, alias: 'type', target: 'disaster_type', value: 'Earthquake' },
  ...[
    reliefwebSearchDisasters,
    reliefwebSearchJobs,
    reliefwebSearchReports,
    reliefwebSearchTraining,
    reliefwebListCountries,
    reliefwebListSources,
  ].map((tool) => ({ tool, alias: 'query', target: 'text', value: 'earthquake' })),
  { tool: reliefwebGetDisaster, alias: 'disaster_id', target: 'id', value: '1234' },
  { tool: reliefwebGetReport, alias: 'report_id', target: 'id', value: '1234' },
  { tool: reliefwebGetJob, alias: 'job_id', target: 'id', value: '1234' },
  { tool: reliefwebGetTraining, alias: 'training_id', target: 'id', value: '1234' },
];

it.each(['Earthquake', 'Cyclone'])(
  'keeps the disaster_type request for %s',
  async (disaster_type) => {
    const result = await runToolContract(reliefwebSearchDisasters, {
      text: 'water',
      disaster_type,
    });
    expect(result.structuredContent).toMatchObject({
      appliedFilters: { disasterType: disaster_type, text: 'water' },
    });
    expect(JSON.parse(String(vi.mocked(fetch).mock.lastCall?.[1]?.body))).toMatchObject({
      query: { value: 'water' },
      filter: { value: disaster_type },
    });
  },
);

describe.each(cases)('$tool.name', ({ tool, alias, target, value }) => {
  const extra = target === 'text' ? { limit: 1 } : {};

  it('advertises and accepts the canonical key', async () => {
    const { properties } = z.toJSONSchema(tool.input, { io: 'input' });
    expect(properties).toHaveProperty(target);
    expect(properties).not.toHaveProperty(alias);
    const result = await runToolContract(tool, { ...extra, [target]: value });
    expect(result.isError).not.toBe(true);
    const [url, options] = vi.mocked(fetch).mock.calls[0]!;
    if (target === 'text') {
      expect(JSON.parse(String(options?.body))).toMatchObject({
        query: { value: 'earthquake' },
        limit: 1,
      });
    } else if (target === 'disaster_type') {
      expect(JSON.parse(String(options?.body)).filter).toEqual({ field: 'type.name.exact', value });
    } else {
      if (options?.method === 'POST') {
        expect(JSON.parse(String(options.body))).toMatchObject({
          filter: { field: 'id', value: 1234 },
        });
      } else {
        expect(new URL(String(url)).pathname).toMatch(/\/1234$/);
      }
      expect(result.structuredContent).toMatchObject({ id: 1234 });
    }
  });

  it('routes the alias to the same request and both response surfaces', async () => {
    const canonical = await runToolContract(tool, { ...extra, [target]: value });
    const result = await runToolContract(tool, { ...extra, [alias]: value });
    expect(result.isError).not.toBe(true);
    const calls = vi.mocked(fetch).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1]?.[0]).toBe(calls[0]?.[0]);
    expect(calls[1]?.[1]?.body).toBe(calls[0]?.[1]?.body);
    expect(result.structuredContent).toEqual(canonical.structuredContent);
    expect(result.content).toEqual(canonical.content);
  });

  it('still validates the value and rejects unrelated keys', async () => {
    expect((await contractError(tool, { [alias]: {} })).code).toBe(-32602);
    expect((await contractError(tool, { [alias]: value, unknown_key: true })).code).toBe(-32602);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects competing keys before sending a request', async () => {
    const error = await contractError(tool, { [alias]: value, [target]: value });
    expect(error.code).toBe(-32602);
    expect(error.data?.recovery?.hint).toContain(`${alias} is an alias of ${target}`);
    expect(fetch).not.toHaveBeenCalled();
  });
});

it('applies disaster type vocabulary validation to the alias before fetching', async () => {
  const error = await contractError(reliefwebSearchDisasters, { type: 'Hurricane' });
  expect(error.data?.reason).toBe('unknown_disaster_type');
  expect(fetch).not.toHaveBeenCalled();
});

it.each(['Earthquake', 'Cyclone'])('combines type=%s and query', async (type) => {
  const canonical = await runToolContract(reliefwebSearchDisasters, {
    text: 'water',
    disaster_type: type,
  });
  const args: Record<string, unknown> = { query: 'water', type };
  const alias = await runToolContract(reliefwebSearchDisasters, args);
  expect(alias.structuredContent).toEqual(canonical.structuredContent);
  expect(alias.content).toEqual(canonical.content);
  expect(vi.mocked(fetch).mock.calls[1]?.[1]?.body).toBe(vi.mocked(fetch).mock.calls[0]?.[1]?.body);
});
