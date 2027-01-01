/**
 * @fileoverview ReliefWeb API v2 query construction, field selection and normalization.
 * @module services/reliefweb/reliefweb-service
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import type { AppConfig } from '@cyanheads/mcp-ts-core/config';
import type { StorageService } from '@cyanheads/mcp-ts-core/storage';
import { getServerConfig } from '@/config/server-config.js';
import {
  getReliefWeb,
  postReliefWeb,
  postReliefWebDetail,
  reliefWebDeadlineMs,
} from './reliefweb-request.js';
import { reportFile } from './report-files.js';
import { type FacetRequest, type Facets, facetQuery, normalizeFacets } from './search-facets.js';
import { SourceDirectory, type SourceMetadata } from './source-directory.js';
import type {
  CountryArchive,
  CountryDetail,
  CountrySummary,
  CuratedLink,
  DatedCuratedLink,
  DateRangeValue,
  DisasterArchive,
  DisasterDetail,
  DisasterSummary,
  FilterCondition,
  JobDetail,
  JobSummary,
  LinkedDisaster,
  ProfileArchiveEntry,
  ProfileArchiveList,
  RawCountryFields,
  RawDisasterFields,
  RawJobFields,
  RawReportFields,
  RawSourceFields,
  RawTrainingFields,
  ReliefWebQuery,
  ReportDetail,
  ReportSummary,
  SourceSummary,
  TrainingDetail,
  TrainingSummary,
} from './types.js';
import { TRAINING_DEFAULT_SORT } from './types.js';
import { DISASTER_TYPES } from './vocabularies.js';

// Field selections for list views — trim payload to avoid burning context.
const REPORT_LIST_FIELDS = [
  'id',
  'title',
  'date.original',
  'date.created',
  'primary_country.name',
  'primary_country.iso3',
  'country.name',
  'country.iso3',
  'disaster.id',
  'disaster.name',
  'disaster.glide',
  'source.shortname',
  'format.name',
  'theme.name',
  'language.code',
  'url_alias',
  'origin',
  'file.url',
  'headline.summary',
];

const DISASTER_LIST_FIELDS = [
  'id',
  'name',
  'status',
  'glide',
  'related_glide',
  'date.event',
  'date.created',
  'primary_country.name',
  'primary_country.iso3',
  'country.name',
  'country.iso3',
  'type.name',
  'primary_type.name',
  'url_alias',
];

const JOB_LIST_FIELDS = [
  'city.name',
  'status',
  'id',
  'title',
  'date.created',
  'date.closing',
  'source.shortname',
  'country.name',
  'country.iso3',
  'theme.name',
  'type.name',
  'career_categories.name',
  'experience.name',
  'url_alias',
];

const TRAINING_LIST_FIELDS = [
  'city.name',
  'status',
  'cost',
  'training_language.code',
  'id',
  'title',
  'date.start',
  'date.end',
  'date.registration',
  'source.shortname',
  'country.name',
  'country.iso3',
  'theme.name',
  'format.name',
  'language.code',
  'career_categories.name',
  'url_alias',
];

const SOURCE_LIST_FIELDS = ['id', 'name', 'shortname', 'status', 'type.name', 'url', 'homepage'];

// The related_glide list can contain fragments of editorial notes alongside identifiers.
const completeGlide = /^[a-z]{2}-\d{4}-\d{6}-[a-z]{3}$/i;

interface SearchPage<T> {
  facets?: Facets;
  items: T[];
  totalCount: number;
}

export class ReliefWebService {
  private readonly directory = new SourceDirectory();

  constructor(_appConfig: AppConfig, _storage: StorageService) {
    // Eagerly validate the appname at construction time so errors surface in setup().
    getServerConfig();
  }

  // ─── Filter builder helpers ──────────────────────────────────────────────────

  private buildAndFilter(conditions: FilterCondition[]): FilterCondition | undefined {
    if (conditions.length === 0) return;
    if (conditions.length === 1) return conditions[0];
    return { operator: 'AND', conditions };
  }

  private mergeFilters(
    builtConditions: FilterCondition[],
    rawFilter: FilterCondition | undefined,
  ): FilterCondition | undefined {
    if (rawFilter && builtConditions.length > 0) {
      return { operator: 'AND', conditions: [...builtConditions, rawFilter] };
    }
    if (rawFilter) return rawFilter;
    return this.buildAndFilter(builtConditions);
  }

  /**
   * Builds a `{ from, to }` range condition. Bounds arrive already resolved to full ISO
   * 8601 datetimes — `resolveDateBound` runs at the tool layer, where the resolved value
   * also feeds `appliedFilters`, so both response paths echo the query that ran.
   */
  private makeDateFilter(
    field: string,
    from: string | undefined,
    to: string | undefined,
  ): FilterCondition {
    const value: DateRangeValue = {};
    if (from) value.from = from;
    if (to) value.to = to;
    return { field, value };
  }

  /**
   * Builds the condition for a list of canonical vocabulary values: the value alone when
   * there is one, else an array combined with `operator`, which must travel with it —
   * ReliefWeb ORs an array that carries none.
   */
  private makeListFilter(field: string, values: string[], operator: 'AND' | 'OR'): FilterCondition {
    return values.length === 1
      ? { field, value: values[0] as string }
      : { field, value: values, operator };
  }

  /**
   * Content tagged with every listed country. The analyzed `country.iso3` drops English
   * stopwords, so `ARE` (United Arab Emirates) and `AND` (Andorra) match nothing there; the
   * un-analyzed `.exact` subfield matches every code, and it stores them lower-cased.
   */
  private countryFilter(codes: string[]): FilterCondition {
    return this.makeListFilter(
      'country.iso3.exact',
      codes.map((code) => code.toLowerCase()),
      'AND',
    );
  }

  // ─── Reports ─────────────────────────────────────────────────────────────────

  async searchReports(
    params: {
      facets?: FacetRequest[];
      text?: string;
      /** ISO3 codes, uppercase; several match content tagged with every one. */
      country?: string[];
      disasterId?: number;
      format?: string;
      /** Canonical names, comma-joined; several match reports carrying every one. */
      theme?: string;
      language?: string;
      source?: string;
      dateFrom?: string;
      dateTo?: string;
      sort?: string;
      rawFilter?: FilterCondition;
      limit?: number;
      offset?: number;
    },
    ctx: Context,
  ): Promise<SourceMetadata & SearchPage<ReportSummary>> {
    ctx.log.debug('searchReports', { params });

    const conditions: FilterCondition[] = [];
    if (params.country) conditions.push(this.countryFilter(params.country));
    if (params.disasterId !== undefined)
      conditions.push({ field: 'disaster.id', value: params.disasterId });
    if (params.format) conditions.push({ field: 'format.name', value: params.format });
    /**
     * Whole tags on the `.exact` subfield: the analyzed `theme.name` matches each word of
     * the value against any tag, so `Coordination` there also returns every report tagged
     * Camp Coordination and Camp Management.
     */
    if (params.theme)
      conditions.push(this.makeListFilter('theme.name.exact', params.theme.split(','), 'AND'));
    if (params.language) conditions.push({ field: 'language.code', value: params.language });
    const deadlineMs = reliefWebDeadlineMs();
    const source = params.source
      ? await this.directory.apply(params.source, conditions, ctx, deadlineMs)
      : undefined;
    if (params.dateFrom || params.dateTo) {
      conditions.push(this.makeDateFilter('date.original', params.dateFrom, params.dateTo));
    }

    const filter = this.mergeFilters(conditions, params.rawFilter);
    const query: ReliefWebQuery = {
      fields: { include: REPORT_LIST_FIELDS },
      ...facetQuery(params.facets),
      ...(filter ? { filter } : {}),
      sort: [params.sort ?? 'date.original:desc'],
      /**
       * Reports carry no archived class — `latest`, `minimal`, and `analysis` all return
       * the same 1.14M records, and the whole-corpus `status` facet holds only `published`
       * and `to-review`, neither of which any preset excludes. So there is no archive to
       * unlock here and no preset to choose between.
       */
      preset: 'latest',
      limit: params.limit ?? 10,
      offset: params.offset ?? 0,
    };
    if (params.text) query.query = { value: params.text, operator: 'AND' };

    const result = await postReliefWeb('reports', query, ctx, deadlineMs);
    return {
      ...source,
      items: result.data.map((r) => normalizeReportSummary(r.fields, r.id)),
      ...(params.facets ? { facets: normalizeFacets(result.embedded?.facets, params.facets) } : {}),
      totalCount: result.totalCount,
    };
  }

  async getReport(id: number, ctx: Context, deadlineMs?: number): Promise<ReportDetail | null> {
    ctx.log.debug('getReport', { id });
    const record = await getReliefWeb('reports', id, 'full', ctx, deadlineMs);
    if (!record) return null;
    return normalizeReportDetail(record.fields, record.id);
  }

  // ─── Disasters ───────────────────────────────────────────────────────────────

  async searchDisasters(
    params: {
      facets?: FacetRequest[];
      eventFrom?: string;
      eventTo?: string;
      text?: string;
      /** ISO3 codes, uppercase; several match content tagged with every one. */
      country?: string[];
      disasterType?: string;
      status?: string;
      glide?: string;
      dateFrom?: string;
      dateTo?: string;
      sort?: string;
      includeArchived?: boolean;
      limit?: number;
      offset?: number;
    },
    ctx: Context,
  ): Promise<SearchPage<DisasterSummary>> {
    ctx.log.debug('searchDisasters', { params });

    const conditions: FilterCondition[] = [];
    if (params.country) conditions.push(this.countryFilter(params.country));
    if (params.disasterType) {
      // Noncanonical searches such as Cyclone can legitimately span multiple types.
      const field = DISASTER_TYPES.includes(params.disasterType) ? 'type.name.exact' : 'type.name';
      conditions.push({ field, value: params.disasterType });
    }
    if (params.status) {
      const values = params.status
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      conditions.push({
        field: 'status',
        value: values.length === 1 ? (values[0] as string) : values,
      });
    }
    if (params.glide) {
      const primary = { field: 'glide', value: params.glide };
      const glide = params.glide.trim();
      conditions.push(
        completeGlide.test(glide)
          ? {
              operator: 'OR',
              conditions: [primary, { field: 'related_glide.exact', value: glide.toUpperCase() }],
            }
          : primary,
      );
    }
    if (params.dateFrom || params.dateTo) {
      conditions.push(this.makeDateFilter('date.created', params.dateFrom, params.dateTo));
    }

    if (params.eventFrom || params.eventTo)
      conditions.push(this.makeDateFilter('date.event', params.eventFrom, params.eventTo));

    const filter = this.buildAndFilter(conditions);
    const query: ReliefWebQuery = {
      fields: { include: DISASTER_LIST_FIELDS },
      ...facetQuery(params.facets),
      ...(filter ? { filter } : {}),
      sort: [params.sort ?? 'date.created:desc'],
      preset: params.includeArchived ? 'analysis' : 'latest',
      limit: params.limit ?? 10,
      offset: params.offset ?? 0,
    };
    if (params.text) query.query = { value: params.text, operator: 'AND' };

    const result = await postReliefWeb('disasters', query, ctx);
    return {
      items: result.data.map((r) => normalizeDisasterSummary(r.fields, r.id)),
      ...(params.facets ? { facets: normalizeFacets(result.embedded?.facets, params.facets) } : {}),
      totalCount: result.totalCount,
    };
  }

  async getDisaster(
    id: number,
    ctx: Context,
    mode: 'default' | 'selection' = 'default',
  ): Promise<DisasterDetail | null> {
    ctx.log.debug('getDisaster', { id });
    const record = await getReliefWeb('disasters', id, 'full', ctx);
    if (!record) return null;
    return normalizeDisasterDetail(record.fields, record.id, mode);
  }

  /** The archived half of one curated profile list on a disaster. See `getCountryArchive`. */
  async getDisasterArchive(
    id: number,
    list: ProfileArchiveList,
    ctx: Context,
  ): Promise<DisasterArchive | null> {
    ctx.log.debug('getDisasterArchive', { id, list });
    const record = await getReliefWeb('disasters', id, 'full', ctx);
    if (!record) return null;
    return {
      ...normalizeDisasterSummary(record.fields, record.id),
      entries: profileArchiveEntries(record.fields.profile, list),
    };
  }

  // ─── Countries ───────────────────────────────────────────────────────────────

  private fetchCountryRecord(iso3: string, ctx: Context) {
    // The analyzed ISO3 field drops ARE and AND as stopwords.
    return postReliefWebDetail(
      'countries',
      { field: 'iso3.exact', value: iso3.toLowerCase() },
      ctx,
    );
  }

  async getCountry(iso3: string, ctx: Context): Promise<CountryDetail | null> {
    ctx.log.debug('getCountry', { iso3 });
    const record = await this.fetchCountryRecord(iso3, ctx);
    if (!record) return null;
    return normalizeCountryDetail(record.fields, record.id);
  }

  /**
   * The archived half of one curated profile list, whole. `getCountry` drops it to keep the
   * default profile bounded; this returns every archived entry so the caller can page it.
   * Same upstream call as `getCountry` — the archive travels in the `profile=full` record
   * already, so reaching it costs nothing extra against the daily quota.
   */
  async getCountryArchive(
    iso3: string,
    list: ProfileArchiveList,
    ctx: Context,
  ): Promise<CountryArchive | null> {
    ctx.log.debug('getCountryArchive', { iso3, list });
    const record = await this.fetchCountryRecord(iso3, ctx);
    if (!record) return null;
    return {
      ...normalizeCountrySummary(record.fields, record.id),
      entries: profileArchiveEntries(record.fields.profile, list),
    };
  }

  async listCountries(
    params: { text?: string; crisisOnly?: boolean; limit?: number; offset?: number },
    ctx: Context,
  ): Promise<{ items: CountrySummary[]; totalCount: number }> {
    ctx.log.debug('listCountries', { params });

    const conditions: FilterCondition[] = [];
    if (params.crisisOnly) {
      conditions.push({ field: 'status', value: ['ongoing'], operator: 'OR' });
    }

    const filter = this.buildAndFilter(conditions);
    const query: ReliefWebQuery = {
      fields: { include: ['id', 'name', 'iso3', 'status', 'url_alias'] },
      ...(filter ? { filter } : {}),
      sort: ['name:asc'],
      limit: params.limit ?? 100,
      offset: params.offset ?? 0,
    };
    if (params.text) {
      query.query = { value: params.text, operator: 'AND', fields: ['name', 'shortname'] };
    }

    const result = await postReliefWeb('countries', query, ctx);
    return {
      items: result.data.map((r) => normalizeCountrySummary(r.fields, r.id)),
      totalCount: result.totalCount,
    };
  }

  // ─── Jobs ────────────────────────────────────────────────────────────────────

  async searchJobs(
    params: {
      facets?: FacetRequest[];
      dateFrom?: string;
      dateTo?: string;
      text?: string;
      /** ISO3 codes, uppercase; several match content tagged with every one. */
      country?: string[];
      source?: string;
      /** Canonical names, comma-joined; several match postings carrying every one. */
      careerCategory?: string;
      /** Canonical names, comma-joined; several match postings carrying every one. */
      theme?: string;
      /** Canonical names, comma-joined; several match postings of any of those types. */
      jobType?: string;
      experience?: string;
      sort?: string;
      includeArchived?: boolean;
      limit?: number;
      offset?: number;
    },
    ctx: Context,
  ): Promise<SourceMetadata & SearchPage<JobSummary>> {
    ctx.log.debug('searchJobs', { params });

    const conditions: FilterCondition[] = [];
    if (params.country) conditions.push(this.countryFilter(params.country));
    const deadlineMs = reliefWebDeadlineMs();
    const source = params.source
      ? await this.directory.apply(params.source, conditions, ctx, deadlineMs)
      : undefined;
    if (params.careerCategory)
      conditions.push(
        this.makeListFilter(
          'career_categories.name.exact',
          params.careerCategory.split(','),
          'AND',
        ),
      );
    if (params.theme)
      conditions.push(this.makeListFilter('theme.name.exact', params.theme.split(','), 'AND'));
    // Each type's words are its own, so the analyzed field already matches whole types.
    if (params.jobType)
      conditions.push(this.makeListFilter('type.name', params.jobType.split(','), 'OR'));
    if (params.experience)
      conditions.push(
        this.makeListFilter('experience.name.exact', params.experience.split(','), 'OR'),
      );

    if (params.dateFrom || params.dateTo)
      conditions.push(this.makeDateFilter('date.created', params.dateFrom, params.dateTo));

    const filter = this.buildAndFilter(conditions);
    const query: ReliefWebQuery = {
      fields: { include: JOB_LIST_FIELDS },
      ...facetQuery(params.facets),
      ...(filter ? { filter } : {}),
      sort: [params.sort ?? 'date.created:desc'],
      /**
       * `latest` serves only the currently-open postings; the expired ones — two orders of
       * magnitude more of them — live behind `analysis`. Same split as disasters.
       */
      preset: params.includeArchived ? 'analysis' : 'latest',
      limit: params.limit ?? 10,
      offset: params.offset ?? 0,
    };
    if (params.text) query.query = { value: params.text, operator: 'AND' };

    const result = await postReliefWeb('jobs', query, ctx, deadlineMs);
    return {
      ...source,
      items: result.data.map((r) => normalizeJobSummary(r.fields, r.id)),
      ...(params.facets ? { facets: normalizeFacets(result.embedded?.facets, params.facets) } : {}),
      totalCount: result.totalCount,
    };
  }

  async getJob(id: number, ctx: Context): Promise<JobDetail | null> {
    ctx.log.debug('getJob', { id });
    const record = await postReliefWebDetail('jobs', { field: 'id', value: id }, ctx);
    if (!record) return null;
    return normalizeJobDetail(record.fields, record.id);
  }

  // ─── Training ────────────────────────────────────────────────────────────────

  async searchTraining(
    params: {
      facets?: FacetRequest[];
      cost?: string;
      trainingLanguage?: string;
      text?: string;
      /** ISO3 codes, uppercase; several match content tagged with every one. */
      country?: string[];
      source?: string;
      format?: string;
      /** Canonical names, comma-joined; several match listings carrying every one. */
      careerCategory?: string;
      language?: string;
      dateStartFrom?: string;
      dateStartTo?: string;
      /**
       * The default scope: listings starting at or after this bound, plus every listing with
       * no start date. `dateStartFrom` stays a plain range, which leaves undated listings out.
       */
      upcomingOrUndatedFrom?: string;
      sort?: string;
      includeArchived?: boolean;
      limit?: number;
      offset?: number;
    },
    ctx: Context,
  ): Promise<SourceMetadata & SearchPage<TrainingSummary>> {
    ctx.log.debug('searchTraining', { params });

    const conditions: FilterCondition[] = [];
    if (params.cost) conditions.push({ field: 'cost', value: params.cost });
    if (params.trainingLanguage)
      conditions.push({ field: 'training_language.code', value: params.trainingLanguage });
    if (params.country) conditions.push(this.countryFilter(params.country));
    const deadlineMs = reliefWebDeadlineMs();
    const source = params.source
      ? await this.directory.apply(params.source, conditions, ctx, deadlineMs)
      : undefined;
    if (params.format) conditions.push({ field: 'format.name', value: params.format });
    if (params.careerCategory)
      conditions.push(
        this.makeListFilter(
          'career_categories.name.exact',
          params.careerCategory.split(','),
          'AND',
        ),
      );
    if (params.language) conditions.push({ field: 'language.code', value: params.language });
    if (params.dateStartFrom || params.dateStartTo) {
      conditions.push(this.makeDateFilter('date.start', params.dateStartFrom, params.dateStartTo));
    }
    if (params.upcomingOrUndatedFrom) {
      /**
       * A range on date.start excludes every record without one — most current listings,
       * nearly all of them online courses — so the default scope ORs in the missing case.
       */
      conditions.push({
        operator: 'OR',
        conditions: [
          this.makeDateFilter('date.start', params.upcomingOrUndatedFrom, undefined),
          { field: 'date.start', negate: true },
        ],
      });
    }

    const filter = this.buildAndFilter(conditions);
    const query: ReliefWebQuery = {
      fields: { include: TRAINING_LIST_FIELDS },
      ...facetQuery(params.facets),
      ...(filter ? { filter } : {}),
      sort: params.sort ? [params.sort] : [...TRAINING_DEFAULT_SORT],
      /** `latest` serves the current listings; the concluded ones live behind `analysis`. */
      preset: params.includeArchived ? 'analysis' : 'latest',
      limit: params.limit ?? 10,
      offset: params.offset ?? 0,
    };
    if (params.text) query.query = { value: params.text, operator: 'AND' };

    const result = await postReliefWeb('training', query, ctx, deadlineMs);
    return {
      ...source,
      items: result.data.map((r) => normalizeTrainingSummary(r.fields, r.id)),
      ...(params.facets ? { facets: normalizeFacets(result.embedded?.facets, params.facets) } : {}),
      totalCount: result.totalCount,
    };
  }

  async getTraining(id: number, ctx: Context): Promise<TrainingDetail | null> {
    ctx.log.debug('getTraining', { id });
    const record = await postReliefWebDetail('training', { field: 'id', value: id }, ctx);
    if (!record) return null;
    return normalizeTrainingDetail(record.fields, record.id);
  }

  // ─── Sources ─────────────────────────────────────────────────────────────────

  async listSources(
    params: {
      text?: string;
      type?: string;
      includeArchived?: boolean;
      limit?: number;
      offset?: number;
    },
    ctx: Context,
  ): Promise<{ items: SourceSummary[]; totalCount: number }> {
    ctx.log.debug('listSources', { params });

    const conditions: FilterCondition[] = [];
    if (params.type) conditions.push({ field: 'type.name', value: params.type });

    const filter = this.buildAndFilter(conditions);
    const query: ReliefWebQuery = {
      fields: { include: SOURCE_LIST_FIELDS },
      ...(filter ? { filter } : {}),
      sort: ['name:asc'],
      preset: params.includeArchived ? 'analysis' : 'minimal',
      limit: params.limit ?? 10,
      offset: params.offset ?? 0,
    };
    if (params.text) {
      query.query = { value: params.text, operator: 'AND', fields: ['name', 'shortname'] };
    }

    const result = await postReliefWeb('sources', query, ctx);
    return {
      items: result.data.map((r) => normalizeSourceSummary(r.fields, r.id)),
      totalCount: result.totalCount,
    };
  }
}

