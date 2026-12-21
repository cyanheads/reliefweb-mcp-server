#!/usr/bin/env node
/**
 * @fileoverview reliefweb-mcp-server MCP server entry point.
 * @module index
 */

import { createApp } from '@cyanheads/mcp-ts-core';
// Prompts
import { reliefwebCrisisBriefing } from './mcp-server/prompts/definitions/crisis-briefing.prompt.js';
// Resources
import { countryResource } from './mcp-server/resources/definitions/country.resource.js';
import { disasterResource } from './mcp-server/resources/definitions/disaster.resource.js';
import { reportResource } from './mcp-server/resources/definitions/report.resource.js';
// Tools
import { reliefwebGetCountry } from './mcp-server/tools/definitions/get-country.tool.js';
import { reliefwebGetDisaster } from './mcp-server/tools/definitions/get-disaster.tool.js';
import { reliefwebGetJob } from './mcp-server/tools/definitions/get-job.tool.js';
import { reliefwebGetReport } from './mcp-server/tools/definitions/get-report.tool.js';
import { reliefwebGetTraining } from './mcp-server/tools/definitions/get-training.tool.js';
import { reliefwebListCountries } from './mcp-server/tools/definitions/list-countries.tool.js';
import { reliefwebListSources } from './mcp-server/tools/definitions/list-sources.tool.js';
import { reliefwebSearchDisasters } from './mcp-server/tools/definitions/search-disasters.tool.js';
import { reliefwebSearchJobs } from './mcp-server/tools/definitions/search-jobs.tool.js';
import { reliefwebSearchReports } from './mcp-server/tools/definitions/search-reports.tool.js';
import { reliefwebSearchTraining } from './mcp-server/tools/definitions/search-training.tool.js';
import { initReliefWebService } from './services/reliefweb/reliefweb-service.js';

await createApp({
  name: 'reliefweb-mcp-server',
  title: 'reliefweb-mcp-server',
  /**
   * Every handler is one round trip to the ReliefWeb API — nothing gates on
   * `ctx.requestInput`, so no session has to survive between calls. Declared here
   * rather than left to `MCP_SESSION_MODE`, which still wins when a deployment
   * sets it to a meaningful value.
   */
  sessionMode: 'stateless',
  usageReporting: { endpoint: 'https://telemetry.cyanheads.com/v1/reports' },
  skills: 'skills',
  instructions:
    "Use the reliefweb_* tools to query ReliefWeb (OCHA humanitarian data) for reports, disasters, countries, jobs, and training. A pre-approved RELIEFWEB_APP_NAME is required. Countries use ISO3 codes (e.g. SYR): reliefweb_list_countries with text looks one up by country name (e.g. Syria), and the full listing covers a name text misses. Everything else uses numeric IDs, and organizations use a shortname (e.g. WFP). Workflow: the reliefweb_search_* tools return summaries with the document text excluded, then the matching reliefweb_get_* tool fetches one record in full — reports, disasters, jobs, and training each have one; a disaster ID also feeds the disaster_id report filter. Every reliefweb_get_* tool returns a section outline instead of the record when it exceeds the response budget: re-call the same tool with sections to pull named sections. Country and disaster profiles carry only each curated link list's active entries; re-call with archive to page a list's archived ones — sections and archive are alternative modes and cannot be combined. Quota: 1,000 calls/day.",
  tools: [
    reliefwebSearchReports,
    reliefwebGetReport,
    reliefwebSearchDisasters,
    reliefwebGetDisaster,
    reliefwebGetCountry,
    reliefwebListCountries,
    reliefwebSearchJobs,
    reliefwebGetJob,
    reliefwebSearchTraining,
    reliefwebGetTraining,
    reliefwebListSources,
  ],
  resources: [reportResource, disasterResource, countryResource],
  prompts: [reliefwebCrisisBriefing],
  setup(core) {
    initReliefWebService(core.config, core.storage);
  },
});
