/**
 * @fileoverview Whole-section packing at the serialized byte boundary.
 * @module tests/tools/document-sections.test
 */

import { describe, expect, it } from 'vitest';
import { documentOrOutline } from '@/mcp-server/tools/document-sections.js';

describe('documentOrOutline', () => {
  it('keeps an exact fit whole and accounts for multibyte text and the response envelope', () => {
    const body = '日'.repeat(7_989);
    const exact = documentOrOutline({ id: 7, body: `${body}a` }, undefined, ['id']);
    expect(Buffer.byteLength(JSON.stringify(exact))).toBe(24_000);
    expect(exact.kind).toBe('full');
    const overflow = documentOrOutline({ id: 7, body: `${body}aa` }, undefined, ['id']);
    expect(overflow).toMatchObject({
      kind: 'outline',
      id: 7,
      sections: [
        { name: 'body', bytes: 23_971 },
        { name: 'id', bytes: 1 },
      ],
    });
    expect(overflow).not.toHaveProperty('body');
  });

  it('reserves the index and notice before retaining values, and can retrieve every omitted field', () => {
    const record = { id: 8, body: 'b'.repeat(26_000), notes: 'n'.repeat(23_900), title: 'A 🚑' };
    const result = documentOrOutline(record, [], ['id']);
    expect(result).toMatchObject({ kind: 'outline', id: 8, title: 'A 🚑' });
    expect(result).not.toHaveProperty('notes');
    expect(result).not.toHaveProperty('body');
    expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(24_000);
    if (result.kind !== 'outline') throw new Error('Expected an outline');
    expect(result.sections).toContainEqual({ name: 'title', bytes: 8 });
    expect(result.outlineNotice).toContain('notes (23902 bytes)');
    expect(result.outlineNotice).toContain('body (26002 bytes)');
    expect(result.outlineNotice).not.toContain('title');
    expect(documentOrOutline(record, ['notes', 'body'], ['id'])).toEqual({
      kind: 'full',
      id: 8,
      notes: record.notes,
      body: record.body,
    });
  });
});