// ─── Init/accessor pattern ────────────────────────────────────────────────────

let _service: ReliefWebService | undefined;

export function initReliefWebService(config: AppConfig, storage: StorageService): void {
  _service = new ReliefWebService(config, storage);
}

export function getReliefWebService(): ReliefWebService {
  if (!_service) {
    throw new Error('ReliefWebService not initialized — call initReliefWebService() in setup()');
  }
  return _service;
}

// ─── Normalization helpers ────────────────────────────────────────────────────

type LinkEntry = { title?: string | undefined; url?: string | undefined };
type LinkWithDate = LinkEntry & { date?: string | undefined };

/**
 * Curated entries link to a report through its node URL, sometimes still carrying the
 * editor's `/edit` suffix, and the node ID is the report ID. The match is whole and strict:
 * a `/report/<country>/<slug>` alias also names a report, but only a lookup can say which.
 */
const REPORT_NODE_URL = /^https:\/\/reliefweb\.int\/node\/([1-9]\d*)(?:\/edit)?$/;

/** The report ID a curated URL names, read from the URL and never looked up. */
function reportIdFromUrl(url: string): number | undefined {
  const digits = REPORT_NODE_URL.exec(url)?.[1];
  if (digits === undefined) return;
  const id = Number(digits);
  return Number.isSafeInteger(id) ? id : undefined;
}

