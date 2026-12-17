/**
 * The Anthropic API key, in the device keychain instead of the settings table.
 *
 * It used to go through dbSetSetting like any other preference, which put a
 * live billing credential in the same unencrypted SQLite file as the task list
 * — readable by anything that can get at the app's container, and carried along
 * by any copy of that file. expo-secure-store puts it in the iOS keychain
 * (Android: encrypted SharedPreferences) instead.
 *
 * **Plaintext is never written again, even as a fallback.** If the keychain
 * can't be reached the key simply isn't persisted this launch — falling back to
 * the settings row would quietly restore the exact hole this closes.
 *
 * The migration is the delicate part, and it's ordered so no step can lose the
 * key: the keychain copy is written *first* and the plaintext row is deleted
 * only once that write has returned. A failure between the two leaves both
 * copies, which the next launch resolves (keychain wins, row gets cleared) —
 * whereas deleting first and failing to write would destroy a credential the
 * user pasted in months ago and no longer has.
 */

import { dbDeleteSetting, dbGetSetting, dbSetSetting } from '../db/database';
import { isDemoModeActive } from './demoState';

/**
 * Required where it's used rather than imported at the top.
 *
 * useSettingsStore reaches this file, and most of the test suite reaches that
 * store — in Jest's `node` environment, where loading expo-secure-store pulls
 * in expo-modules-core and its native runtime and throws on sight. Every native
 * import in this app is otherwise reachable only from a screen or a root hook,
 * which is what has kept the stores loadable without one; a lazy require keeps
 * that true. Nothing here runs in a test that hasn't mocked the module anyway.
 */
function secureStore(): typeof import('expo-secure-store') {
  return require('expo-secure-store');
}

/** Keychain item. Same name as the old row, so the two are easy to trace to each other. */
export const API_KEY_SECURE_KEY = 'anthropicApiKey';

/** The pre-keychain settings row. Read once per launch, only to be emptied. */
export const API_KEY_LEGACY_SETTING = 'anthropicApiKey';

/**
 * Reads the key, migrating a plaintext row into the keychain if one is still
 * there. Returns '' when there is no key — the same "AI features are inert"
 * state an install that never pasted one is in.
 */
export async function loadAnthropicApiKey(): Promise<string> {
  let stored: string | null = null;
  try {
    stored = await secureStore().getItemAsync(API_KEY_SECURE_KEY);
  } catch {
    stored = null;
  }

  const legacy = dbGetSetting(API_KEY_LEGACY_SETTING);

  // The keychain is authoritative once it holds anything: a row still sitting
  // alongside it is either a migration that was interrupted before its delete,
  // or an old backup restored over the top. Either way it's stale, and the
  // point of the exercise is that it stops existing.
  if (stored) {
    if (legacy !== null) dbDeleteSetting(API_KEY_LEGACY_SETTING);
    return stored;
  }

  if (!legacy) {
    // An empty row is still a row. Nothing to migrate, but nothing to keep.
    if (legacy !== null) dbDeleteSetting(API_KEY_LEGACY_SETTING);
    return '';
  }

  try {
    await secureStore().setItemAsync(API_KEY_SECURE_KEY, legacy, {
      keychainAccessible: secureStore().AFTER_FIRST_UNLOCK,
    });
  } catch {
    // Keep the row. A key we can't re-store is a key we mustn't drop — the
    // next launch tries the migration again.
    return legacy;
  }
  dbDeleteSetting(API_KEY_LEGACY_SETTING);
  dbSetSetting(readableWhileLockedMarker(API_KEY_SECURE_KEY), '1');
  return legacy;
}

/**
 * Writes the key to the keychain, or clears it when given ''. Reports whether
 * it stuck, so a caller can tell "saved" from "works until you quit".
 */
export async function saveAnthropicApiKey(key: string): Promise<boolean> {
  // Every other setting changed during a demo is written to the throwaway
  // database and gone on exit. The keychain isn't per-database, so without
  // this someone handed the phone could clear or replace the owner's billing
  // key for good. Reported as not stuck, which is true (saveLockedReadableKey
  // refuses in demo mode).
  if (!(await saveLockedReadableKey(API_KEY_SECURE_KEY, key))) return false;
  // Covers the install whose migration couldn't write earlier and whose user
  // has now pasted a key by hand: the stale row goes with it.
  if (dbGetSetting(API_KEY_LEGACY_SETTING) !== null) dbDeleteSetting(API_KEY_LEGACY_SETTING);
  return true;
}

