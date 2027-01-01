/**
 * @fileoverview ReliefWeb disaster resource — disaster record by numeric ID.
 * @module mcp-server/resources/definitions/disaster
 */

import { resource, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { parseResourceId } from '@/mcp-server/resources/resource-ids.js';
import { getReliefWebService } from '@/services/reliefweb/reliefweb-service.js';

export const disasterResource = resource('reliefweb://disasters/{id}', {
  name: 'reliefweb-disaster',
  title: 'ReliefWeb Disaster',
  description:
    'Disaster record by ReliefWeb numeric ID — type, status, affected countries with uppercase ISO3 codes, primary and related GLIDE numbers, description, profile overview, and curated content links with the report IDs their URLs name. An overview that equals the description (profileOverviewSameAsDescription) or starts it (profileOverviewInDescription) appears only in description. Request profileOverview through reliefweb_get_disaster for the original. Always returns the whole record, however large: a resource read has no way to name sections, so reliefweb_get_disaster is the path for an oversized disaster — it answers with a section outline and takes a sections selector.',
  mimeType: 'application/json',
  params: z.object({
    id: z
      .string()
      .describe('ReliefWeb numeric disaster ID — digits only, exactly as search returned it.'),
  }),

  errors: [
    {
      reason: 'not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'No ReliefWeb disaster matched the requested ID.',
      recovery: 'Verify the ID with reliefweb_search_disasters and try again.',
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
    const id = parseResourceId(params.id, 'disaster');
    ctx.log.debug('reliefweb://disasters/{id}', { id });
    const disaster = await getReliefWebService().getDisaster(id, ctx);
    if (!disaster) {
      throw ctx.fail(
        'not_found',
        `No disaster found with ID ${id}. Verify the ID from reliefweb_search_disasters.`,
        { id },
      );
    }
    return disaster;
  },
});