/**
 * One curated entry, or none when it has no title or no URL — an entry that cannot be linked
 * is not a retrievable entry. Every curated list, active or archived, is read through here.
 */
function curatedLink(item: LinkEntry): CuratedLink | undefined {
  if (!item.title || !item.url) return;
  const reportId = reportIdFromUrl(item.url);
  return { title: item.title, url: item.url, ...(reportId === undefined ? {} : { reportId }) };
}

function datedCuratedLink(item: LinkWithDate): DatedCuratedLink | undefined {
  const link = curatedLink(item);
  return link && item.date ? { ...link, date: item.date } : link;
}

function normalizeLinks(items: LinkEntry[] | undefined): CuratedLink[] | undefined {
  const out = items?.flatMap((item) => curatedLink(item) ?? []);
  return out?.length ? out : undefined;
}

function normalizeDatedLinks(items: LinkWithDate[] | undefined): DatedCuratedLink[] | undefined {
  const out = items?.flatMap((item) => datedCuratedLink(item) ?? []);
  return out?.length ? out : undefined;
}

/**
 * Uppercased ISO3 codes of a country list, or none when no entry carries one. ReliefWeb sends
 * them lowercase; every country input and every code this server returns is uppercase.
 */
function iso3Codes(countries: RawReportFields['country']): string[] | undefined {
  const codes = countries?.flatMap((c) => (c.iso3 ? [c.iso3.toUpperCase()] : []));
  return codes?.length ? codes : undefined;
}

