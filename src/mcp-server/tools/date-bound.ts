/**
 * @fileoverview Calendar bounds shared by ReliefWeb searches.
 * @module mcp-server/tools/date-bound
 */
import { z } from '@cyanheads/mcp-ts-core';
import {
  DATE_BOUND_FORMAT_MESSAGE,
  DATE_BOUND_PATTERN,
  InvalidDateBoundError,
  resolveDateBound,
} from '@/services/reliefweb/date-utils.js';

/** Accept empty form inputs while keeping the date pattern visible to clients. */
export const dateBound = z
  .union([
    z.string().trim().length(0).describe('Leave blank to omit this bound.'),
    z
      .string()
      .trim()
      .regex(DATE_BOUND_PATTERN, DATE_BOUND_FORMAT_MESSAGE)
      .describe(
        'Calendar date (2024-01-15) or full ISO 8601 datetime (2024-01-15T00:00:00+00:00).',
      ),
  ])
  .optional();

/** Name the offending input before any network request. */
export function resolveBound(
  value: string | undefined,
  field: `${string}_${'from' | 'to'}`,
  fail: (message: string) => Error,
) {
  try {
    return resolveDateBound(value, field.endsWith('_to') ? 'to' : 'from');
  } catch (error) {
    if (error instanceof InvalidDateBoundError)
      throw fail(`Invalid ${field} value "${error.value}". ${DATE_BOUND_FORMAT_MESSAGE}`);
    throw error;
  }
}
