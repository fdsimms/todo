import type { RecipeImage } from '../services/aiSuggestions';
import { generateId } from './id';

/**
 * Getting a photo of a recipe into the shape `extractRecipe` wants.
 *
 * Two decisions here are load-bearing and both are about what *doesn't* happen:
 *
 * 1. **The picker is never asked for base64.** `launchCameraAsync({ base64: true })`
 *    materialises the full-resolution image as a JS string before anything has
 *    been downscaled — a 12MP HEIC is ~4MB binary, ~5.5MB as a string, and then
 *    it's copied again into the JSON request body. We pick to a file URI,
 *    downscale natively, and only then ask for base64 of the small JPEG.
 *
 * 2. **The re-encode is unconditional**, even for a photo already under the size
 *    cap. iOS cameras hand back HEIC, which the Messages API rejects outright,
 *    and an asset's own `mimeType` isn't reliable enough to detect that. Always
 *    saving as JPEG means the media type is a literal rather than a guess — which
 *    is why `RecipePhoto.mediaType` is narrowed to the one value.
 *
 * The native modules are `require`d at call site, never imported: this file is
 * reachable from RecipesScreen, and a module-scope import pulls
 * expo-modules-core into Jest's `node` environment, which throws on sight.
 * Same rule as backupFile.ts and secureApiKey.ts.
 */

/**
 * Records a failed pick in the error log so it can be read off the phone.
 * `errorLog` is `require`d here, inside its own try, because it reaches the
 * database module: a failure to log must never replace the failure being
 * reported, and this file is used where no database exists.
 */
function logPickFailure(source: string, error: unknown): void {
  try {
    require('./errorLog').logError(source, error);
  } catch {
    // The caller already returns the failure to the person.
  }
}

/**
 * Long edge we downscale to. This is the standard vision tier's ceiling — above
 * it the API downscales anyway and bills for the upload regardless.
 *
 * Deliberately not the 2576px high-resolution-tier ceiling that Sonnet 5 and
 * Opus 5 would allow: a shot of a cookbook page is comfortably legible at 1568,
 * and pinning it here makes an import cost the same whichever model the user
 * picked in Settings instead of ~3x more on the larger two.
 */
export const MAX_PHOTO_EDGE = 1568;

/** JPEG quality for the downscaled copy. Text on a page survives this easily. */
const PHOTO_COMPRESS = 0.7;

/**
 * How many photos one recipe import may accumulate — enough for a cookbook
 * recipe that runs across a page turn (front page, back page), or a card
 * photographed front and back, with slack for an awkward multi-page clipping.
 * Not unlimited: each photo is its own image block in the request, so the cost
 * and the upload time both scale with the count — see `extractRecipe`'s
 * multi-photo path and `ADDITIONAL_IMAGE_TIMEOUT_MS`.
 */
export const MAX_RECIPE_PHOTOS = 4;

export type RecipePhotoSource = 'camera' | 'library' | 'clipboard';

export interface RecipePhoto extends RecipeImage {
  /** Always JPEG — see the note above about HEIC. */
  mediaType: 'image/jpeg';
  width: number;
  height: number;
  /**
   * The picked asset as it came off the camera or out of the library, *before*
   * the downscale above — a `file://` URI in the app's cache directory.
   *
   * Kept because an on-device read of the photo has no reason to pay the
   * downscale: `MAX_PHOTO_EDGE` exists to keep an *upload* inside the standard
   * vision tier, and Vision reads a local file at whatever resolution it was
   * taken at for free. A receipt is the case that cares — long, thin, and set
   * in small low-contrast thermal print, so the long-edge cut lands hardest on
   * exactly the rows worth reading. See `src/utils/receiptOcr.ts`.
   *
   * It is the picker's own copy, so it lives as long as the cache does. Nothing
   * should persist it; `pickRecipeImage` below is the path that saves a file.
   */
  sourceUri: string;
}

/**
 * Four outcomes, because three of them need different UI and none of them is
 * exceptional. Cancelling is a silent no-op, a denial needs an alert pointing at
 * Settings, and a failure needs error copy in the sheet — throwing would make
 * "the user changed their mind" an exception.
 */
