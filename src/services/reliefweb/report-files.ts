/**
 * @fileoverview Normalize ReliefWeb file metadata without changing attachment positions.
 * @module services/reliefweb/report-files
 */
import type { RawReportFields, ReportFile } from './types.js';

/** Empty slots still count toward the one-based attachment selector. */
export function reportFile(raw: NonNullable<RawReportFields['file']>[number]): ReportFile {
  const file: ReportFile = {};
  if (!raw) return file;
  if (typeof raw.filename === 'string' && raw.filename) file.filename = raw.filename;
  if (typeof raw.url === 'string' && raw.url) file.url = raw.url;
  if (typeof raw.mimetype === 'string' && raw.mimetype) file.mimeType = raw.mimetype;
  if (typeof raw.description === 'string' && raw.description) file.description = raw.description;
  if (raw.pagecount && Number.isSafeInteger(raw.pagecount) && raw.pagecount > 0)
    file.pageCount = raw.pagecount;
  const size =
    typeof raw.filesize === 'string' && /^\d+$/.test(raw.filesize)
      ? Number(raw.filesize)
      : raw.filesize;
  if (typeof size === 'number' && Number.isSafeInteger(size) && size >= 0) file.sizeBytes = size;
  return file;
}
