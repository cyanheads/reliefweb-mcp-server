/**
 * @fileoverview Report file ordering, sparse metadata and compatibility URLs.
 * @module tests/services/report-files
 */

import { config } from '@cyanheads/mcp-ts-core/config';
import {
  createInMemoryStorage,
  createMockContext,
  runToolContract,
} from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reportResource } from '@/mcp-server/resources/definitions/report.resource.js';
import { reliefwebGetReport } from '@/mcp-server/tools/definitions/get-report.tool.js';
import { reliefwebSearchReports } from '@/mcp-server/tools/definitions/search-reports.tool.js';
import {
  getReliefWebService,
  initReliefWebService,
} from '@/services/reliefweb/reliefweb-service.js';

const url = 'https://reliefweb.int/attachments/report.pdf';
const origin = 'https://example.org/news';
const report = {
  id: 23,
  fields: {
    title: 'Brief',
    origin,
    file: [
      {},
      {
        url,
        filename: 'brief.pdf',
        pagecount: 2,
        filesize: '1043',
        mimetype: 'application/pdf',
        description: 'English',
      },
      { url },
    ],
  },
};

beforeEach(() => {
  vi.stubEnv('RELIEFWEB_APP_NAME', 'test-app');
  initReliefWebService(config, createInMemoryStorage());
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json({ data: [report], totalCount: 1 }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it('retains ordered file URLs including duplicates without fetching the files', async () => {
  const service = getReliefWebService();
  expect((await service.getReport(23, createMockContext()))?.fileUrls).toEqual([url, url]);
  expect((await service.searchReports({}, createMockContext())).items[0]?.fileUrls).toEqual([
    url,
    url,
  ]);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('returns metadata for each file and the original publication on the resource', async () => {
  const ctx = createMockContext({
    errors: reportResource.errors,
    uri: new URL('reliefweb://reports/23'),
  });
  expect(await reportResource.handler({ id: '23' }, ctx)).toMatchObject({
    originUrl: origin,
    files: [
      {},
      {
        url,
        filename: 'brief.pdf',
        description: 'English',
        pageCount: 2,
        mimeType: 'application/pdf',
        sizeBytes: 1043,
      },
      { url },
    ],
    fileUrls: [url, url],
  });
  expect(fetch).toHaveBeenCalledOnce();
});

it('keeps search attachment metadata to URLs and renders the publisher link', async () => {
  const result = await runToolContract(reliefwebSearchReports, { limit: 1 });
  expect(result.structuredContent).toMatchObject({
    items: [{ originUrl: origin, fileUrls: [url, url] }],
  });
  expect(result.structuredContent).not.toHaveProperty('items.0.files');
  expect(JSON.stringify(result.content)).toContain(`(<${origin}>)`);
});

it('keeps a non-web publisher reference literal on both tools', async () => {
  const reference = 'javascript:example';
  vi.mocked(fetch).mockImplementation(async () =>
    Response.json({
      data: [{ id: 23, fields: { title: 'Brief', origin: reference } }],
      totalCount: 1,
    }),
  );
  const detail = await runToolContract(reliefwebGetReport, { id: 23 });
  const search = await runToolContract(reliefwebSearchReports, {});
  expect(detail.structuredContent).toMatchObject({ originUrl: reference });
  expect(search.structuredContent).toMatchObject({ items: [{ originUrl: reference }] });
  for (const result of [detail, search]) {
    expect(JSON.stringify(result.content)).toContain(reference);
    expect(JSON.stringify(result.content)).not.toContain('](');
  }
});

it('returns sparse slots on detail only and requests the publisher origin in search', async () => {
  const service = getReliefWebService();
  expect(await service.getReport(23, createMockContext())).toMatchObject({
    originUrl: origin,
    files: [
      {},
      {
        url,
        filename: 'brief.pdf',
        pageCount: 2,
        sizeBytes: 1043,
        mimeType: 'application/pdf',
        description: 'English',
      },
      { url },
    ],
  });
  const row = (await service.searchReports({}, createMockContext())).items[0];
  expect(row).toMatchObject({ originUrl: origin });
  expect(row).not.toHaveProperty('files');
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[1]?.[1]?.body)).fields.include).toContain(
    'origin',
  );
});

it('preserves non-web origins and omits unknown file data without renumbering', async () => {
  const service = getReliefWebService();
  vi.mocked(fetch).mockResolvedValueOnce(
    Response.json({
      data: [
        {
          id: 23,
          fields: {
            title: 'Brief',
            origin: 'ISBN 123',
            file: [
              null,
              { filesize: '1234kb', pagecount: 0 },
              { filesize: '1e3' },
              { filesize: 0 },
              { filesize: '0005', url },
            ],
          },
        },
      ],
    }),
  );
  expect(await service.getReport(23, createMockContext())).toEqual({
    id: 23,
    title: 'Brief',
    originUrl: 'ISBN 123',
    fileUrls: [url],
    files: [{}, {}, {}, { sizeBytes: 0 }, { sizeBytes: 5, url }],
  });
});