export type RecipePhotoResult =
  | { status: 'ok'; photo: RecipePhoto }
  | { status: 'canceled' }
  | { status: 'denied'; source: RecipePhotoSource; canAskAgain: boolean }
  | { status: 'failed'; message: string };

/**
 * The dimension to resize to, or null when the photo is already small enough.
 *
 * Returns only one axis on purpose — the manipulator preserves the aspect ratio
 * when given one, and letterboxes when given both.
 */
export function photoTargetSize(
  width: number,
  height: number,
  maxLongEdge: number = MAX_PHOTO_EDGE,
): { width: number } | { height: number } | null {
  const long = Math.max(width, height);
  // A resize also *up*scales, so anything already inside the cap is left alone.
  if (!Number.isFinite(long) || long <= 0 || long <= maxLongEdge) return null;
  return width >= height ? { width: maxLongEdge } : { height: maxLongEdge };
}

function imagePicker(): typeof import('expo-image-picker') {
  return require('expo-image-picker');
}

/**
 * The camera/photo-library status pair, in the same shape every other
 * permission in the app reports it (`getCalendarPermission`,
 * `getContactsPermission`, `getRemindersPermission`, `getLocationPermission`)
 * — read by the Permissions settings screen alongside those. Neither is
 * platform-gated the way those are: the picker itself runs on Android too, so
 * there is no "wrong OS" answer to short-circuit on, only whatever the module
 * itself reports or fails to.
 */
export type CameraPermission = 'granted' | 'denied' | 'undetermined' | 'unsupported';
export type PhotoLibraryPermission = 'granted' | 'denied' | 'undetermined' | 'unsupported';

export async function getCameraPermission(): Promise<CameraPermission> {
  try {
    const existing = await imagePicker().getCameraPermissionsAsync();
    if (existing.granted) return 'granted';
    return existing.status === 'undetermined' || existing.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'unsupported';
  }
}

export async function requestCameraPermission(): Promise<boolean> {
  try {
    const existing = await imagePicker().getCameraPermissionsAsync();
    if (existing.granted) return true;
    const result = await imagePicker().requestCameraPermissionsAsync();
    return result.granted;
  } catch {
    return false;
  }
}

export async function getPhotoLibraryPermission(): Promise<PhotoLibraryPermission> {
  try {
    const existing = await imagePicker().getMediaLibraryPermissionsAsync();
    if (existing.granted) return 'granted';
    return existing.status === 'undetermined' || existing.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'unsupported';
  }
}

export async function requestPhotoLibraryPermission(): Promise<boolean> {
  try {
    const existing = await imagePicker().getMediaLibraryPermissionsAsync();
    if (existing.granted) return true;
    const result = await imagePicker().requestMediaLibraryPermissionsAsync();
    return result.granted;
  } catch {
    return false;
  }
}

function imageManipulator(): typeof import('expo-image-manipulator') {
  return require('expo-image-manipulator');
}

function fileSystem(): typeof import('expo-file-system') {
  return require('expo-file-system');
}

function clipboard(): typeof import('expo-clipboard') {
  return require('expo-clipboard');
}

/**
 * The temp file `saveAsync` writes to the cache directory. We only ever wanted
 * the string, so the copy of the user's photo goes straight back out — best
 * effort, same as discardBackupFile: a cache file we couldn't delete is not
 * worth failing an import over.
 */
function discardTempPhoto(uri: string): void {
  try {
    new (fileSystem().File)(uri).delete();
  } catch {
    // Cache directory; the OS reclaims it.
  }
}

/**
 * The shared downscale-and-re-encode step, run against a file already sitting
 * on disk — a picker asset, or a clipboard paste written to a temp file by
 * `pickClipboardPhoto` below. Both callers want the same JPEG-at-a-cap output;
 * only how they get a `uri`/`width`/`height` to hand it differs.
 */
async function encodePickedPhoto(uri: string, width: number, height: number): Promise<
  | { ok: true; base64: string; mediaType: 'image/jpeg'; width: number; height: number }
  | { ok: false; message: string }
