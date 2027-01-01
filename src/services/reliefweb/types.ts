/**
 * @fileoverview Domain types for the ReliefWeb API v2 service layer.
 * Covers raw API response shapes, normalized domain objects, and query builder types.
 * @module services/reliefweb/types
 */

import { z } from '@cyanheads/mcp-ts-core';
import type { FacetQuery } from './search-facets.js';

/** The API sends the outer ID as a decimal string and fields.id as a number. */
export const recordId = z.union([
  z.int().positive(),
  z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.int().positive()),
]);

/** A named field can be absent without invalidating the rest of the record. */
const text = z.string().optional().catch(undefined);
const label = z
  .unknown()
  .transform((value) => {
    const single = Array.isArray(value) && value.length === 1 ? value[0] : value;
    return typeof single === 'string' && single.trim() ? single : undefined;
  })
  .optional();

function list<T>(item: z.ZodType<T>) {
  return z
    .unknown()
    .transform((value) => {
      const result: T[] = [];
      for (const member of Array.isArray(value) ? value : [value]) {
        const parsed = item.safeParse(member);
        if (parsed.success) result.push(parsed.data);
      }
      return result.length ? result : undefined;
    })
    .optional();
}

const named = z.object({ name: label });
const nonblank = z.string().refine((value) => value.trim().length > 0);
const names = list(z.union([named.transform((item) => item.name).pipe(nonblank), nonblank]));
const countries = z.object({ name: label, iso3: label });
const languages = list(
  z.union([z.object({ code: nonblank }).transform((item) => item.code), nonblank]),
);
const links = list(z.object({ title: text, url: text, date: text }));
const group = z.object({ active: links, archive: links }).optional().catch(undefined);
const profile = z
  .object({
    overview: text,
    key_content: group,
    appeals_response_plans: group,
    useful_links: group,
  })
  .optional()
  .catch(undefined);
const identity = { id: recordId.nullish(), status: label, url_alias: text };
const geography = {
  country: list(z.union([countries, nonblank.transform((name) => ({ name, iso3: undefined }))])),
  primary_country: countries.optional().catch(undefined),
};
const publication = {
  ...identity,
  ...geography,
  title: text,
  body: text,
  theme: names,
  source: list(
    z.union([
      z
        .object({ name: label, shortname: label })
        .transform((item) => item.shortname ?? item.name)
        .pipe(nonblank),
      nonblank,
    ]),
  ),
};
const listing = { ...publication, career_categories: names, city: names, type: names, url: text };
const file = z.object({
  filename: text,
  description: text,
  url: text,
  mimetype: text,
  pagecount: z.number().optional().catch(undefined),
  filesize: z.union([z.number(), z.string()]).optional().catch(undefined),
});

/** Parse only fields the service consumes. Failed file slots retain their one-based position. */
export const rawFields = {
  reports: z.object({
    ...publication,
    date: z.object({ original: text, created: text }).optional().catch(undefined),
    disaster: list(
      z.object({ id: recordId.optional().catch(undefined), name: label, glide: label }),
    ),
    file: z
      .preprocess(
        (value) => (Array.isArray(value) ? value : typeof value === 'object' ? [value] : []),
        z.array(file.nullable().catch(null)),
      )
      .nullish(),
    format: names,
    headline: z.object({ summary: text }).optional().catch(undefined),
    language: languages,
    origin: text,
  }),
  disasters: z.object({
    ...identity,
    ...geography,
    profile,
    name: text,
    description: text,
    glide: label,
    related_glide: list(z.string()),
    type: names,
    primary_type: named.optional().catch(undefined),
    date: z.object({ created: text, event: text }).optional().catch(undefined),
  }),
  countries: z.object({ ...identity, profile, name: text, iso3: label }),
  jobs: z.object({
    ...listing,
    experience: names,
    how_to_apply: text,
    date: z.object({ created: text, closing: text, changed: text }).optional().catch(undefined),
  }),
  training: z.object({
    ...listing,
    cost: label,
    event_url: text,
    fee_information: text,
    format: names,
    how_to_register: text,
    language: languages,
    training_language: languages,
    date: z
      .object({ start: text, end: text, registration: text, created: text })
      .optional()
      .catch(undefined),
  }),
  sources: z.object({
    ...identity,
    name: text,
    shortname: text,
    homepage: text,
    url: text,
    type: names,
  }),
};

