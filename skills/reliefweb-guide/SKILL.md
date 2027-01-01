---
name: reliefweb-guide
description: Use reliefweb_* tools for country or disaster research and humanitarian job or training shortlists. Resolve names, distinguish historical coverage, and check completeness before concluding that evidence or opportunities are absent.
license: Apache-2.0
metadata:
  author: "cyanheads"
  version: "1.3"
---

## Scope

Use ReliefWeb for curated humanitarian reports, country and disaster profiles, vacancies, and training. Editorial indexing can lag events: an empty search does not establish that an emergency has not occurred. Geographic filtering is by country, not coordinates or a bounding box. These tools retrieve published material; they do not submit applications, registrations, or content.

## Identifiers

When the user gives a country name rather than an ISO3 code, look it up with `reliefweb_list_countries` `text` and reuse the returned ISO3 across the task. `text` matches whole words of the country's name and short name, so when it finds nothing, read the full listing instead. A country filter takes ISO3 codes only and rejects a name. When a record already names the country, reuse its ISO3 codes (`primaryCountryIso3`, `countryIso3s`) rather than searching by name.

Look up an unfamiliar organization with `reliefweb_list_sources`, including archived entries for older material. Use the returned name or short name as `source`. If several organizations share an abbreviation, use the full name. For example, `AP` matches both Associated Press and Advocacy Project. Check the source tags and any notice about a broader word search before attributing results to one publisher.

Use `reliefweb_search_disasters` with `text` for a disaster name or `glide` for a GLIDE number. A related number can lead to a record whose main number differs. Check `relatedGlides` before excluding it. Its numeric disaster ID identifies both the disaster detail and the disaster's linked reports; it is not a report ID. A report already names its linked disasters (`disasters[].id`), so reuse those IDs instead of searching disasters by name. Curated-link entries on country and disaster profiles carry a `reportId` when the link is a ReliefWeb report; pass it to `reliefweb_get_report` rather than searching for the title. It is read from the URL and not verified, so `reliefweb_get_report` answers `not_found` for a report ReliefWeb has since removed. Report, job, and training searches yield IDs for their respective detail tools.

## Gates

- Before declaring no matches, inspect the applied filters and `totalCount`. An empty page with a positive total is a pagination boundary, not an empty corpus. Use the effective page size disclosed by the response when a requested limit was clamped; follow `nextOffset` where provided.
- Before claiming historical coverage, distinguish archived organizations, archived disaster alerts, expired jobs and concluded training from the curated links archived on individual profiles. Past disasters already appear in ordinary searches. Reports have no separate archived class.
- Before claiming a curated list contains no older material, read its archive and follow returned `nextOffset` values until absent. Those pages use upstream order and cannot be filtered or sorted. A report search is not a substitute for a curated-link archive.
- Read the fields that support your claim. An outline includes some whole sections. Request anything else by its name in the index. A disaster overview can be the whole description or its opening passage. Select `profileOverview` for the exact text. Resource reads return the whole active record without section or archive selectors.
- A report without a body can still contain an update in a PDF. Check `files` for the right language and volume, then pass its 1-based position as `attachment.file` to `reliefweb_get_report`. Cite the report and page numbers. Follow `attachment.nextPage` in the same file. A page with no extractable text may still carry a map or other evidence. A keyword search alone cannot rule out evidence inside attachments.
- Before retrying a rejected query, correct the input identified by `invalid_query`. For malformed text, prefer plain keywords or repair balanced parentheses and complete boolean expressions. Do not change filters in response to an upstream availability failure or treat that failure as zero results.

## Core chain

For a country brief, resolve ISO3 and use `reliefweb_get_country` for status and curated links. Find written updates with `reliefweb_search_reports` and `format: "Situation Report"`. For a named disaster, resolve its ID first, read `reliefweb_get_disaster`, then search reports linked to that ID. Use `event_from` and `event_to` for when an event occurred. The disaster search’s `date_from` and `date_to` track index dates, which can be much later. Report dates refer to the source publication.

## Workflows

### Humanitarian evidence and historical research

Request facets with a small page on any search. Counts cover all matches. A record can carry multiple tags, so summing buckets can overcount. Check `missing` and `more` before claiming completeness. Omitted measurements are unknown. Date buckets start with the newest interval. Paging repeats the breakdown. To reach older buckets use shorter, non-overlapping date windows aligned to the requested intervals.

Start with the country or disaster profile's curated material, then search for the evidence the question needs. Keep country-wide findings separate from reports linked to one disaster. For a historical period, check record coverage and curated-link archives separately before reporting an absence. Report the searched period and filters with any negative finding; editorial coverage is not a complete event register.

For reports, the raw `filter` combines with named inputs using AND. `id` denotes a report and `disaster.id` its linked disaster. Use `{"field":"disaster_type.name.exact","value":"Epidemic"}` to follow that facet across disasters. A plain name matches words. Use whole tags for precise counts, such as `theme.name.exact`, case-sensitive `source.shortname.exact` and lowercase codes for `country.iso3.exact` or `primary_country.iso3.exact` even when the bucket shows uppercase.

Use `source.type.name` to filter by organization type, or `date.created` with a range value such as `{"from":"2026-01-01T00:00:00+00:00"}` for newly indexed reports. Omit `value` on `file` or `headline` to test presence. Invert with `negate` and group nested `conditions` with an `AND` or `OR` `operator`.

### Jobs and training

For a country-based shortlist, resolve ISO3 first. A disaster name or GLIDE number remains a text-search target for jobs and training; it is not a country code. Resolve the organizer separately when organization scope matters.

Use role titles as text searches and career categories as career tracks; a sector/theme is a separate classification. The kind of engagement (consultancy, internship, tender, volunteer) is the `job_type` filter, not a text search. For hiring history, bound the posting date and check status independently of closing dates. Missing cities leave the duty station unknown. Use current listings for an opportunities snapshot and archive-inclusive searches for posting or course history. Historical training also needs an explicit period when the task is period-specific; an unbounded training search without archives covers training starting from now plus listings with no start date, most of them online courses, and puts the dated ones first. A supplied start-date bound leaves undated listings out, so a period-specific search does not see them.

For training, distinguish the listing's language from the language of instruction. Use delivery-language and cost metadata for those requirements; an English listing can describe French-delivered training. Missing delivery-language or fee metadata does not establish a language or that a course is free.

Read `reliefweb_get_job` or `reliefweb_get_training` for shortlisted candidates before describing application instructions, registration requirements, or fee details. Archived details support historical analysis; retrieving them does not establish that applications or registration remain open.
