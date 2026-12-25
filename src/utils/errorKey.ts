import type { ErrorLogRow } from '../db/database';

/**
 * Which failure a logged error is, so repeats of one can be told from different ones.
 *
 * The same failure rarely reads the same twice: CloudKit's errors carry a memory address and the record's
 * name, a stall its seconds. So the parts that vary are blanked before comparing: addresses, UUIDs, long ids,
 * decimals and long numbers. A short whole number stays, since an HTTP status is what tells two failures apart.
 *
 * Kept out of errorLog.ts so the MCP server, which groups the rows it lists by the same key, can import it
 * without the database.
 */
export function errorKey(row: Pick<ErrorLogRow, 'source' | 'name' | 'message'>): string {
  const message = row.message
    .replace(/0x[0-9a-f]+/gi, '#')
    .replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '#')
    .replace(/\b(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{12,}\b/gi, '#')
    .replace(/\d+\.\d+|\d{5,}/g, '#');
  return JSON.stringify([row.source, row.name, message]);
}
