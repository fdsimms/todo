import { isSyncedSettingKey, SYNC_TRACKED_TABLES } from '../db/syncTracking';
import { GENERATED_KIND_LIST } from '../utils/generatedTasks';

/**
 * Every automation's switch, and every rule list, travels between devices and
 * to the sync server. An allowlist defaults to silence, so a generator added
 * without its key here would quietly stay phone-only, and the MCP server's
 * automation tools would change a setting the phone never sees.
 */
describe('automation settings sync', () => {
  it('includes every generator\'s switch', () => {
    const missing = GENERATED_KIND_LIST.map(spec => spec.enabledKey).filter(key => !isSyncedSettingKey(key));
    expect(missing).toEqual([]);
  });

  // A rule list is rows of the synced `rules` table, one per rule, so two
  // phones editing different rules keep both. The old one-row-per-list keys
  // stay off the wire: nothing reads them once a device has copied them into
  // rows, and they would carry the whole-list overwrite with them.
  it('syncs every rule list as rows, not as a settings row', () => {
    expect(SYNC_TRACKED_TABLES.some(t => t.name === 'rules')).toBe(true);
    for (const key of ['titleRules', 'weatherRules', 'eventRules', 'healthRules', 'screenTimeRules', 'blockOfferRules']) {
      expect({ key, synced: isSyncedSettingKey(key) }).toEqual({ key, synced: false });
    }
  });
});
