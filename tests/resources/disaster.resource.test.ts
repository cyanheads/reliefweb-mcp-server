/**
 * @fileoverview Tests for the reliefweb://disasters/{id} resource.
 * @module tests/resources/disaster.resource.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createInMemoryStorage, createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// validationError() uses JsonRpcErrorCode.ValidationError (-32007), not InvalidParams (-32602)
const VALIDATION_CODE = JsonRpcErrorCode.ValidationError;

import { disasterResource } from '@/mcp-server/resources/definitions/disaster.resource.js';

const mockGetDisaster = vi.fn();

vi.mock('@/services/reliefweb/reliefweb-service.js', () => ({
  getReliefWebService: () => ({ getDisaster: mockGetDisaster }),
}));

describe('archived disaster resource through the real service', () => {
  afterEach(() => {
    mockGetDisaster.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  it('retrieves an archived alert via analysis while a nonexistent ID remains NotFound', async () => {
    vi.stubEnv('RELIEFWEB_APP_NAME', 'test-app');
    const { ReliefWebService } = await vi.importActual<
      typeof import('@/services/reliefweb/reliefweb-service.js')
    >('@/services/reliefweb/reliefweb-service.js');
    const service = new ReliefWebService({} as never, createInMemoryStorage());
    mockGetDisaster.mockImplementation(service.getDisaster.bind(service));
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (request) => {
      const url = new URL(String(request));
      return url.pathname.endsWith('/disasters/52675') &&
        url.searchParams.get('preset') === 'analysis'
        ? Response.json({
            data: [
              {
                id: 52675,
                fields: {
                  name: 'Archived alert',
                  status: 'alert-archive',
                  description: 'Archived description',
                },
              },
            ],
          })
        : new Response('{}', { status: 404 });
    });
    const ctx = createMockContext({
      errors: disasterResource.errors,
      uri: new URL('reliefweb://disasters/52675'),
    });
    expect(await disasterResource.handler({ id: '52675' }, ctx)).toEqual({
      id: 52675,
      name: 'Archived alert',
      status: 'alert-archive',
      description: 'Archived description',
    });
    await expect(disasterResource.handler({ id: '9999999' }, ctx)).rejects.toMatchObject({
      code: JsonRpcErrorCode.NotFound,
    });
  });

  it('returns uppercase ISO3 codes and curated report IDs on the record', async () => {
    vi.stubEnv('RELIEFWEB_APP_NAME', 'test-app');
    const { ReliefWebService } = await vi.importActual<
      typeof import('@/services/reliefweb/reliefweb-service.js')
    >('@/services/reliefweb/reliefweb-service.js');
    const service = new ReliefWebService({} as never, createInMemoryStorage());
    mockGetDisaster.mockImplementation(service.getDisaster.bind(service));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        data: [
          {
            id: 52467,
            fields: {
              name: 'Afghanistan: Earthquake - Nov 2025',
              related_glide: ['EQ-2025-000202-AFG', 'Removed'],
              primary_country: { name: 'Afghanistan', iso3: 'afg' },
              country: [{ name: 'Afghanistan', iso3: 'afg' }],
              profile: {
                key_content: {
                  active: [{ title: 'Flash Update', url: 'https://reliefweb.int/node/4236883' }],
                },
              },
            },
          },
        ],
      }),
    );

    const ctx = createMockContext({
      errors: disasterResource.errors,
      uri: new URL('reliefweb://disasters/52467'),
    });

    expect(await disasterResource.handler({ id: '52467' }, ctx)).toMatchObject({
      primaryCountryIso3: 'AFG',
      relatedGlides: ['EQ-2025-000202-AFG'],
      countryIso3s: ['AFG'],
      keyContent: [
        { title: 'Flash Update', url: 'https://reliefweb.int/node/4236883', reportId: 4236883 },
      ],
    });
  });
});

describe('description and profile overview through the real service', () => {
  const linkTail = '\n### Useful Links\n\n- [Situation map](https://example.org/map)';
  /** Upstream fields by ID: identical overview, prefix overview, no overview. */
  const fixtures = new Map<number, Record<string, unknown>>([
    [401, { name: 'Identical', description: 'Same text.', profile: { overview: 'Same text.' } }],
    [402, { name: 'Prefix', description: `Text.${linkTail}`, profile: { overview: 'Text.' } }],
    [403, { name: 'Absent', description: 'Text.' }],
  ]);

  beforeEach(async () => {
    vi.stubEnv('RELIEFWEB_APP_NAME', 'test-app');
    const { ReliefWebService } = await vi.importActual<
      typeof import('@/services/reliefweb/reliefweb-service.js')
    >('@/services/reliefweb/reliefweb-service.js');
    const service = new ReliefWebService({} as never, createInMemoryStorage());
    mockGetDisaster.mockImplementation(service.getDisaster.bind(service));
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (request) => {
      const id = Number(new URL(String(request)).pathname.split('/').at(-1));
      const fields = fixtures.get(id);
      return fields
        ? Response.json({ data: [{ id, fields }] })
        : new Response('{}', { status: 404 });
    });
  });
  afterEach(() => {
    mockGetDisaster.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('distinguishes prefix, absent and identical overviews without repeating text', async () => {
    const read = (id: number) =>
      disasterResource.handler(
        { id: String(id) },
        createMockContext({
          errors: disasterResource.errors,
          uri: new URL(`reliefweb://disasters/${id}`),
        }),
      );

    expect(await read(402)).toEqual({
      id: 402,
      name: 'Prefix',
      description: `Text.${linkTail}`,
      profileOverviewInDescription: true,
    });
    expect(await read(403)).toEqual({ id: 403, name: 'Absent', description: 'Text.' });
    expect(await read(401)).toEqual({
      id: 401,
      name: 'Identical',
      description: 'Same text.',
      profileOverviewSameAsDescription: true,
    });
  });
});