export type RawFields = { [K in keyof typeof rawFields]: z.output<(typeof rawFields)[K]> };
export type RawReportFields = RawFields['reports'];
export type RawDisasterFields = RawFields['disasters'];
export type RawCountryFields = RawFields['countries'];
export type RawJobFields = RawFields['jobs'];
export type RawTrainingFields = RawFields['training'];
export type RawSourceFields = RawFields['sources'];

// ─── Normalized domain types ──────────────────────────────────────────────────

/** A disaster a report is linked to — enough to call `reliefweb_get_disaster` or filter by it. */
export interface LinkedDisaster {
  glide?: string;
  id: number;
  name: string;
}

export interface ReportSummary {
  countries?: string[];
  /** Uppercase ISO3 codes of `countries`; ReliefWeb sends them lowercase. */
  countryIso3s?: string[];
  dateCreated?: string;
  dateOriginal?: string;
  disasters?: LinkedDisaster[];
  fileUrls?: string[];
  formats?: string[];
  headlineSummary?: string;
  id: number;
  languages?: string[];
  originUrl?: string;
  primaryCountry?: string;
  /** Uppercase ISO3 code of `primaryCountry`. */
  primaryCountryIso3?: string;
  sources?: string[];
  themes?: string[];
  title: string;
  urlAlias?: string;
}

/** One slot in ReliefWeb's ordered list, even if the file metadata is incomplete. */
export interface ReportFile {
  description?: string;
  filename?: string;
  mimeType?: string;
  pageCount?: number;
  sizeBytes?: number;
  url?: string;
}

export interface ReportDetail extends ReportSummary {
  body?: string;
  files?: ReportFile[];
}

export interface DisasterSummary {
  countries?: string[];
  /** Uppercase ISO3 codes of `countries`; ReliefWeb sends them lowercase. */
  countryIso3s?: string[];
  dateCreated?: string;
  dateEvent?: string;
  glide?: string;
  id: number;
  name: string;
  primaryCountry?: string;
  /** Uppercase ISO3 code of `primaryCountry`. */
  primaryCountryIso3?: string;
  primaryType?: string;
  relatedGlides?: string[];
  status?: string;
  types?: string[];
  urlAlias?: string;
}

export interface DisasterDetail extends DisasterSummary {
  appealsResponsePlans?: DatedCuratedLink[];
  description?: string;
  keyContent?: CuratedLink[];
  profileOverview?: string;
  /** The description starts with the complete overview and continues beyond it. */
  profileOverviewInDescription?: true;
  /** The description and overview are identical. */
  profileOverviewSameAsDescription?: true;
  usefulLinks?: CuratedLink[];
}

export interface CountrySummary {
  id: number;
  /** Uppercase, like every ISO3 code this server returns; ReliefWeb sends it lowercase. */
  iso3?: string;
  name: string;
  status?: string;
  urlAlias?: string;
}

export interface CountryDetail extends CountrySummary {
  appealsResponsePlans?: DatedCuratedLink[];
  keyContent?: CuratedLink[];
  profileOverview?: string;
  usefulLinks?: CuratedLink[];
}

// ─── Curated-profile links ────────────────────────────────────────────────────

/**
 * One entry of a curated profile list. `reportId` is read from the URL when it is a
 * ReliefWeb node link, never looked up, so a report removed since the link was curated
 * still carries one.
 */
export interface CuratedLink {
  reportId?: number;
  title: string;
  url: string;
}

/** A curated entry that may carry a publication date — appeals and response plans do. */
export interface DatedCuratedLink extends CuratedLink {
  date?: string;
}