/**
 * The other services' keys, in the keychain alongside the Anthropic one.
 *
 * Same reasoning — a live credential does not belong in the unencrypted SQLite
 * file the task list lives in — with none of the migration machinery above,
 * because these rows never existed in plaintext to be migrated *from*. A key
 * that can't be reached simply isn't there, and its source drops out of the
 * lookup chain, which is the same state as never having pasted one.
 */
export const FDC_KEY_SECURE_KEY = 'fdcApiKey';
export const GO_UPC_KEY_SECURE_KEY = 'goUpcApiKey';
/**
 * The bearer token for a user-run sync payload store (`httpSyncTransport`).
 *
 * Here rather than in the settings table for the ordinary reason, plus one
 * specific to it: settings rows are what sync, and a credential that synced
 * would be handed to every device through the very store it authenticates.
 */
export const SYNC_TOKEN_SECURE_KEY = 'syncServerToken';
/**
 * Set once the sync token has been re-saved readable while locked (see
 * `makeSecureKeyReadableWhileLocked`). A background sync reads the token on a
 * locked phone, and a token saved the default way reads as "no token" there,
 * so the server was quietly skipped. Per device, like the keychain itself.
 */
export const SYNC_TOKEN_READABLE_LOCKED_SETTING = 'syncTokenReadableWhileLocked';
/**
 * The key for Franki's status route (`src/services/franki.ts`): the
 * `READER_STATUS_TOKEN` set on the person's own Franki server, which opens
 * what's due and nothing else. Device-local for the WaniKani token's reason.
 */
export const FRANKI_TOKEN_SECURE_KEY = 'frankiStatusToken';
/**
 * The status key made in Recordmendations' Settings, which opens that server's
 * `GET /status` and nothing else. Device-local for the WaniKani token's reason,
 * and readable while locked so a background run can read it.
 */
export const RECORDMENDATIONS_KEY_SECURE_KEY = 'recordmendationsStatusKey';
/**
 * The token the trainer's sheet script checks (`src/services/workoutSheet.ts`):
 * a long random string the person pastes into the script and into Settings.
 * With the script's address it is what lets a request add rows to the sheet.
 * Device-local for the WaniKani token's reason, and readable while locked so a
 * retry after a workout finished on the watch can go out in the background.
 */
export const WORKOUT_SHEET_TOKEN_SECURE_KEY = 'workoutSheetToken';
/**
 * The write token of the person's own MCP server (`MCP_WRITE_TOKEN` in
 * `mcp/`), for Ask Claude (`src/services/askClaudeCalls.ts`): it goes to
 * Anthropic with each request so the connector can call the server, and to the
 * server when the person taps Confirm. Device-local for the sync token's
 * reason, and never readable while locked: nothing in the background uses it.
 */
export const MCP_WRITE_TOKEN_SECURE_KEY = 'mcpWriteToken';

export async function loadSecureKey(name: string): Promise<string> {
  try {
    return (await secureStore().getItemAsync(name)) ?? '';
  } catch {
    return '';
  }
}

/**
 * Re-saves a key written before `readableWhileLocked` existed, so a background
 * run can read it. Call it while the phone is unlocked (a launch): a read that
 * fails, as it does while locked, returns false and changes nothing, so a later
 * call tries again. The key is never lost on the way: if adding it back with
 * the new setting fails, it goes back with the old one. Returns whether it
 * moved.
 */
export async function makeSecureKeyReadableWhileLocked(name: string): Promise<boolean> {
  if (isDemoModeActive()) return false; // See saveAnthropicApiKey.
  const store = secureStore();
  let value: string | null;
  try {
    value = await store.getItemAsync(name);
  } catch {
    return false;
  }
  if (!value) return false;
  try {
    await store.deleteItemAsync(name);
  } catch {
    return false;
  }
  try {
    await store.setItemAsync(name, value, { keychainAccessible: store.AFTER_FIRST_UNLOCK });
    return true;
  } catch {
    try {
      await store.setItemAsync(name, value);
    } catch {
      // Nothing more to try from here. Logged without the value.
      console.error(`Couldn’t put the ${name} key back in the keychain`);
    }
    return false;
  }
}

