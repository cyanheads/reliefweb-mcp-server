/**
 * @fileoverview Check the type predicate sent to ReliefWeb alongside the filter echo.
 * @module tests/tools/disaster-types.test
 */
import { config } from '@cyanheads/mcp-ts-core/config';
import { createInMemoryStorage, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reliefwebSearchDisasters } from '@/mcp-server/tools/definitions/search-disasters.tool.js';
import { initReliefWebService } from '@/services/reliefweb/reliefweb-service.js';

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

it('rejects an unlisted type before fetching', async () => {
  const result = await runToolContract(reliefwebSearchDisasters, { disaster_type: 'unlisted' });
  expect(result.structuredContent).toMatchObject({
    error: { data: { reason: 'unknown_disaster_type' } },
  });
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  'Cyclone',
  'Storm',
  'Wave',
  'Slide',
  'Flood Earthquake',
  'Flood,Drought',
  'Flood and Earthquake',
  'Flood OR Earthquake',
  'Flood of Earthquake',
])('preserves the word search for %s', async (disaster_type) => {
  const result = await runToolContract(reliefwebSearchDisasters, {
    disaster_type,
    include_archived: true,
  });
  expect(posted()).toMatchObject({
    filter: { field: 'type.name', value: disaster_type },
    preset: 'analysis',
  });
  expect(result.structuredContent).toMatchObject({
    appliedFilters: { disasterType: disaster_type },
  });
  expect(JSON.stringify(result.content)).toContain(disaster_type);
});

it('omits blank type filters', async () => {
  const result = await runToolContract(reliefwebSearchDisasters, { disaster_type: ' ' });
  expect(posted()).not.toHaveProperty('filter');
  expect(result.structuredContent).not.toHaveProperty('appliedFilters.disasterType');
  expect(result.structuredContent).not.toHaveProperty('notice', expect.stringContaining('type='));
});

it.each([
  'Flood',
  'Tropical Cyclone',
  'Earthquake',
  'Land Slide',
  'Flash Flood',
  'Epidemic',
  'Severe Local Storm',
  'Drought',
  'Volcano',
  'Cold Wave',
  'Wild Fire',
  'Mud Slide',
  'Technological Disaster',
  'Snow Avalanche',
  'Tsunami',
  'Insect Infestation',
  'Fire',
  'Extratropical Cyclone',
  'Storm Surge',
  'Heat Wave',
  'Other',
])('matches the whole %s tag and names it on an empty page', async (name) => {
  const disaster_type = ` ${name.toUpperCase().replaceAll(' ', '-')} `;
  const result = await runToolContract(reliefwebSearchDisasters, { disaster_type });
  expect(posted().filter).toEqual({ field: 'type.name.exact', value: name });
  expect(result.structuredContent).toMatchObject({
    appliedFilters: { disasterType: name },
    notice: expect.stringContaining(`type="${name}"`),
  });
  const text = result.content.map((block) => (block.type === 'text' ? block.text : '')).join('\n');
  expect(text).toContain(`disasterType="${name}"`);
  expect(text).toContain(`type="${name}"`);
});

it('keeps other tags on a Flood record and combines the filter with country', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(
    Response.json({
      totalCount: 1,
      data: [
        {
          id: 49543,
          fields: {
            name: 'Argentina: Floods - Nov 2026',
            type: [{ name: 'Flash Flood' }, { name: 'Flood' }],
          },
        },
      ],
    }),
  );
  const result = await runToolContract(reliefwebSearchDisasters, {
    disaster_type: 'Flood',
    country: 'ARG',
  });
  expect(posted().filter).toEqual({
    operator: 'AND',
    conditions: [
      { field: 'country.iso3.exact', value: 'arg' },
      { field: 'type.name.exact', value: 'Flood' },
    ],
  });
  expect(result.structuredContent).toMatchObject({
    items: [{ id: 49543, types: ['Flash Flood', 'Flood'] }],
  });
  expect(JSON.stringify(result.content)).toContain('Flash Flood, Flood');
});