> {
  const { ImageManipulator, SaveFormat } = imageManipulator();
  const context = ImageManipulator.manipulate(uri);
  const target = photoTargetSize(width, height);
  if (target) context.resize(target);

  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({
    compress: PHOTO_COMPRESS,
    format: SaveFormat.JPEG,
    base64: true,
  });

  if (saved.uri) discardTempPhoto(saved.uri);
  if (!saved.base64) return { ok: false, message: 'Couldn’t read that photo. Try another.' };

  return { ok: true, base64: saved.base64, mediaType: 'image/jpeg', width: saved.width, height: saved.height };
}

/**
 * Reads whatever image is on the system clipboard — a screenshot, a photo
 * copied out of Messages or Safari — and writes it to a temp PNG in the
 * cache directory, since every downstream step (`encodePickedPhoto`, the
 * manipulator move in `pickRecipeImage`, and, for a receipt, the on-device
 * OCR read that follows) works from a file `uri`, not from bytes already in
 * JS. Shared by the clipboard branches of `pickRecipePhoto` and
 * `pickRecipeImage` below.
 *
 * No permission prompt: unlike camera/library access, `expo-clipboard` needs
 * none, and iOS shows its own one-time paste banner rather than an app-level
 * grant — there is nothing here to check before reading.
 *
 * Null rather than a `RecipePhotoResult`/`RecipeImageResult` itself, so each
 * caller can word its own "nothing to paste" message for what it's about
 * to attach.
 */
async function writeClipboardImageToTempFile(): Promise<{ uri: string; width: number; height: number } | null> {
  const image = await clipboard().getImageAsync({ format: 'png' });
  if (!image) return null;

  const base64 = image.data.replace(/^data:image\/\w+;base64,/, '');
  const { File, Paths } = fileSystem();
  const temp = new File(Paths.cache, `${generateId()}.png`);
  temp.create();
  temp.write(base64, { encoding: 'base64' });

  return { uri: temp.uri, width: image.size.width, height: image.size.height };
}

/** The clipboard half of `pickRecipePhoto` — see `writeClipboardImageToTempFile`. */
async function pickClipboardPhoto(): Promise<RecipePhotoResult> {
  const pasted = await writeClipboardImageToTempFile();
  if (!pasted) {
    return { status: 'failed', message: 'No image on the clipboard. Copy one, then try pasting.' };
  }

  const encoded = await encodePickedPhoto(pasted.uri, pasted.width, pasted.height);
  if (!encoded.ok) return { status: 'failed', message: encoded.message };

  return {
    status: 'ok',
    photo: {
      base64: encoded.base64,
      mediaType: encoded.mediaType,
      width: encoded.width,
      height: encoded.height,
      sourceUri: pasted.uri,
    },
  };
}

/**
 * A photo already on disk (one an in-app camera just took), sized and encoded
 * the same way a picked one is. `pickRecipePhoto` is the picker's door into the
 * same step; this is the door for a caller that owns the camera itself.
 */
export async function recipePhotoFromFile(uri: string, width: number, height: number): Promise<RecipePhotoResult> {
  try {
    const encoded = await encodePickedPhoto(uri, width, height);
    if (!encoded.ok) return { status: 'failed', message: encoded.message };
    return {
      status: 'ok',
      photo: {
        base64: encoded.base64,
        mediaType: encoded.mediaType,
        width: encoded.width,
        height: encoded.height,
        sourceUri: uri,
      },
    };
  } catch (e) {
    logPickFailure('recipe-photo-file', e);
    return {
      status: 'failed',
      message: e instanceof Error && e.message ? e.message : 'Couldn’t read that photo. Try again.',
    };
  }
}