/**
 * The disasters a report is tagged with, in the form `reliefweb_get_disaster` and the
 * `disaster_id` filter take. Their status is the disaster record's to report; an entry with no
 * ID or no name gives the caller nothing to follow, so it is dropped.
 */
function linkedDisasters(raw: RawReportFields['disaster']): LinkedDisaster[] | undefined {
  const out = raw?.flatMap((d) =>
    d.id && d.name ? [{ id: d.id, name: d.name, ...(d.glide ? { glide: d.glide } : {}) }] : [],
  );
  return out?.length ? out : undefined;
}

/** Domain list name → the raw API key that holds it. */
const ARCHIVE_RAW_KEY = {
  keyContent: 'key_content',
  appealsResponsePlans: 'appeals_response_plans',
  usefulLinks: 'useful_links',
} as const satisfies Record<ProfileArchiveList, keyof NonNullable<RawCountryFields['profile']>>;

/**
 * Every archived entry of one curated list, in ReliefWeb's own archive order, read by the
 * same rule as the active half. Country and disaster profiles carry the identical sub-object
 * shape, so one function serves both.
 */
function profileArchiveEntries(
  profile: RawCountryFields['profile'] | RawDisasterFields['profile'],
  list: ProfileArchiveList,
): ProfileArchiveEntry[] {
  const raw: LinkWithDate[] = profile?.[ARCHIVE_RAW_KEY[list]]?.archive ?? [];
  return raw.flatMap((item) => datedCuratedLink(item) ?? []);
}

