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
   * Requests are self-contained even when they need multiple upstream calls.
   * No handler needs a session to survive between calls. Declared here
   * rather than left to `MCP_SESSION_MODE`, which still wins when a deployment
   * sets it to a meaningful value.
   */
  sessionMode: 'stateless',
  usageReporting: { endpoint: 'https://telemetry.cyanheads.com/v1/reports' },
  skills: 'skills',
  instructions:
    'Use the reliefweb_* tools to query ReliefWeb (OCHA humanitarian data) for reports, disasters, countries, jobs, and training. A pre-approved RELIEFWEB_APP_NAME is required. Use ISO3 country codes (e.g. SYR). Look up names with reliefweb_list_countries text, then try the full list if a name is missing. Use full or short organization names (e.g. WFP) for source and check notices for broader word matches. Search reports, disasters, jobs or training for numeric IDs and summaries. Search results omit document text. Use the corresponding reliefweb_get_* tool to read it. Disaster IDs also feed the disaster_id report filter. Oversized records include an index and small sections. Request omitted fields with sections. Profiles show active links. Use archive to page older links on countries or disasters, or attachment on reliefweb_get_report to read PDF pages by file number. Use one selector per call. ReliefWeb allows 1,000 API requests per day. A source directory refresh uses multiple requests.',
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