// ─── Curated-profile archives ─────────────────────────────────────────────────

/**
 * The curated profile lists that carry an `archive` half upstream. Named by the domain
 * field the active half lands on (`keyContent`), not by the raw API key (`key_content`),
 * so one vocabulary covers the tool surface and the normalized record alike.
 */
export const PROFILE_ARCHIVE_LISTS = ['keyContent', 'appealsResponsePlans', 'usefulLinks'] as const;

export type ProfileArchiveList = (typeof PROFILE_ARCHIVE_LISTS)[number];

/** One archived curated-profile entry. `date` is carried only by appeals and response plans. */
export type ProfileArchiveEntry = DatedCuratedLink;

/** A country's archived entries for one list, alongside enough identity to attribute them. */
export type CountryArchive = CountrySummary & { entries: ProfileArchiveEntry[] };

/** A disaster's archived entries for one list, alongside enough identity to attribute them. */
export type DisasterArchive = DisasterSummary & { entries: ProfileArchiveEntry[] };

export interface JobSummary {
  careerCategories?: string[];
  cities?: string[];
  countries?: string[];
  /** Uppercase ISO3 codes of `countries`; ReliefWeb sends them lowercase. */
  countryIso3s?: string[];
  dateClosing?: string;
  dateCreated?: string;
  experienceLevels?: string[];
  id: number;
  sources?: string[];
  status?: string;
  themes?: string[];
  title: string;
  types?: string[];
  urlAlias?: string;
}

export interface JobDetail extends JobSummary {
  body?: string;
  dateChanged?: string;
  howToApply?: string;
  url?: string;
}

export interface TrainingSummary {
  careerCategories?: string[];
  cities?: string[];
  cost?: string;
  countries?: string[];
  /** Uppercase ISO3 codes of `countries`; ReliefWeb sends them lowercase. */
  countryIso3s?: string[];
  dateEnd?: string;
  dateRegistration?: string;
  dateStart?: string;
  formats?: string[];
  id: number;
  languages?: string[];
  sources?: string[];
  status?: string;
  themes?: string[];
  title: string;
  trainingLanguages?: string[];
  urlAlias?: string;
}

export interface TrainingDetail extends TrainingSummary {
  body?: string;
  dateCreated?: string;
  eventUrl?: string;
  feeInformation?: string;
  howToRegister?: string;
  types?: string[];
  url?: string;
}

export interface SourceSummary {
  homepage?: string;
  id: number;
  name: string;
  shortname?: string;
  status?: string;
  types?: string[];
  url?: string;
}

// ─── Query builder types ──────────────────────────────────────────────────────

/** A range condition's bounds, either one optional: full ISO 8601 datetimes for a date field. */
export interface DateRangeValue {
  from?: string;
  to?: string;
}

/**
 * A ReliefWeb API filter condition or compound filter. A field condition without `value` tests
 * whether the field exists; with `negate`, that it is missing.
 */
export type FilterCondition =
  | {
      field: string;
      value?: string | string[] | number | number[] | DateRangeValue;
      operator?: 'AND' | 'OR';
      negate?: boolean;
    }
  | { operator: 'AND' | 'OR'; conditions: FilterCondition[]; negate?: boolean };

/**
 * Training's sort when the caller names none: soonest start first, then — for listings with no
 * start date, which sort after every dated one — newest posted first.
 */
export const TRAINING_DEFAULT_SORT = ['date.start:asc', 'date.created:desc'] as const;

/** POST body for the ReliefWeb search endpoint. */
export interface ReliefWebQuery {
  facets?: FacetQuery[];
  fields?: { include?: string[] };
  filter?: FilterCondition;
  limit?: number;
  offset?: number;
  preset?: 'minimal' | 'latest' | 'analysis';
  profile?: 'minimal' | 'list' | 'full';
  query?: { value: string; fields?: string[]; operator?: 'AND' | 'OR' };
  sort?: string[];
}

/** Content types supported by the API. */
export type ContentType = keyof RawFields;