function normalizeReportSummary(f: RawReportFields, id: number): ReportSummary {
  const r: ReportSummary = { id, title: f.title ?? '(untitled)' };
  if (f.date?.original) r.dateOriginal = f.date.original;
  if (f.date?.created) r.dateCreated = f.date.created;
  if (f.primary_country?.name) r.primaryCountry = f.primary_country.name;
  if (f.primary_country?.iso3) r.primaryCountryIso3 = f.primary_country.iso3.toUpperCase();
  if (f.country?.length) r.countries = f.country.map((c) => c.name ?? '').filter(Boolean);
  const countryIso3s = iso3Codes(f.country);
  if (countryIso3s) r.countryIso3s = countryIso3s;
  const disasters = linkedDisasters(f.disaster);
  if (disasters) r.disasters = disasters;
  if (f.source) r.sources = f.source;
  if (f.format) r.formats = f.format;
  if (f.theme) r.themes = f.theme;
  if (f.language) r.languages = f.language;
  if (f.url_alias) r.urlAlias = f.url_alias;
  if (f.origin) r.originUrl = f.origin;
  if (f.file?.length) r.fileUrls = f.file.flatMap((x) => (x?.url ? [x.url] : []));
  if (f.headline?.summary) r.headlineSummary = f.headline.summary;
  return r;
}

