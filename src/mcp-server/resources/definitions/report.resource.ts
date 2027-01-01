/**
 * @fileoverview ReliefWeb report resource — full report record by numeric ID.
 * @module mcp-server/resources/definitions/report
 */

import { resource, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { parseResourceId } from '@/mcp-server/resources/resource-ids.js';
import { getReliefWebService } from '@/services/reliefweb/reliefweb-service.js';

export const reportResource = resource('reliefweb://reports/{id}', {
  name: 'reliefweb-report',
  title: 'ReliefWeb Report',
  description:
    'Full report record by ReliefWeb numeric ID, including available body text, original publication reference, ordered file metadata and URLs, linked disasters and uppercase country ISO3 codes. This resource always returns the whole record without downloading files. Use reliefweb_get_report to select sections or read pages of an attached PDF.',
  mimeType: 'application/json',
  params: z.object({
    id: z
      .string()
      .describe('ReliefWeb numeric report ID — digits only, exactly as search returned it.'),
  }),

  errors: [
    {
      reason: 'not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'No ReliefWeb report matched the requested ID.',
      recovery: 'Verify the ID with reliefweb_search_reports and try again.',
    },
    {
      reason: 'upstream_error',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The ReliefWeb API was unreachable, timed out, or returned an error or malformed response.',
      recovery:
        'Wait and retry after the indicated delay. If ReliefWeb reports an unapproved appname or exhausted quota, resolve that first.',
      thrownBy: 'service',
    },
  ],

  async handler(params, ctx) {
    const id = parseResourceId(params.id, 'report');
    ctx.log.debug('reliefweb://reports/{id}', { id });
    const report = await getReliefWebService().getReport(id, ctx);
    if (!report) {
      throw ctx.fail(
        'not_found',
        `No report found with ID ${id}. Verify the ID from reliefweb_search_reports.`,
        { id },
      );
    }
    return report;
  },
});