describe('disasterResource', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns full disaster record for valid numeric ID', async () => {
    const disaster = {
      id: 55555,
      name: 'Turkey: Earthquake 2023',
      status: 'past',
      glide: 'EQ-2023-000053-TUR',
      primaryType: 'Earthquake',
      types: ['Earthquake'],
      primaryCountry: 'Turkey',
      countries: ['Turkey', 'Syrian Arab Republic'],
      dateEvent: '2023-02-06T00:00:00+00:00',
      dateCreated: '2023-02-06T12:00:00+00:00',
      urlAlias: 'https://reliefweb.int/disaster/eq-2023-000053-tur',
    };
    mockGetDisaster.mockResolvedValue(disaster);

    const ctx = createMockContext({
      errors: disasterResource.errors,
      uri: new URL('reliefweb://disasters/55555'),
    });
    const result = await disasterResource.handler({ id: '55555' }, ctx);

    expect(result).toMatchObject({ id: 55555, name: 'Turkey: Earthquake 2023' });
    expect(mockGetDisaster).toHaveBeenCalledWith(55555, ctx);
  });

  it('parses string ID to integer for service call', async () => {
    mockGetDisaster.mockResolvedValue({ id: 12345, name: 'Test Disaster' });

    const ctx = createMockContext({
      errors: disasterResource.errors,
      uri: new URL('reliefweb://disasters/12345'),
    });
    await disasterResource.handler({ id: '12345' }, ctx);

    expect(mockGetDisaster).toHaveBeenCalledWith(12345, ctx);
  });

  it('throws ValidationError for non-numeric ID', async () => {
    const ctx = createMockContext({
      errors: disasterResource.errors,
      uri: new URL('reliefweb://disasters/abc'),
    });

    await expect(disasterResource.handler({ id: 'abc' }, ctx)).rejects.toMatchObject({
      code: VALIDATION_CODE,
    });
    expect(mockGetDisaster).not.toHaveBeenCalled();
  });

  it('throws ValidationError for zero ID', async () => {
    const ctx = createMockContext({
      errors: disasterResource.errors,
      uri: new URL('reliefweb://disasters/0'),
    });

    await expect(disasterResource.handler({ id: '0' }, ctx)).rejects.toMatchObject({
      code: VALIDATION_CODE,
    });
    expect(mockGetDisaster).not.toHaveBeenCalled();
  });

  it('throws ValidationError for negative ID', async () => {
    const ctx = createMockContext({
      errors: disasterResource.errors,
      uri: new URL('reliefweb://disasters/-1'),
    });

    await expect(disasterResource.handler({ id: '-1' }, ctx)).rejects.toMatchObject({
      code: VALIDATION_CODE,
    });
    expect(mockGetDisaster).not.toHaveBeenCalled();
  });

  it('throws ValidationError for float ID string', async () => {
    const ctx = createMockContext({
      errors: disasterResource.errors,
      uri: new URL('reliefweb://disasters/1.5'),
    });

    await expect(disasterResource.handler({ id: '1.5' }, ctx)).rejects.toMatchObject({
      code: VALIDATION_CODE,
    });
    expect(mockGetDisaster).not.toHaveBeenCalled();
  });

  it('rejects an ID with trailing junk instead of serving the numeric prefix', async () => {
    const ctx = createMockContext({
      errors: disasterResource.errors,
      uri: new URL('reliefweb://disasters/51470junk'),
    });

    await expect(disasterResource.handler({ id: '51470junk' }, ctx)).rejects.toMatchObject({
      code: VALIDATION_CODE,
    });
    expect(mockGetDisaster).not.toHaveBeenCalled();
  });

  it('rejects scientific notation rather than reading its leading digit', async () => {
    const ctx = createMockContext({
      errors: disasterResource.errors,
      uri: new URL('reliefweb://disasters/1e3'),
    });

    await expect(disasterResource.handler({ id: '1e3' }, ctx)).rejects.toMatchObject({
      code: VALIDATION_CODE,
    });
    expect(mockGetDisaster).not.toHaveBeenCalled();
  });

  it('rejects whitespace padding and a signed ID', async () => {
    for (const id of [' 51470', '51470 ', '+51470']) {
      const ctx = createMockContext({
        errors: disasterResource.errors,
        uri: new URL('reliefweb://disasters/x'),
      });
      await expect(disasterResource.handler({ id }, ctx)).rejects.toMatchObject({
        code: VALIDATION_CODE,
      });
    }
    expect(mockGetDisaster).not.toHaveBeenCalled();
  });

  it('throws NotFound when disaster does not exist', async () => {
    mockGetDisaster.mockResolvedValue(null);

    const ctx = createMockContext({
      errors: disasterResource.errors,
      uri: new URL('reliefweb://disasters/9999999'),
    });

    await expect(disasterResource.handler({ id: '9999999' }, ctx)).rejects.toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      data: { reason: 'not_found' },
    });
  });

  it('handles sparse disaster without profile fields', async () => {
    mockGetDisaster.mockResolvedValue({ id: 1, name: 'Minimal Disaster', status: 'past' });

    const ctx = createMockContext({
      errors: disasterResource.errors,
      uri: new URL('reliefweb://disasters/1'),
    });
    const result = await disasterResource.handler({ id: '1' }, ctx);

    expect(result).toMatchObject({ id: 1, name: 'Minimal Disaster' });
  });

  it('does not expose API keys or secrets in error messages', async () => {
    const ctx = createMockContext({
      errors: disasterResource.errors,
      uri: new URL('reliefweb://disasters/notanumber'),
    });

    const pending = Promise.resolve(disasterResource.handler({ id: 'notanumber' }, ctx));
    await expect(pending).rejects.toMatchObject({
      code: VALIDATION_CODE,
      message: expect.any(String),
    });
    await pending.catch(({ message }: Error) => {
      expect(message).not.toMatch(/api[_-]?key/i);
      expect(message).not.toMatch(/token/i);
      expect(message).not.toMatch(/secret/i);
      expect(message).not.toMatch(/password/i);
    });
    expect(mockGetDisaster).not.toHaveBeenCalled();
  });

  it('rejects injection-style ID strings', async () => {
    const injectionAttempts = [
      '../etc/passwd',
      '; DROP TABLE',
      '<script>alert(1)</script>',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: intentional injection-test payload; must remain a literal string, not interpolate
      '${7*7}',
    ];

    for (const attempt of injectionAttempts) {
      const ctx = createMockContext({
        errors: disasterResource.errors,
        uri: new URL('reliefweb://disasters/x'),
      });
      await expect(disasterResource.handler({ id: attempt }, ctx)).rejects.toMatchObject({
        code: VALIDATION_CODE,
      });
    }
    expect(mockGetDisaster).not.toHaveBeenCalled();
  });
});