function normalizeReportDetail(f: RawReportFields, id: number): ReportDetail {
  const summary: ReportDetail = normalizeReportSummary(f, id);
  if (f.file?.length) summary.files = f.file.map(reportFile);
  if (f.body) summary.body = f.body;
  return summary;
}

function normalizeDisasterSummary(f: RawDisasterFields, id: number): DisasterSummary {
  const r: DisasterSummary = { id, name: f.name ?? '(unnamed)' };
  if (f.status) r.status = f.status;
  if (f.glide) r.glide = f.glide;
  const related = f.related_glide?.filter((value) => completeGlide.test(value));
  if (related?.length) r.relatedGlides = related;
  if (f.date?.event) r.dateEvent = f.date.event;
  if (f.date?.created) r.dateCreated = f.date.created;
  if (f.primary_country?.name) r.primaryCountry = f.primary_country.name;
  if (f.primary_country?.iso3) r.primaryCountryIso3 = f.primary_country.iso3.toUpperCase();
  if (f.country?.length) r.countries = f.country.map((c) => c.name ?? '').filter(Boolean);
  const countryIso3s = iso3Codes(f.country);
  if (countryIso3s) r.countryIso3s = countryIso3s;
  if (f.type) r.types = f.type;
  if (f.primary_type?.name) r.primaryType = f.primary_type.name;
  if (f.url_alias) r.urlAlias = f.url_alias;
  return r;
}

