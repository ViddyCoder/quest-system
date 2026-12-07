// Keeps the quests in a Markdown file the user picks (for example one in a Google Drive or
// Dropbox folder) using the File System Access API. The chosen file handle is remembered in
// IndexedDB so the app can reconnect to it on the next visit.

export const FILE_SYNC_SUPPORTED =
  typeof window !== "undefined" && "showOpenFilePicker" in window;
export const NEW_FILE_SUPPORTED =
  typeof window !== "undefined" && "showSaveFilePicker" in window;

const FILE_TYPES = [
  {
    description: "Quest Markdown",
    accept: { "text/markdown": [".md", ".markdown"] },
  },
];

const DB_NAME = "quest-system";
const STORE_NAME = "file-sync";
const HANDLE_KEY = "handle";
const SYNCED_HASH_KEY = "quest-system:file-sync-hash";

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore(mode, action) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, mode);
      const request = action(transaction.objectStore(STORE_NAME));
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

// File handles remembered between visits, by name: the synced quest file and the api.key file.
export async function loadStoredHandle(key) {
  try {
    return (await withStore("readonly", (store) => store.get(key))) || null;
  } catch {
    return null;
  }
}

export async function storeHandle(key, handle) {
  try {
    await withStore("readwrite", (store) => store.put(handle, key));
    return true;
  } catch {
    // Some browsers cannot store file handles; the file then has to be picked each visit.
    return false;
  }
}

export async function deleteStoredHandle(key) {
  try {
    await withStore("readwrite", (store) => store.delete(key));
  } catch {
    // Nothing stored.
  }
}

export function loadSavedHandle() {
  return loadStoredHandle(HANDLE_KEY);
}

export function saveHandle(handle) {
  return storeHandle(HANDLE_KEY, handle);
}

export async function forgetHandle() {
  await deleteStoredHandle(HANDLE_KEY);
  setSyncedHash(null);
}

export async function pickExistingFile() {
  const [handle] = await window.showOpenFilePicker({ types: FILE_TYPES, multiple: false });
  return handle;
}

export async function pickNewFile() {
  return window.showSaveFilePicker({ suggestedName: "quest.md", types: FILE_TYPES });
}

// Picks the api.key file. Any file can still be chosen from the picker's "All files" option.
export async function pickKeyFile() {
  const [handle] = await window.showOpenFilePicker({
    types: [{ description: "API key file", accept: { "application/json": [".key", ".json"] } }],
    multiple: false,
  });
  return handle;
}

// "granted", "prompt" or "denied". Asking (request) needs a click or tap.
export async function checkPermission(handle, { request = false, mode = "readwrite" } = {}) {
  const options = { mode };
  if ((await handle.queryPermission?.(options)) === "granted") {
    return "granted";
  }
  return request && handle.requestPermission ? handle.requestPermission(options) : "prompt";
}

export async function readFile(handle) {
  return (await handle.getFile()).text();
}

export async function writeFile(handle, text) {
  const writable = await handle.createWritable();
  await writable.write(text);
  await writable.close();
}

// Hash of the quests' content at the last successful sync. Comparing it with hashes of the
// browser's and the file's current content shows which side changed since then.
// Kept per tab (sessionStorage), so a second open tab with an older copy sees the file changed
// instead of saving over the other tab's edits. A new tab starts from the browser-wide value.
export function getSyncedHash() {
  try {
    return (
      window.sessionStorage.getItem(SYNCED_HASH_KEY) ??
      window.localStorage.getItem(SYNCED_HASH_KEY)
    );
  } catch {
    return null;
  }
}

export function setSyncedHash(hash) {
  for (const storage of [window.sessionStorage, window.localStorage]) {
    try {
      if (hash) {
        storage.setItem(SYNCED_HASH_KEY, hash);
      } else {
        storage.removeItem(SYNCED_HASH_KEY);
      }
    } catch {
      // Without it every visit asks which copy to keep, which is safe.
    }
  }
}

// Small, fast string hash (cyrb53); collisions are not a concern at this scale.
export function hashText(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
