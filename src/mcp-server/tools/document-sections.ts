/**
 * @fileoverview Shared outline-on-overflow wiring for the five by-ID detail tools
 * (`reliefweb_get_report`, `reliefweb_get_disaster`, `reliefweb_get_country`,
 * `reliefweb_get_job`, `reliefweb_get_training`). Keep complete sections alongside
 * the index while the serialized response fits the framework's byte budget.
 * @module mcp-server/tools/document-sections
 */

import { z } from '@cyanheads/mcp-ts-core';
import type { OutlinePayload } from '@cyanheads/mcp-ts-core/utils';
import {
  DEFAULT_OUTLINE_BUDGET_BYTES,
  formatOutline,
  OUTLINE_VARIANT,
  selectSections,
} from '@cyanheads/mcp-ts-core/utils';

/**
 * MCP content blocks, taken from the framework's own outline renderer. Derived rather
 * than imported from `@modelcontextprotocol/sdk` — the SDK reaches this project only
 * through the framework, so naming it directly would be an undeclared dependency.
 */
type ContentBlocks = ReturnType<typeof formatOutline>;

/**
 * The `kind` discriminator. `tool()` requires `output` to be a flat `z.object`, so the
 * full and outline modes are optional arms of one object rather than union branches.
 */
export const OUTLINE_KIND = z
  .enum(['full', 'outline'])
  .describe(
    'full for the whole record or a requested selection. outline includes a complete section index and the smallest whole sections that fit.',
  );

/**
 * The outline arm's section index — the framework's own entry schema, with the element
 * description `describe-on-fields` wants on an array of objects.
 */
export const OUTLINE_SECTIONS = z
  .array(
    OUTLINE_VARIANT.shape.sections.element.describe(
      'One retrievable section of the record: its name and its serialized size.',
    ),
  )
  .describe(
    'Every section of the record, largest first. Pass the names back in `sections` to retrieve them.',
  )
  .optional();

/**
 * The outline arm's re-call notice, from the framework's outline variant. Named
 * `outlineNotice` rather than `notice` in `output` because it belongs to one arm of a flat
 * two-mode object, not to the record.
 */
export const OUTLINE_NOTICE = OUTLINE_VARIANT.shape.notice
  .describe('How to re-call this tool for specific sections of the record.')
  .optional();

/**
 * The `sections` selector input. `subject` names the record type in prose
 * (e.g. `'report'`), so each tool reads naturally without drifting in behavior. `alsoNote`
 * appends a tool-specific sentence — the curated-profile tools use it to separate this
 * selector from their `archive` selector, which the other tools do not have.
 */
export function sectionsInput(subject: string, alsoNote = '') {
  return z
    .array(z.string().describe('A section name exactly as the outline response spelled it.'))
    .optional()
    .describe(
      `Names from the ${subject} section index. Omit for the whole record or, above the response budget, the index and the smallest whole sections that fit. Each request fetches the record again and returns the selected sections in full with identity metadata (ID, name or title, and canonical URL when available). An unknown name is rejected with the names present on that record.${alsoNote}`,
    );
}

/**
 * The document when it fits, an outline when it does not, or the requested slice when
 * `sections` was supplied. Explicit selections read fresh data without the default
 * size limit. Count UTF-8 bytes here because the framework helper counts UTF-16 units.
 */
export function documentOrOutline<T extends object>(
  doc: T,
  sections: string[] | undefined,
  alwaysKeep: string[],
): OutlineArm<T> {
  /**
   * selectSections requires an index signature that TypeScript does not infer
   * for an interface. Its projection keeps the input keys and value types.
   */
  const record = doc as Record<string, unknown>;
  if (sections?.length) {
    return {
      ...(selectSections(record, sections, { alwaysKeep }) as Partial<T>),
      kind: 'full' as const,
    };
  }
  const full = { ...doc, kind: 'full' as const };
  if (serializedBytes(full) <= DEFAULT_OUTLINE_BUDGET_BYTES) return full;

  const index = Object.entries(record)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => ({ name, bytes: serializedBytes(value) }))
    .sort((a, b) => b.bytes - a.bytes);
  const kept: Record<string, unknown> = Object.create(null);
  let outlineNotice = omittedNotice(index);
  // Charge each value once. Adding it also shortens the notice, so price the new envelope.
  let keptBytes = 0;
  for (const [position, { name, bytes }] of index.toReversed().entries()) {
    const remaining = index.length - position - 1;
    if (remaining === 0) break;
    const candidate = omittedNotice(index.slice(0, remaining));
    const envelope = { kind: 'outline', sections: index, outlineNotice: candidate };
    const nextBytes = keptBytes + serializedBytes(name) + 2 + bytes; // comma and colon
    if (serializedBytes(envelope) + nextBytes > DEFAULT_OUTLINE_BUDGET_BYTES) break;
    kept[name] = record[name];
    keptBytes = nextBytes;
    outlineNotice = candidate;
  }
  return { ...kept, kind: 'outline', sections: index, outlineNotice };
}

function serializedBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value));
}

function omittedNotice(omitted: OutlinePayload['sections']): string {
  const summary = omitted.map(({ name, bytes }) => `${name} (${bytes} bytes)`).join(', ');
  const example = omitted.slice(-1).map(({ name }) => name);
  return `Omitted ${summary}. Re-call with sections:[...] to read whole sections, for example sections:${JSON.stringify(example)}. A selection can exceed the outline budget.`;
}

/** What {@link documentOrOutline} returns: the record (or a slice of it), or its outline. */
export type OutlineArm<T> = Partial<T> &
  (
    | { kind: 'full' }
    | {
        kind: 'outline';
        outlineNotice: OutlinePayload['notice'];
        sections: OutlinePayload['sections'];
      }
  );

/**
 * Renders the outline arm. Keyed on `sections` presence, never on `kind`: each arm's own
 * fields decide whether it renders, so every mode reaches `content[]` complete. Branching
 * on `kind` would drop the untaken arms, and the `format-parity` linter only partly
 * guards that — it walks one synthetic sample carrying every optional field at once, but
 * pins `kind` to a single enum member, so it flags a branch on any other member and
 * passes a branch on that one. The per-mode tests are what close the gap.
 *
 * The mode line carries `kind` onto `content[]` so the markdown surface says which mode
 * produced it, same as `structuredContent` does; it renders verbatim and is typed as a
 * plain string so a tool that adds a mode of its own still renders through here. Nothing
 * unvalidated reaches it — every caller's `kind` comes from its own `output` enum, which
 * `tool()` enforces at compile time and re-parses at runtime.
 */
export function renderOutline(result: {
  id?: number | undefined;
  kind: string;
  outlineNotice?: string | undefined;
  sections?: Array<{ bytes: number; name: string }> | undefined;
}): ContentBlocks {
  if (!result.sections) return [];
  return [
    ...(result.id == null ? [{ type: 'text' as const, text: `**Mode:** ${result.kind}` }] : []),
    ...formatOutline({
      kind: 'outline',
      sections: result.sections,
      notice: result.outlineNotice ?? '',
    }),
  ];
}