function normalizeDisasterDetail(
  f: RawDisasterFields,
  id: number,
  mode: 'default' | 'selection',
): DisasterDetail {
  const r: DisasterDetail = { ...normalizeDisasterSummary(f, id) };
  if (f.description) r.description = f.description;
  /**
   * Selection needs the stored text and the flags: a heading in the narrative is
   * not a reliable split point, and every key an outline lists must be selectable.
   */
  const overview = f.profile?.overview;
  if (overview) {
    const repeats = f.description?.startsWith(overview);
    if (overview === f.description) r.profileOverviewSameAsDescription = true;
    else if (repeats) r.profileOverviewInDescription = true;
    if (!repeats || mode === 'selection') r.profileOverview = overview;
  }
  // Active set only — drop the archive half (see normalizeCountryDetail for the rationale).
  const kc = normalizeLinks(f.profile?.key_content?.active);
  if (kc) r.keyContent = kc;
  const ap = normalizeDatedLinks(f.profile?.appeals_response_plans?.active);
  if (ap) r.appealsResponsePlans = ap;
  const ul = normalizeLinks(f.profile?.useful_links?.active);
  if (ul) r.usefulLinks = ul;
  return r;
}

function normalizeCountrySummary(f: RawCountryFields, id: number): CountrySummary {
  const r: CountrySummary = { id, name: f.name ?? '(unnamed)' };
  if (f.iso3) r.iso3 = f.iso3.toUpperCase();
  if (f.status) r.status = f.status;
  if (f.url_alias) r.urlAlias = f.url_alias;
  return r;
}