/**
 * Writes or clears one key. Reports whether it stuck, like saveAnthropicApiKey.
 *
 * `readableWhileLocked` is for a key a background run needs. expo-secure-store
 * saves an item readable only while the phone is unlocked, and iOS runs
 * background work mostly while it sits locked on a charger, where reading
 * such a key fails and reads as "no key". This saves it readable from the
 * first unlock after a restart instead. The keychain keeps the setting an
 * item was first added with (an update changes only the value), so the old
 * item is deleted and the key added fresh.
 */
export async function saveSecureKey(
  name: string,
  key: string,
  options: { readableWhileLocked?: boolean } = {},
): Promise<boolean> {
  if (isDemoModeActive()) return false; // See saveAnthropicApiKey.
  try {
    const store = secureStore();
    if (key && options.readableWhileLocked) {
      await store.deleteItemAsync(name);
      await store.setItemAsync(name, key, { keychainAccessible: store.AFTER_FIRST_UNLOCK });
    } else if (key) {
      await store.setItemAsync(name, key);
    } else {
      await store.deleteItemAsync(name);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Per-device mark that a key has been saved readable while locked. A device
 * setting like `SYNC_TOKEN_READABLE_LOCKED_SETTING`: it stays off the sync
 * allowlist because the keychain it describes is per device.
 */
export function readableWhileLockedMarker(name: string): string {
  return `keyReadableWhileLocked:${name}`;
}

/**
 * Saves a key the app reads into memory once and keeps (the Anthropic, FoodData
 * Central and Go-UPC keys), readable from the first unlock after a restart.
 * iOS starts the app in the background with the phone locked (a refresh, a
 * widget, a notification), and a key saved the default way can't be read
 * there: the read came back as "no key" and the app kept that for as long as
 * the process lived. Clearing ('') deletes it.
 */
export async function saveLockedReadableKey(name: string, key: string): Promise<boolean> {
  const saved = await saveSecureKey(name, key, { readableWhileLocked: true });
  if (saved && key) dbSetSetting(readableWhileLockedMarker(name), '1');
  return saved;
}

/**
 * Moves a key saved before `saveLockedReadableKey` existed, once per device.
 * Marked only after the move went through, so a launch on a locked phone (the
 * read fails and nothing changes) leaves it for the next one.
 */
export async function ensureReadableWhileLocked(name: string): Promise<void> {
  if (dbGetSetting(readableWhileLockedMarker(name)) === '1') return;
  if (await makeSecureKeyReadableWhileLocked(name)) dbSetSetting(readableWhileLockedMarker(name), '1');
}

/**
 * What a key field's blur should save, or null for nothing. A field shows the
 * key held in memory, which is '' when the keychain couldn't be read, so
 * saving whatever the field holds would delete a key that was never cleared.
 * Only text that differs from what the app holds counts as an edit.
 */
export function keyEditToSave(draft: string, current: string): string | null {
  const next = draft.trim();
  return next === current ? null : next;
}

/**
 * One-time cleanup: the YNAB integration was removed, so the personal access
 * token it kept in the keychain is deleted. Marked done only once the delete
 * went through, so a failed one is tried again on the next launch.
 */
export async function removeLegacyYnabToken(): Promise<void> {
  if (dbGetSetting('ynab_token_removed_done') === '1') return;
  if (await saveSecureKey('ynabApiToken', '')) dbSetSetting('ynab_token_removed_done', '1');
}

/**
 * One-time cleanup: dundundun's own WaniKani connection was removed (Franki
 * counts WaniKani and reports it), so the API token it kept in the keychain is
 * deleted. Marked done only once the delete went through, so a failed one is
 * tried again on the next launch.
 */
export async function removeLegacyWaniKaniToken(): Promise<void> {
  if (dbGetSetting('wanikani_token_removed_done') === '1') return;
  if (await saveSecureKey('wanikaniApiToken', '')) dbSetSetting('wanikani_token_removed_done', '1');
}