/** Takes, picks, or pastes a photo and returns it sized and encoded for the Messages API. */
export async function pickRecipePhoto(source: RecipePhotoSource): Promise<RecipePhotoResult> {
  try {
    if (source === 'clipboard') return await pickClipboardPhoto();

    const ImagePicker = imagePicker();

    const permission = source === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    // Don't launch into a picker that can only fail.
    if (!permission.granted) {
      return { status: 'denied', source, canAskAgain: permission.canAskAgain !== false };
    }

    const options: import('expo-image-picker').ImagePickerOptions = {
      mediaTypes: ['images'],
      allowsMultipleSelection: false,
      // iOS's built-in crop is a fixed square and would slice half a cookbook
      // page off. A crop worth offering here would have to be free-form.
      allowsEditing: false,
      quality: 1,
      exif: false,
    };
    const result = source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);

    if (result.canceled) return { status: 'canceled' };
    const asset = result.assets?.[0];
    if (!asset?.uri) return { status: 'failed', message: 'Couldn’t get the photo. Try again.' };

    const encoded = await encodePickedPhoto(asset.uri, asset.width, asset.height);
    if (!encoded.ok) return { status: 'failed', message: encoded.message };

    return {
      status: 'ok',
      photo: {
        base64: encoded.base64,
        mediaType: encoded.mediaType,
        width: encoded.width,
        height: encoded.height,
        sourceUri: asset.uri,
      },
    };
  } catch (e) {
    logPickFailure('recipe-photo-pick', e);
    return {
      status: 'failed',
      message: e instanceof Error && e.message ? e.message : 'Couldn’t read that photo. Try another.',
    };
  }
}

/**
 * The picture the user attaches to a recipe — a card/detail image, not a
 * vision upload. A recipe photo is looked at, not read for text, so it isn't
 * pinned to `MAX_PHOTO_EDGE`: that ceiling exists to keep an `extractRecipe`
 * request cheap, and nothing here calls the API.
 */
export const MAX_IMAGE_EDGE = 2000;

/** Subdirectory of the document directory recipe images are saved under. */
const RECIPE_IMAGE_DIR = 'recipe-images';

/**
 * The document-directory folders the app keeps pictures and files in, one per
 * owner. Each owner stores only a file's name (never a path, which bakes in
 * one install's container), and every reader resolves it against this launch's
 * folder through the functions below.
 *
 * - `recipe-images`: one photo per recipe, synced (`recipeImageSync.ts`).
 * - `journal-photos`: a journal entry's photos, which stay on the device and
 *   travel only in backups, as the journal stays off iCloud.
 * - `task-files`: a task's photos and files (`Task.attachments`).
 * - `experiment-photos`: an experiment's photo series, device-only like the journal's.
 */
export type StoredFileFolder = 'recipe-images' | 'journal-photos' | 'task-files' | 'experiment-photos';

export interface RecipeImageAttachment {
  /** file:// URI under the app's document directory — survives a relaunch. */
  uri: string;
  width: number;
  height: number;
}

/** Same four outcomes as `RecipePhotoResult`, holding a saved file instead of base64. */
export type RecipeImageResult =
  | { status: 'ok'; image: RecipeImageAttachment }
  | { status: 'canceled' }
  | { status: 'denied'; source: RecipePhotoSource; canAskAgain: boolean }
  | { status: 'failed'; message: string };

/** Bytes the saved recipe photos take, for the Storage readout. 0 when there are none. */
export function recipeImagesBytes(): number {
  return storedFolderBytes(RECIPE_IMAGE_DIR);
}

/** Bytes one folder's files take, for the Storage readout. 0 when there are none. */
export function storedFolderBytes(folder: StoredFileFolder): number {
  try {
    const { Directory, Paths } = fileSystem();
    const dir = new Directory(Paths.document, folder);
    if (!dir.exists) return 0;
    let total = 0;
    for (const entry of dir.list()) total += (entry as { size?: number | null }).size ?? 0;
    return total;
  } catch {
    return 0;
  }
}

