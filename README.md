<div align="center">
  <h1>@cyanheads/reliefweb-mcp-server</h1>
  <p><b>Search ReliefWeb humanitarian reports, disasters, jobs, training, and country profiles via MCP. STDIO or Streamable HTTP.</b>
  <div>11 Tools • 3 Resources • 1 Prompt • 1 Skill</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.5.0-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/reliefweb-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.6.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/@cyanheads/reliefweb-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/reliefweb-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.5.0-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/reliefweb-mcp-server/releases/latest/download/reliefweb-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22reliefweb-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Freliefweb-mcp-server%22%5D%2C%22env%22%3A%7B%22RELIEFWEB_APP_NAME%22%3A%22your-app-name%22%7D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

<div align="center">

**Public Hosted Server:** [https://reliefweb.caseyjhand.com/mcp](https://reliefweb.caseyjhand.com/mcp)

</div>

---

## Overview

Humanitarian reports, disasters, jobs, training, and country profiles from ReliefWeb, OCHA's information hub for crisis response. Search and read across every ReliefWeb content type.

### Tools

| Tool | Description |
|:---|:---|
| `reliefweb_search_reports` | Search humanitarian reports with filtering by country, disaster, format, theme, language, source, and date |
| `reliefweb_get_report` | Read a report, inspect its files or extract text from selected PDF pages |
| `reliefweb_search_disasters` | Search by type, country, status, main or related GLIDE number, event date and index date |
| `reliefweb_get_disaster` | Fetch a disaster record with profile, key content links, appeals, and response plans |
| `reliefweb_get_country` | Look up a country’s status, appeals and curated links by ISO3 code |
| `reliefweb_list_countries` | List countries tracked by ReliefWeb, looked up by name or filtered to active humanitarian situations |
| `reliefweb_search_jobs` | Search humanitarian job listings by country, organization, job type, career category, theme, experience level and posting date |
| `reliefweb_get_job` | Fetch a job posting by numeric ID with the full vacancy description and application instructions |
| `reliefweb_search_training` | Search training by format, country, career category, cost, listing or delivery language, and date — upcoming starts and undated listings by default |
| `reliefweb_get_training` | Fetch a training listing by numeric ID with the full description, registration instructions, and cost detail |
| `reliefweb_list_sources` | Browse contributing organizations by name and type, including archived sources on request |

### Resources

| Resource | Description |
|:---|:---|
| `reliefweb://reports/{id}` | Full report record by numeric ID — metadata, body text, publisher reference, files, and linked disasters. The ID segment must be digits only |
| `reliefweb://disasters/{id}` | Disaster record by numeric ID — type, status, GLIDE, description, and active curated links with their report IDs. The ID segment must be digits only |
| `reliefweb://countries/{iso3}` | Country profile by ISO3 code — status and active curated links with their report IDs |

### Prompts

| Prompt | Description |
|:---|:---|
| `reliefweb_crisis_briefing` | Generate a structured humanitarian briefing for a country or disaster |

## Capability reference

Searches and lists accept `query` as an alias for `text`. Disaster search accepts `type` for `disaster_type`. Each numeric detail tool accepts its own qualified ID (`report_id`, `disaster_id`, `job_id` or `training_id`) in place of `id`. Send one spelling per call. On report searches, `disaster_id` filters reports linked to that disaster.

Search and list pages default to 10 records (100 for countries), profile archives to 25 entries, PDF reads to 10 pages and facets to 10 buckets each. The maximum is 1,000 records per page, 100 archive entries, 100 PDF pages or 100 buckets per facet. Larger integers clamp with a notice showing the requested and applied values. Set `RELIEFWEB_CLAMP_LIMITS=false` to reject them. Zero, negative and fractional limits are always rejected.

All four searches match every word in `text` by default. Quote a phrase with straight or paired typographic double quotes, widen with `OR`, or exclude a word with `-word`. Use `facets` to count **all** matching records alongside one page. Date buckets run newest first. If `more` is true, narrow the date range to see older intervals.

On reports, jobs and training, `source` resolves full names and short names against the directory, including archived organizations. A shared name matches all its source IDs. Use the full name to distinguish organizations that share a short name. For example, `Associated Press` and `Advocacy Project` both use `AP`. The whole value is checked first, so `ICDDR,B` names one organization. When every part resolves, `OCHA,WFP` requires both. A notice identifies broader word searches when a name cannot be resolved or the directory is unavailable.

The detail tools return whole records up to 24,000 serialized bytes. An oversized record includes a complete index and the smallest whole sections that fit. `outlineNotice` names the rest. Send `sections` to read selected fields in full with the record identity.

### `reliefweb_search_reports` <sub>tool</sub>

- Filter by country (ISO3), disaster ID, format, theme, language and source. Use `en`, `fr`, `es`, `ar`, `ru`, `ot` (Other) or their English names. The same choices apply to training
- `country` takes one or more ISO3 codes in any case, separated by commas or spaces; several codes match reports tagged with every listed country. A name or two-letter code is rejected with a pointer to `reliefweb_list_countries` `text`
- `theme` resolves to a canonical ReliefWeb theme and filters whole theme tags: the theme name, an abbreviation (`WASH`, `CCCM`, `NFI`), or a word found in only one theme name (`Protection`). Comma-separated themes must all be present. A word shared by several themes (`Food`) or a phrase mixing them (`Food Security`) is rejected with the valid list
- `originUrl` carries the publisher reference when supplied. Reports can also include linked `disasters` (`id`, `name`, optional `glide`) and uppercase `primaryCountryIso3` / `countryIso3s`
- Date range filtering on source publication date (`date_from`/`date_to`) — a bare `2024-01-15` works alongside full ISO 8601
- Format is a closed set: `News and Press Release`, `Situation Report`, `Map`, `Infographic`, `Analysis`, `Other`, `Assessment`, `Manual and Guideline`, `Appeal`, `UN Document`, `Evaluation and Lessons Learned` — matched ignoring case, spacing, and punctuation; anything else is rejected with the list
- A raw `filter` combines with named filters using AND. For example, `{"field":"disaster_type.name.exact","value":"Epidemic"}` selects that hazard across disasters
- Optional `facets` break down all matching reports by source, organization type, country, primary country, format, theme, disaster type or publication date. Each field can appear once.
- Pagination via `offset`/`limit`, up to 1,000 per call (default 10)
- `include_archived` has no effect — reports carry no archived class, so every report is already in scope

To compare the top two sources with yearly report counts for one disaster, request a single row and both breakdowns.

```json
{
  "disaster_id": 52324,
  "limit": 1,
  "facets": [
    { "field": "source.shortname", "limit": 2 },
    { "field": "date.original", "interval": "year" }
  ]
}
```

Each field in `facets` returns `buckets` with a value and count, `missing` for reports without the field and `more` for additional buckets. Omitted measurements are unknown. Only `date.original` takes an interval (`year` by default or `month`).

Report facet fields also work in `filter`. Plain names match words. Use `theme.name.exact` or `disaster_type.name.exact` for whole tags. Exact short names are case-sensitive. Supply lowercase codes for `country.iso3.exact` and `primary_country.iso3.exact`, even though buckets display uppercase codes.

| Raw field | What it selects |
|:---|:---|
| `source.shortname.exact`, `source.type.name` | A source such as `WFP`, or an organization type such as `Government` |
| `primary_country.iso3.exact` | Reports mainly about the specified country |
| `date.created` | Reports indexed within a range such as `{"from":"2026-01-01T00:00:00+00:00"}` |
| `headline`, `file` | A headline or attachment, respectively, when `value` is omitted |

Supply a field and `value` for a match, or omit `value` to test presence. Use `negate: true` to invert a condition. Group nested `conditions` with `operator` set to `AND` or `OR`.

---

### `reliefweb_get_report` <sub>tool</sub>

- Use the report ID from search to read the Markdown body when present, `originUrl`, and `files` in report order. File entries can include the URL, filename, description, page count, byte size and media type. `fileUrls` remains available separately
- Request `sections: ["body"]` for the full body or `sections: ["files"]` to choose a volume. For a PDF up to 50 MB, pass `attachment` instead of `sections`. Only an attachment request downloads the file
- For example, `{"id":4146400,"attachment":{"file":1,"page":1,"limit":10}}` reads pages 1–10 of file 1. Follow `attachment.nextPage` with the same report and file. Page numbers start at 1. A page flagged `noExtractableText` may still contain visual information
- Returns structured `not_found` when the ID doesn't exist

---

### `reliefweb_search_disasters` <sub>tool</sub>

- Filtering by disaster type, country (one or more ISO3 codes, as on reports), status, and GLIDE number for cross-system correlation
- A complete `disaster_type` matches a whole tag regardless of case, spacing or punctuation. `Flood` excludes disasters tagged only `Flash Flood`. Broad terms still search across tags, so `Cyclone` finds both cyclone types. Unknown types such as `Hurricane` are rejected.
- Each disaster carries uppercase `primaryCountryIso3` / `countryIso3s`
- Use `event_from` and `event_to` for when a disaster happened, `date_from` and `date_to` for when ReliefWeb indexed it. The ranges can be combined. Sort by `date.event:desc` for the most recent events
- A complete GLIDE number can match a related event. Check `glide` and `relatedGlides` on the result. Facets cover type, primary type, country, status and event year or month
- Status is a closed set: `alert`, `ongoing`, `past`, `alert-archive`; comma-separate for multiple, matched ignoring case, spacing, and punctuation
- `alert-archive` is reachable only with `include_archived=true` — the default preset hides it
- Pagination via `offset`/`limit`, up to 1,000 per call (default 10)
- Returns IDs for `reliefweb_get_disaster` and as the `disaster_id` filter in `reliefweb_search_reports`

---

### `reliefweb_get_disaster` <sub>tool</sub>

- Full description, profile overview, affected countries (names and uppercase ISO3 codes), and GLIDE number
- When the overview equals the description (`profileOverviewSameAsDescription`) or is its exact prefix (`profileOverviewInDescription`), the default response omits `profileOverview`. Read `description` or request `sections: ["profileOverview"]` for the exact stored text
- Curated-link entries, active and archived, carry a `reportId` when the link is a ReliefWeb node link (`https://reliefweb.int/node/<id>`, with or without `/edit`), parsed from the URL and not verified — pass it to `reliefweb_get_report`
- Retrieves archived disaster records as well as current ones
- Three curated lists — `keyContent`, `appealsResponsePlans`, `usefulLinks` — each returns only its currently-active entries; archived entries page via `archive: { list: <name> }`
- Major disasters run to tens of KB; over the response budget the record becomes a section outline, and `sections: ["description"]` or `["profileOverview"]` pulls one narrative at a time
- `sections` and `archive` are alternative modes — a call supplying both is rejected
- Returns structured `not_found` when the ID doesn't exist

---

### `reliefweb_get_country` <sub>tool</sub>

- Status and curated links when available. For a written summary use `reliefweb_search_reports` with the country code and `format: "Situation Report"`
- Three curated lists — `keyContent`, `appealsResponsePlans`, `usefulLinks` — each returns only its currently-active entries; archived entries (thousands deep for a long-running crisis) page via `archive: { list: <name> }`
- `sections` and `archive` are alternative modes — a call supplying both is rejected
- Carries the same section-outline behavior as the other detail tools, though an active-only profile is small enough that it rarely reaches the budget
- `iso3` is exactly three letters in any case, returned uppercase; look a code up by country name with `reliefweb_list_countries` `text`
- Curated-link entries, active and archived, carry a `reportId` when the link is a ReliefWeb node link (`https://reliefweb.int/node/<id>`, with or without `/edit`), parsed from the URL and not verified
- Returns structured `not_found` for an unknown ISO3 code

---

### `reliefweb_list_countries` <sub>tool</sub>

- `text` looks a country up by name: it matches whole words of the country name and short name, ignoring case and accents, and every word must match (`Syria` returns `SYR`; `Congo` returns `COD` and `COG`; `Ivory Coast` matches nothing). When it misses, list without `text` and read the full listing
- Optional `crisis_only=true` to limit to active humanitarian situations (status ongoing)
- Returns uppercase ISO3 codes, status, and canonical URLs — use ISO3 with `reliefweb_get_country` and the `country` filter of the search tools
- The `text` lookup is echoed as `effectiveQuery`; a no-match notice says no country name or short name matched
- Pagination up to 1,000 entries per call (default 100)

---

### `reliefweb_search_jobs` <sub>tool</sub>

- Filter by country (one or more ISO3 codes), organization, job type, career category, theme and experience level. A whole number of years selects the corresponding level, so `7` matches `5-9 years`. Comma-separated levels match any listed level
- `job_type` is `Job`, `Consultancy`, `Internship`, `Tender/RFPs/EOIs`, or `Volunteer Opportunity`; a word found in only one type (`Tender`, `Volunteer`) also resolves, and comma-separated types match any of them
- `career_category` and `theme` resolve to canonical ReliefWeb names and filter whole tags — the name, an abbreviation (`ICT`, `M&E`, `HR`; `WASH`, `CCCM`, `NFI`), or a word found in only one name (`Logistics`, `Protection`). Comma-separated values must all be present; a word shared by several names is rejected with the valid list
- Returns current open postings by default; `include_archived=true` reaches the closed archive, far larger than the open set
- `date_from` and `date_to` bound posting dates. Facets cover employer, organization type, country, job type, career category, experience, theme and posting year, month or week
- Rows and job details include status and cities when supplied. Many recent postings omit the city
- Sortable by newest posting (`date.created:desc`, default) or soonest closing (`date.closing:asc`)
- Pagination via `offset`/`limit`, up to 1,000 per call (default 10)
- Each posting carries uppercase `countryIso3s` beside the country names
- Returns IDs for `reliefweb_get_job`

---

### `reliefweb_get_job` <sub>tool</sub>

- Full vacancy description and application instructions — neither is in search results
- Posting status, indexed / closing / last-modified dates, hiring organization, countries, career category, experience level, and job type
- Both canonical URLs (the readable alias and the node URL)
- Reaches expired postings as well as open ones
- Over the response budget, returns a section outline; `sections: ["howToApply"]` pulls the instructions without the whole description
- Returns structured `not_found` pointing back at `reliefweb_search_jobs`

---

### `reliefweb_search_training` <sub>tool</sub>

- Filtering by country (one or more ISO3 codes), source, format (`on-site` or `online`), career category (resolved and matched as on jobs), and cost (`free` or `fee-based`)
- `language` filters the listing language; `training_language` filters delivery language; both are case-insensitive. Summaries include cost and delivery languages when supplied by the organizer
- Date range filtering on training start date (`date_start_from`/`date_start_to`) — a bare `2024-06-01` works alongside full ISO 8601
- With neither date bound, covers training starting from now plus listings with no start date (most online courses have none); `appliedFilters.undatedIncluded` is `true` then. A supplied bound, historical or not, is a plain window that leaves undated listings out
- `include_archived=true` reaches concluded listings and drops that default scope, so an otherwise unbounded search reaches the whole record, dated or not
- Ordered by `date.start:asc, date.created:desc` by default (distinct from report date fields): dated listings first, soonest-starting, then undated ones, newest-posted; a supplied `sort` is the only key
- Each listing carries uppercase `countryIso3s` beside the country names
- Search rows include status and cities when supplied. Facets cover source, organization type, country, format, cost, type, career category, theme, delivery language and start year or month
- Returns IDs for `reliefweb_get_training`

---

### `reliefweb_get_training` <sub>tool</sub>

- Full description and registration instructions — neither is in search results
- Cost class, the organizer's fee detail, and the organizer's own event URL
- Listing status, start / end / registration / indexed dates, host cities, format, type, listing and delivery languages, organizing source, and both canonical URLs
- Reaches concluded listings as well as current ones
- Over the response budget, returns a section outline; `sections: ["cost", "feeInformation", "howToRegister"]` pulls just the practicalities
- Returns structured `not_found` pointing back at `reliefweb_search_training`

---

### `reliefweb_list_sources` <sub>tool</sub>

- Optional filtering by name text or organization `type`: `Government`, `International Organization`, `Non-governmental Organization`, `Academic and Research Institution`, `Media`, `Red Cross/Red Crescent Movement`, `Other`
- Returns short names, status, types, organization URLs and homepage URLs when available. The default includes active and inactive organizations. `include_archived=true` also reaches archived ones. Check `appliedFilters` for the directory scope and page
- Pagination via `offset`/`limit`, up to 1,000 per call (default 10)
- Pass the full name or `shortname` as `source` in `reliefweb_search_reports`, `reliefweb_search_jobs` and `reliefweb_search_training`. Prefer the full name when the short name is shared

---

### `reliefweb://reports/{id}` <sub>resource</sub>

- Full report record as `application/json` — metadata, body text, `originUrl`, `files`, `fileUrls`, linked `disasters`, and uppercase country ISO3 codes
- `id` must be digits only, exactly as search returned it
- Always returns the whole record — no section selector; use `reliefweb_get_report` for an oversized report

---

### `reliefweb://disasters/{id}` <sub>resource</sub>

- Disaster record as `application/json` — type, status, GLIDE, description, affected countries with uppercase ISO3 codes, and curated content links with the report IDs their URLs name
- An overview that equals the description (`profileOverviewSameAsDescription`) or starts it (`profileOverviewInDescription`) appears only in `description`. Use the disaster tool for the original overview
- `id` must be digits only, exactly as search returned it
- Always returns the whole record — no section selector; use `reliefweb_get_disaster` for an oversized disaster or to page an archive

---

### `reliefweb://countries/{iso3}` <sub>resource</sub>

- Country profile as `application/json` — uppercase ISO3 code, situation status and the active entries of each curated link list, with the report IDs their URLs name
- `iso3` is a 3-letter ISO 3166-1 alpha-3 code, any case
- Always returns the whole profile — no section selector; use `reliefweb_get_country` for an oversized profile or to page a list's archived entries

---

### `reliefweb_crisis_briefing` <sub>prompt</sub>

- Arguments: `country_or_disaster` required (name, ISO3 code, or GLIDE number); `focus` optional — `situation`, `jobs`, or `full` (default)
- Returns one user message instructing the agent to gather data with the ReliefWeb tools, then synthesize a briefing citing report titles and dates
- Resolves country names to ISO3 codes before filtered calls, with `reliefweb_list_countries` `text` first and the full listing as the fallback; keeps disaster-name and GLIDE searches separate

### `reliefweb-guide` <sub>skill</sub>

The bundled [guide](./skills/reliefweb-guide/SKILL.md) covers country/disaster research, opportunity evaluation, and checks before claiming that historical material is absent. MCP clients can discover and read it as a skill resource.

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

ReliefWeb-specific:

- Full coverage of all six ReliefWeb content types: reports, disasters, countries, jobs, training, and sources
- Compound filter builder supporting nested AND/OR conditions for the ReliefWeb API v2
- Vocabulary matching for report `format`, disaster `status`, training `cost`, job `job_type`, and `theme` / `career_category` normalizes case, spacing, and punctuation instead of requiring exact ReliefWeb spelling; `theme` and `career_category` also take standard abbreviations, those two and `job_type` take a word found in only one name, and anything ambiguous is rejected with the valid list
- Country filters take ISO3 codes only; names and two-letter codes are rejected at the schema with a pointer to the `reliefweb_list_countries` name lookup
- Date bounds reject impossible calendar dates and times locally; valid end-of-day `24:00` resolves to the next midnight
- `RELIEFWEB_APP_NAME` validated at startup — required by the API since November 2025
- 1,000 API requests per day. Source lookup can use multiple requests when refreshing its cached directory

Agent-friendly output:

- Body text excluded from search results by design — agents fetch it explicitly with the matching `reliefweb_get_*` tool to control context budget
- Oversized records include an index and small sections. `sections` retrieves omitted fields in full
- Curated-profile archives are paged rather than dropped, with honest totals and a next offset while more remain
- Missing records return `not_found`. API failures return `upstream_error` with recovery guidance. Requests allow 20 seconds per attempt within a shared 45-second deadline

## Getting started

Connect to the public hosted server with Claude Code:

```sh
claude mcp add --transport http reliefweb-mcp-server https://reliefweb.caseyjhand.com/mcp
```

Or run locally with your own pre-approved ReliefWeb appname:

```sh
claude mcp add reliefweb-mcp-server -e RELIEFWEB_APP_NAME=your-app-name -- npx -y @cyanheads/reliefweb-mcp-server
```

For other MCP clients, add this to your MCP client configuration file:

```json
{
  "mcpServers": {
    "reliefweb-mcp-server": {
      "command": "npx",
      "args": ["-y", "@cyanheads/reliefweb-mcp-server"],
      "env": {
        "RELIEFWEB_APP_NAME": "your-app-name"
      }
    }
  }
}
```

Register an appname at [ReliefWeb API](https://reliefweb.int/help/api). For Docker or a source build, see [Running the server](#running-the-server).

## Configuration

| Variable | Description | Default |
|:---|:---|:---|
| `RELIEFWEB_APP_NAME` | **Required.** Pre-approved appname for the ReliefWeb API v2. Register at reliefweb.int/help/api. | — |
| `RELIEFWEB_CLAMP_LIMITS` | Clamp search, archive, facet and PDF page limits with a notice. `false` enforces the maxima at validation. | `true` |
| `MCP_TRANSPORT_TYPE` | Transport: `stdio` or `http` | `stdio` |
| `MCP_HTTP_PORT` | HTTP server port | `3010` |
| `MCP_HTTP_ENDPOINT_PATH` | HTTP endpoint path where the MCP server is mounted | `/mcp` |
| `MCP_PUBLIC_URL` | Public origin override for TLS-terminating reverse-proxy deployments | none |
| `MCP_AUTH_MODE` | Authentication: `none`, `jwt`, or `oauth` | `none` |
| `MCP_SESSION_MODE` | HTTP session handling: `stateless`, `stateful`, or `auto` (which resolves to `stateful`). The server declares `stateless` in `src/index.ts` — no handler needs a session — so set this only to override. | `stateless` |
| `MCP_LOG_LEVEL` | Log level (`debug`, `info`, `warning`, `error`, etc.) | `info` |
| `MCP_GC_PRESSURE_INTERVAL_MS` | Opt-in Bun-only forced-GC pressure loop (ms). Try `60000` if heap growth is observed under sustained HTTP load. | `0` (disabled) |
| `LOGS_DIR` | Directory for log files (Node.js only). | `<project-root>/logs` |
| `STORAGE_PROVIDER_TYPE` | Storage backend: `in-memory`, `filesystem`, `supabase`, `cloudflare-kv/r2/d1` | `in-memory` |
| `OTEL_ENABLED` | Enable OpenTelemetry | `false` |
| `MCP_USAGE_REPORTING` | **Off unless set to `true`.** Opt in to a daily summary of tool-call counts, failure types, and latency, sent to the server's author. Never includes argument values, results, or error messages. Respects `DO_NOT_TRACK`. See [Usage reports](#usage-reports). | unset (off) |

See [`.env.example`](./.env.example) for the full list of optional overrides.

### Usage reports

Usage reports (telemetry) are **off by default**. Nothing is sent unless you set `MCP_USAGE_REPORTING=true`, and `DO_NOT_TRACK` is respected: any value other than `0`, `false`, `no`, or `off` keeps reports off.

When on, the server sends a summary to `https://telemetry.cyanheads.com/v1/reports` once a day and at shutdown: tool-call counts, failure types, latency, the server and runtime versions, OS, and CPU architecture. It identifies the install only by a keyed hash of a random ID and never includes argument values, results, error messages, environment values, or hostnames. Set `MCP_USAGE_REPORTING_ENDPOINT` to use your own receiver. [Full report format](https://github.com/cyanheads/mcp-ts-core/blob/main/framework-skills/api-telemetry/SKILL.md#usage-reports).

## Running the server

### Local development

Requires [Bun v1.5.0](https://bun.sh/) or higher (or Node.js v24+ for the built server).

```sh
git clone https://github.com/cyanheads/reliefweb-mcp-server.git
cd reliefweb-mcp-server && bun install
cp .env.example .env   # set RELIEFWEB_APP_NAME
```

- **Build and run the production version**:

  ```sh
  # One-time build
  bun run rebuild

  # Run the built server
  bun run start:http
  # or
  bun run start:stdio
  ```

- **Run checks and tests**:
  ```sh
  bun run devcheck  # Lints, formats, type-checks, and more
  bun run test      # Runs the test suite
  ```

### Docker

```sh
docker run --rm -e RELIEFWEB_APP_NAME=your-app-name -p 3010:3010 ghcr.io/cyanheads/reliefweb-mcp-server:latest
```

The image defaults to HTTP transport, stateless session mode, and logs to `/var/log/reliefweb-mcp-server`. For stdio, use `docker run -i --rm -e MCP_TRANSPORT_TYPE=stdio -e RELIEFWEB_APP_NAME=your-app-name ghcr.io/cyanheads/reliefweb-mcp-server:latest`. Build locally with `docker build -t reliefweb-mcp-server .`; OpenTelemetry peers are installed by default — add `--build-arg OTEL_ENABLED=false` to omit them.

## Project structure

| Directory | Purpose |
|:---|:---|
| `src/mcp-server/tools` | Tool definitions (`*.tool.ts`). Eleven tools across reports, disasters, countries, jobs, training, and sources, plus the shared pagination, section-outline, and profile-archive helpers. |
| `src/mcp-server/resources` | Resource definitions. Report, disaster, and country resources. |
| `src/mcp-server/prompts` | Prompt definitions. Crisis briefing prompt. |
| `src/services/reliefweb` | ReliefWeb API service layer — HTTP client, filter builder, and response normalizers for all six content types. |
| `src/config` | Server-specific environment variable parsing and validation with Zod. |
| `skills/` | Published agent guidance, also served as MCP skill resources. |
| `tests/` | Unit and integration tests, mirroring the `src/` structure. |

## Development guide

See [`CLAUDE.md`](./CLAUDE.md) for development guidelines and architectural rules. The short version:

- Handlers throw, framework catches — no `try/catch` in tool logic
- Use `ctx.log` for logging, `ctx.state` for storage
- Register new tools and resources in the `createApp()` arrays
- Wrap external API calls: validate raw → normalize to domain type → return output schema; never fabricate missing fields

## Contributing

Issues are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## License

Apache-2.0 — see [LICENSE](LICENSE) for details.
