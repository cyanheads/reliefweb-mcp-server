/**
 * @fileoverview Normalization shared across text searches and optional taxonomy inputs.
 * @module mcp-server/tools/search-input
 */
import { z } from '@cyanheads/mcp-ts-core';
import { resolveVocabulary } from '@/services/reliefweb/vocabularies.js';

/** Keep the enum visible to clients while accepting alternate whole-name spellings. */
export function optionalVocabulary<const T extends readonly string[]>(values: T) {
  return z.preprocess((value) => {
    if (typeof value !== 'string') return value;
    const result = resolveVocabulary(value, values);
    return result.unmatched.length ? value : result.value;
  }, z.enum(values).optional());
}

/** Only replace matching delimiters. A low German opener takes precedence over a new high opener. */
export function normalizePhrases(text: string | undefined): string | undefined {
  if (!text || !/[“„‟«»]/.test(text)) return text;
  const chars = text.split('');
  let opener = -1;
  for (let i = 0; i < chars.length; i++) {
    const mark = chars[i];
    const start = chars[opener];
    if (
      (mark === '”' && (start === '“' || start === '‟' || start === '„')) ||
      (mark === '“' && start === '„') ||
      (mark === '»' && start === '«') ||
      (mark === '«' && start === '»')
    ) {
      if (text.slice(opener + 1, i).trim()) {
        chars[opener] = '"';
        chars[i] = '"';
      }
      opener = -1;
    } else if (mark === '“' || mark === '„' || mark === '‟' || mark === '«') opener = i;
    else if (mark === '»') opener = i === 0 || !/[\p{L}\p{N}]/u.test(text.charAt(i - 1)) ? i : -1;
    else if (mark === '”') opener = -1;
  }
  return chars.join('');
}