function normalizeCountryDetail(f: RawCountryFields, id: number): CountryDetail {
  const r: CountryDetail = { ...normalizeCountrySummary(f, id) };
  if (f.profile?.overview) r.profileOverview = f.profile.overview;
  /**
   * Active set only — the archive runs to thousands of entries for long-running
   * crises (e.g. SYR key_content: 3 active vs 2,300+ archived) and blows the client
   * token budget. keyContent reflects what ReliefWeb currently curates, not its full history.
   */
  const kc = normalizeLinks(f.profile?.key_content?.active);
  if (kc) r.keyContent = kc;
  const ap = normalizeDatedLinks(f.profile?.appeals_response_plans?.active);
  if (ap) r.appealsResponsePlans = ap;
  const ul = normalizeLinks(f.profile?.useful_links?.active);
  if (ul) r.usefulLinks = ul;
  return r;
}

function listingMetadata(fields: RawJobFields | RawTrainingFields) {
  return {
    ...(fields.status && { status: fields.status }),
    ...(fields.city && { cities: fields.city }),
  };
}

function normalizeJobSummary(f: RawJobFields, id: number): JobSummary {
  const r: JobSummary = { ...listingMetadata(f), id, title: f.title ?? '(untitled)' };
  if (f.date?.created) r.dateCreated = f.date.created;
  if (f.date?.closing) r.dateClosing = f.date.closing;
  if (f.source) r.sources = f.source;
  if (f.country?.length) r.countries = f.country.map((c) => c.name ?? '').filter(Boolean);
  const countryIso3s = iso3Codes(f.country);
  if (countryIso3s) r.countryIso3s = countryIso3s;
  if (f.theme) r.themes = f.theme;
  if (f.type) r.types = f.type;
  if (f.career_categories) r.careerCategories = f.career_categories;
  if (f.experience) r.experienceLevels = f.experience;
  if (f.url_alias) r.urlAlias = f.url_alias;
  return r;
}

function normalizeJobDetail(f: RawJobFields, id: number): JobDetail {
  const r: JobDetail = { ...normalizeJobSummary(f, id) };
  if (f.date?.changed) r.dateChanged = f.date.changed;
  if (f.body) r.body = f.body;
  if (f.how_to_apply) r.howToApply = f.how_to_apply;
  if (f.url) r.url = f.url;
  return r;
}

function normalizeTrainingSummary(f: RawTrainingFields, id: number): TrainingSummary {
  const r: TrainingSummary = {
    ...listingMetadata(f),
    id,
    title: f.title ?? '(untitled)',
  };
  if (f.cost) r.cost = f.cost;
  if (f.training_language) r.trainingLanguages = f.training_language;
  if (f.date?.start) r.dateStart = f.date.start;
  if (f.date?.end) r.dateEnd = f.date.end;
  if (f.date?.registration) r.dateRegistration = f.date.registration;
  if (f.source) r.sources = f.source;
  if (f.country?.length) r.countries = f.country.map((c) => c.name ?? '').filter(Boolean);
  const countryIso3s = iso3Codes(f.country);
  if (countryIso3s) r.countryIso3s = countryIso3s;
  if (f.theme) r.themes = f.theme;
  if (f.format) r.formats = f.format;
  if (f.language) r.languages = f.language;
  if (f.career_categories) r.careerCategories = f.career_categories;
  if (f.url_alias) r.urlAlias = f.url_alias;
  return r;
}

function normalizeTrainingDetail(f: RawTrainingFields, id: number): TrainingDetail {
  const r: TrainingDetail = { ...normalizeTrainingSummary(f, id) };
  if (f.date?.created) r.dateCreated = f.date.created;
  if (f.type) r.types = f.type;
  if (f.body) r.body = f.body;
  if (f.how_to_register) r.howToRegister = f.how_to_register;
  if (f.event_url) r.eventUrl = f.event_url;
  if (f.fee_information) r.feeInformation = f.fee_information;
  if (f.url) r.url = f.url;
  return r;
}

function normalizeSourceSummary(f: RawSourceFields, id: number): SourceSummary {
  const r: SourceSummary = { id, name: f.name ?? '(unnamed)' };
  if (f.status) r.status = f.status;
  if (f.shortname) r.shortname = f.shortname;
  if (f.type) r.types = f.type;
  if (f.url) r.url = f.url;
  if (f.homepage) r.homepage = f.homepage;
  return r;
}