/** Free space left on the device, or null where the platform can't say. */
export function availableDiskBytes(): number | null {
  try {
    const n = fileSystem().Paths.availableDiskSpace;
    return typeof n === 'number' && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** The document-directory folder recipe images live in, created on first use. */
function recipeImageDirectory(): import('expo-file-system').Directory {
  return storedFolderDirectory(RECIPE_IMAGE_DIR);
}

/**
 * What a new file's name starts with in each folder. Task files say so in their
 * name because they share sync's one flat namespace with the recipe photos, and
 * the prefix is how a name a peer sends finds its folder (`taskFileSync.ts`).
 */
function storedFilePrefix(folder: StoredFileFolder): string {
  return folder === 'task-files' ? 'task-' : '';
}

/** One of the stored-file folders, created on first use. */
function storedFolderDirectory(folder: StoredFileFolder): import('expo-file-system').Directory {
  const { Directory, Paths } = fileSystem();
  const dir = new Directory(Paths.document, folder);
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

/**
 * The shared downscale-and-persist step behind `pickRecipeImage`, run against
 * a file already on disk — a picker asset, or a clipboard paste written to a
 * temp file by `writeClipboardImageToTempFile`. Moves the result into the
 * document directory so it survives the app being closed and reopened.
 */
async function saveIntoRecipeImageDirectory(uri: string, width: number, height: number): Promise<RecipeImageResult> {
  return savePhotoIntoFolder(RECIPE_IMAGE_DIR, uri, width, height);
}

/** `saveIntoRecipeImageDirectory` for any of the stored-file folders. */
async function savePhotoIntoFolder(folder: StoredFileFolder, uri: string, width: number, height: number): Promise<RecipeImageResult> {
  const { ImageManipulator, SaveFormat } = imageManipulator();
  const context = ImageManipulator.manipulate(uri);
  const target = photoTargetSize(width, height, MAX_IMAGE_EDGE);
  if (target) context.resize(target);

  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({
    compress: PHOTO_COMPRESS,
    format: SaveFormat.JPEG,
  });
  if (!saved.uri) return { status: 'failed', message: 'Couldn’t read that photo. Try another.' };

  const { File } = fileSystem();
  const dest = new File(storedFolderDirectory(folder), `${storedFilePrefix(folder)}${generateId()}.jpg`);
  // Awaited, not fire-and-forget: `move()` became asynchronous in SDK 57
  // (it was synchronous through SDK 54). Left floating, this returned `ok`
  // with `dest.uri` before the move had necessarily landed, and a rejection
  // escaped the try/catch below as an unhandled rejection — so a photo that
  // failed to save still reported success. `tsc` can't catch that: ignoring
  // a returned promise isn't a type error.
  await new File(saved.uri).move(dest);

  return { status: 'ok', image: { uri: dest.uri, width: saved.width, height: saved.height } };
}

/**
 * Takes, picks, or pastes a photo and saves it into the app's document
 * directory, sized for display.
 *
 * Unlike `pickRecipePhoto` above — which exists to feed the Messages API and
 * is deliberately never asked to persist anything — this *is* the persistence
 * path: the file has to survive the app being closed and reopened, so the
 * downscaled copy `saveAsync` writes to the cache directory is moved into the
 * document directory rather than read back out and discarded. Base64 is never
 * requested; nothing here needs the bytes in JS, only the file on disk.
 */
export async function pickRecipeImage(source: RecipePhotoSource): Promise<RecipeImageResult> {
  return pickPhotoIntoFolder(RECIPE_IMAGE_DIR, source);
}

/**
 * `pickRecipeImage` for any of the stored-file folders: takes, picks or pastes
 * a photo, sizes it for display and saves it there. The result's `uri` ends in
 * the file name the owner should store (`storedFileName`).
 */
export async function pickPhotoIntoFolder(folder: StoredFileFolder, source: RecipePhotoSource): Promise<RecipeImageResult> {
  try {
    if (source === 'clipboard') {
      const pasted = await writeClipboardImageToTempFile();
      if (!pasted) {
        return { status: 'failed', message: 'No image on the clipboard. Copy one, then try pasting.' };
      }
      return await savePhotoIntoFolder(folder, pasted.uri, pasted.width, pasted.height);
    }

    const ImagePicker = imagePicker();

    const permission = source === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      return { status: 'denied', source, canAskAgain: permission.canAskAgain !== false };
    }

    const options: import('expo-image-picker').ImagePickerOptions = {
      mediaTypes: ['images'],
      allowsMultipleSelection: false,
      // Same reasoning as pickRecipePhoto: a fixed-square crop would slice a
      // wide plated shot down to its centre.
      allowsEditing: false,
      quality: 1,
      exif: false,
    };
    const result = source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);

    if (result.canceled) return { status: 'canceled' };
    const asset = result.assets?.[0];
    if (!asset?.uri) return { status: 'failed', message: 'Couldn’t get the photo. Try again.' };

    return await savePhotoIntoFolder(folder, asset.uri, asset.width, asset.height);
  } catch (e) {
    logPickFailure('recipe-image-pick', e);
    return {
      status: 'failed',
      message: e instanceof Error && e.message ? e.message : 'Couldn’t read that photo. Try another.',
    };
  }
}

/**
 * The filename a recipe image URI ends in — `recipe-images/<id>.jpg` → `<id>.jpg`.
 * That filename is what a backup keys its embedded copy by (see backup.ts):
 * the rest of the URI is the origin device's own document directory, which is
 * meaningless anywhere else, but the filename `pickRecipeImage` minted is
 * stable and portable.
 */
export function recipeImageBasename(uri: string): string | null {
  const name = uri.split('/').pop();
  return name ? name : null;
}

/**
 * Resolves a recipe's stored image reference to a path this install can
 * actually read.
 *
 * `Recipe.imagePath` was saved as the absolute `file://` URI `pickRecipeImage`
 * returned at the moment the photo was taken, which bakes in that install's
 * container path. Restoring a backup onto a different container already
 * forced facing this (see backup.ts's note on `images`), but the same path
 * isn't guaranteed to survive a plain reinstall or a dev-client rebuild on
 * the *same* device either — the row is left pointing at a path nothing
 * lives at any more, the `<Image>` fails to load with no error surfaced
 * anywhere, and the hero just shows its own empty `backgroundColor`. Every
 * reader goes through this instead of trusting the stored path verbatim: the
 * basename `pickRecipeImage` minted is the only part of it that's actually
 * stable, so this re-derives the full path from that basename against
 * *this* launch's document directory, the same trick `restoreRecipeImages`
 * already relies on for a restore.
 *
 * A path that resolves is still not a file that exists: a recipe synced from
 * another device carries its photo's path before the photo itself arrives
 * (#2704). `recipeImageOnDevice` is the check for that, and the screens ask it
 * before drawing a photo at all.
 */
export function resolveRecipeImagePath(stored: string | null | undefined): string | null {
  if (!stored) return null;
  const basename = recipeImageBasename(stored);
  if (!basename) return null;
  return new (fileSystem().File)(recipeImageDirectory(), basename).uri;
}

/**
 * Whether a recipe's saved photo is actually on this device. False for a
 * recipe with none, and for one whose file isn't here: the photo was taken on
 * another device and hasn't arrived by sync yet (#2704), or this install lost
 * it. The screens read this rather than handing `<Image>` a path to nothing,
 * which fails with no error and draws an empty box.
 */
export function recipeImageOnDevice(stored: string | null | undefined): boolean {
  try {
    const resolved = resolveRecipeImagePath(stored);
    if (!resolved) return false;
    return new (fileSystem().File)(resolved).exists;
  } catch {
    return false;
  }
}

/**
 * Reads a saved recipe image back out as base64, for embedding in a backup.
 * Best effort, like `deleteRecipeImage`: a file that's gone or unreadable
 * just means that recipe's photo doesn't travel with this export, not that
 * the export should fail.
 */
export function readRecipeImageBase64(uri: string): string | null {
  try {
    const resolved = resolveRecipeImagePath(uri);
    if (!resolved) return null;
    const file = new (fileSystem().File)(resolved);
    return file.exists ? file.base64Sync() : null;
  } catch {
    return null;
  }
}

/**
 * Writes a backup's embedded image bytes into this device's own recipe-images
 * directory and returns the `file://` URI to point `Recipe.imagePath` at.
 * Never the URI the backup was written with — see the note in backup.ts.
 */
export function writeRecipeImageFile(basename: string, base64: string): string {
  const { File } = fileSystem();
  const dest = new File(recipeImageDirectory(), basename);
  // A restore onto the same install a previous restore already touched lands
  // on the same filename — overwrite rather than throw on the collision.
  if (!dest.exists) dest.create();
  dest.write(base64, { encoding: 'base64' });
  return dest.uri;
}

/**
 * Deletes a recipe's saved image file, best effort. Used when the user
 * replaces or clears a recipe's image (the old file is otherwise an orphan —
 * nothing else references it) and when the recipe itself is deleted. Same
 * "not worth failing over" reasoning as `discardTempPhoto`, except this file
 * is in the document directory, so unlike the cache the OS won't reclaim it
 * on its own if the delete fails.
 */
export function deleteRecipeImage(uri: string | null | undefined): void {
  const resolved = resolveRecipeImagePath(uri);
  if (!resolved) return;
  try {
    const file = new (fileSystem().File)(resolved);
    if (file.exists) file.delete();
  } catch {
    // Best effort — see the note above.
  }
}

// ==== stored files by name ====
// The same operations the recipe functions above make, for an owner that keeps
// a bare file name in one of the stored-file folders.

/** The file name at the end of a stored file's URI, which is what an owner keeps. */
export function storedFileName(uri: string): string | null {
  return recipeImageBasename(uri);
}

/** Where a stored file lives on this install. */
export function storedFileUri(folder: StoredFileFolder, name: string): string {
  return new (fileSystem().File)(storedFolderDirectory(folder), name).uri;
}

/** Whether a stored file is on this device: false for one that hasn't arrived by sync, or was lost. */
export function storedFileOnDevice(folder: StoredFileFolder, name: string): boolean {
  try {
    return new (fileSystem().File)(storedFolderDirectory(folder), name).exists;
  } catch {
    return false;
  }
}

/** A stored file's bytes as base64, for a backup or a sync push. Null when it is gone. */
export function readStoredFileBase64(folder: StoredFileFolder, name: string): string | null {
  try {
    const file = new (fileSystem().File)(storedFolderDirectory(folder), name);
    return file.exists ? file.base64Sync() : null;
  } catch {
    return null;
  }
}

/** Writes bytes into a stored-file folder under `name`, overwriting, and returns its URI. */
export function writeStoredFile(folder: StoredFileFolder, name: string, base64: string): string {
  const { File } = fileSystem();
  const dest = new File(storedFolderDirectory(folder), name);
  if (!dest.exists) dest.create();
  dest.write(base64, { encoding: 'base64' });
  return dest.uri;
}

/** Deletes a stored file, best effort, like `deleteRecipeImage`. */
export function deleteStoredFile(folder: StoredFileFolder, name: string): void {
  try {
    const file = new (fileSystem().File)(storedFolderDirectory(folder), name);
    if (file.exists) file.delete();
  } catch {
    // Best effort.
  }
}

/**
 * Copies a picked document (a PDF, say) into a stored-file folder under a
 * fresh name that keeps its extension, and returns that name. Unlike a photo
 * nothing is resized: a document is kept exactly as it was.
 */
export async function copyFileIntoFolder(folder: StoredFileFolder, uri: string, originalName: string): Promise<string> {
  const { File } = fileSystem();
  const ext = /\.([A-Za-z0-9]{1,8})$/.exec(originalName)?.[1]?.toLowerCase() ?? 'bin';
  const dest = new File(storedFolderDirectory(folder), `${storedFilePrefix(folder)}${generateId()}.${ext}`);
  await new File(uri).copy(dest);
  return dest.name;
}

/** The names of every file in a stored-file folder. Empty when it has none or can't be read. */
export function listStoredFiles(folder: StoredFileFolder): string[] {
  try {
    const { Directory, Paths, File } = fileSystem();
    const dir = new Directory(Paths.document, folder);
    if (!dir.exists) return [];
    return dir.list().filter(entry => entry instanceof File).map(entry => entry.name);
  } catch {
    return [];
  }
}
