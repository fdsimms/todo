/**
 * Receives finished workouts from the dundundun app and writes them to a tab
 * of this sheet, one row per exercise. Paste this whole file into the sheet's
 * Apps Script (Extensions > Apps Script), set TOKEN below, and deploy it as a
 * web app. The steps are in README.md beside this file.
 *
 * The app sends the workout again whenever it is edited or a send is retried.
 * Each row has a key (its workout and exercise), so a repeat replaces the
 * rows it already wrote instead of adding more.
 */

// Any long random string. Paste the same one into the app (Settings, Workouts,
// Trainer's sheet, Token). Anyone with this and the web app address can add rows.
const TOKEN = 'PASTE_A_LONG_RANDOM_TOKEN_HERE';

// The tab the rows go in. It is created if it doesn't exist.
const TAB_NAME = 'dundundun';

const HEADERS = ['Date', 'Workout', 'Exercise', 'Sets', 'Notes', 'Key'];
const KEY_COLUMN = HEADERS.indexOf('Key') + 1;

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply_({ ok: false, error: 'bad request', detail: 'The request was not JSON.' });
  }
  if (TOKEN === 'PASTE_A_LONG_RANDOM_TOKEN_HERE' || !body || body.token !== TOKEN) {
    return reply_({ ok: false, error: 'unauthorized' });
  }
  if (body.version !== 1 || !Array.isArray(body.rows)) {
    return reply_({ ok: false, error: 'bad request', detail: 'This script is older than the app. Paste the newest Code.gs and deploy a new version.' });
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    writeRows_(body.rows);
  } catch (err) {
    return reply_({ ok: false, error: 'failed', detail: String(err) });
  } finally {
    lock.releaseLock();
  }
  return reply_({ ok: true });
}

// Opening the address in a browser says whether the deployment is live.
function doGet() {
  return reply_({ ok: true, detail: 'The workout script is deployed. The app sends to it with POST.' });
}

function writeRows_(rows) {
  const sheet = tab_();
  const last = sheet.getLastRow();
  const keys = last > 1 ? sheet.getRange(2, KEY_COLUMN, last - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];

  // A workout sent again replaces its rows, so an exercise taken out of it
  // since is taken out of the sheet too. Rows are removed bottom-up so the
  // positions still to be checked don't move.
  const sent = {};
  const workouts = {};
  rows.forEach(function (row) {
    sent[row.key] = true;
    workouts[workoutOf_(row.key)] = true;
  });
  for (let i = keys.length - 1; i >= 0; i--) {
    if (workouts[workoutOf_(keys[i])] && !sent[keys[i]]) {
      sheet.deleteRow(i + 2);
      keys.splice(i, 1);
    }
  }

  rows.forEach(function (row) {
    const values = [[dateOf_(row.date), row.workout, row.exercise, row.sets, row.notes, row.key]];
    const at = keys.indexOf(row.key);
    if (at >= 0) {
      sheet.getRange(at + 2, 1, 1, HEADERS.length).setValues(values);
    } else {
      sheet.getRange(keys.length + 2, 1, 1, HEADERS.length).setValues(values);
      keys.push(row.key);
    }
  });
}

// A key is "<workout id>:<exercise id>", and an exercise id may hold colons.
function workoutOf_(key) {
  return String(key).split(':')[0];
}

// "2026-12-02" as a date, so the sheet sorts and filters it as one.
function dateOf_(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : text;
}

function tab_() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = book.getSheetByName(TAB_NAME);
  if (sheet) return sheet;
  sheet = book.insertSheet(TAB_NAME);
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  sheet.getRange('A:A').setNumberFormat('yyyy-mm-dd');
  // The key is for the script, not the trainer.
  sheet.hideColumns(KEY_COLUMN);
  return sheet;
}

function reply_(object) {
  return ContentService.createTextOutput(JSON.stringify(object)).setMimeType(ContentService.MimeType.JSON);
}
