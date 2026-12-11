import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCheck,
  faChevronDown,
  faCircleQuestion,
  faCloud,
  faFileCirclePlus,
  faFileExport,
  faFileImport,
  faFolderOpen,
  faLinkSlash,
  faPlug,
  faPlugCircleXmark,
  faPen,
  faPlus,
  faRotate,
  faTrashCan,
  faTriangleExclamation,
} from "@fortawesome/free-solid-svg-icons";
import defaultQuestMarkdown from "../sample-quest.md?raw";
import {
  DEFAULT_APP_SETTINGS,
  SETTINGS_HEADING,
  isReservedQuestName,
  isValidMap,
  parseQuestFile,
  serializeQuestsBody,
  serializeQuestsMarkdown,
} from "./questMarkdown";
import {
  FILE_SYNC_SUPPORTED,
  deleteStoredHandle,
  loadStoredHandle,
  pickKeyFile,
  storeHandle,
  NEW_FILE_SUPPORTED,
  checkPermission,
  forgetHandle,
  getSyncedHash,
  hashText,
  loadSavedHandle,
  pickExistingFile,
  pickNewFile,
  readFile,
  saveHandle,
  setSyncedHash,
  writeFile,
} from "./fileSync";
import QuestEditor, { toCards } from "./QuestEditor";
import { flattenCards, flattenLinksTo, linkEventDays } from "./foreignItems";
import {
  connectClaude,
  disconnectClaude,
  getClaudeModel,
  subscribeClaude,
} from "./llm/claude";
import AppFooter from "./AppFooter";
import { DEFAULT_QUEST_TYPE, QUEST_TYPES, sortByDate } from "./calendar";
import GuideDialog from "./GuideDialog";
import { newId } from "./ids";

const STORAGE_KEY = "quest-system:quest";
// Where the remembered api.key file handle is stored (see fileSync.js); never the key itself.
const CLAUDE_KEY_HANDLE = "claude-key";
const SYNC_DELAY_MS = 1200; // wait this long after the last edit before saving to the synced file
// Quest ids are regenerated on every load, so the open tab is remembered by its (unique) name.
const ACTIVE_QUEST_KEY = "quest-system:active-quest";

function loadActiveQuestId(quests) {
  try {
    const name = window.localStorage.getItem(ACTIVE_QUEST_KEY);
    return (quests.find((quest) => quest.name === name) || quests[0]).id;
  } catch {
    return quests[0].id;
  }
}

function toQuest({
  name,
  type = DEFAULT_QUEST_TYPE,
  description = "",
  mapSetting = "",
  settings,
  cards,
}) {
  return {
    id: newId("quest"),
    name,
    type,
    description,
    mapSetting,
    settings,
    cards: toCards(cards),
    layoutLoading: false,
    layoutError: "",
  };
}

function getDefaultSettings() {
  return parseQuestFile(defaultQuestMarkdown).quests[0].settings;
}

// Parsed quests as loaded into the app, with Events stops linked to their Calendar days (for
// stops added to the file by hand; see linkEventDays).
function toLoadedQuests(parsed) {
  const quests = parsed.map(toQuest);
  return linkEventDays(quests, (reserved) => newItemId(quests, reserved));
}

function loadInitialQuests() {
  let storedError = "";

  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const { quests, settings } = parseQuestFile(stored);
      return { quests: toLoadedQuests(quests), settings, error: "" };
    }
  } catch (error) {
    storedError = error.message;
  }

  try {
    return {
      quests: [toQuest({ name: "Quest 1", settings: getDefaultSettings(), cards: [] })],
      settings: DEFAULT_APP_SETTINGS,
      error: storedError
        ? `The quest stored in this browser could not be read (${storedError}). Started from the default map.`
        : "",
    };
  } catch (error) {
    return {
      quests: [toQuest({ name: "Quest 1", settings: [], cards: [] })],
      settings: DEFAULT_APP_SETTINGS,
      error: `Could not load the default map from sample-quest.md: ${error.message}`,
    };
  }
}
  
function isNameTaken(quests, name, exceptId) {
  return isReservedQuestName(name) || quests.some(
    (quest) => quest.id !== exceptId && quest.name.toLowerCase() === name.toLowerCase(),
  );
}

// Hash of the quests and settings as the file would hold them. Writing and re-reading Markdown trims each
// field, so the browser's copy is compared after the same round trip; otherwise a stray space
// would make an unchanged quest look edited and lead to "which version?" prompts.
function questsHash(quests, settings) {
  const body = serializeQuestsBody(quests, settings);
  try {
    const parsed = parseQuestFile(body);
    return hashText(serializeQuestsBody(parsed.quests, parsed.settings));
  } catch {
    return hashText(body);
  }
}

function timeNow() {
  return new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

// A random id for a stop's item, unused by any stop in any quest: "i-" and 10 base-36 characters.
function newItemId(quests, reserved) {
  const taken = new Set(reserved);
  for (const quest of quests) {
    for (const card of quest.cards) {
      if (card.itemId) {
        taken.add(card.itemId);
      }
    }
  }

  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(10));
    const id = `i-${Array.from(bytes, (byte) => (byte % 36).toString(36)).join("")}`;
    if (!taken.has(id)) {
      return id;
    }
  }
}

function isQuestBusy(quest) {
  return (
    quest.layoutLoading ||
    quest.cards.some((card) => card.itemLoading || card.settingLoading || card.blockerLoading)
  );
}

export default function App() {
  const [initial] = useState(loadInitialQuests);
  const [quests, setQuests] = useState(initial.quests);
  // The quest file's # Settings section (prompts); edited in the file, kept on every save.
  const [appSettings, setAppSettings] = useState(initial.settings);
  const [activeQuestId, setActiveQuestId] = useState(() => loadActiveQuestId(initial.quests));
  const [mapError, setMapError] = useState(initial.error);
  const [storageError, setStorageError] = useState("");
  const [fileMessage, setFileMessage] = useState("");
  const [fileError, setFileError] = useState("");
  const [editingTabId, setEditingTabId] = useState("");
  const [tabNameInput, setTabNameInput] = useState("");
  const [tabEditError, setTabEditError] = useState("");
  // While the quest card is open: { questId, original, focus }. Escape restores the original
  // description; focus is the field clicked to open the card ("name" or "description").
  const [descriptionEdit, setDescriptionEdit] = useState(null);
  const questCardRef = useRef(null);
  // Tracks the tab being renamed so a blur fired after Enter or Escape is ignored.
  const editingTabRef = useRef("");
  const importInputRef = useRef(null);
  const claudeKeyInputRef = useRef(null);
  const claudeModel = useSyncExternalStore(subscribeClaude, getClaudeModel);
  const [claudeConnecting, setClaudeConnecting] = useState(false);
  const [claudeError, setClaudeError] = useState("");
  // The api.key file remembered from an earlier visit (where the browser can remember files).
  const [savedKeyHandle, setSavedKeyHandle] = useState(null);
  const [syncHandle, setSyncHandle] = useState(null);
  // kind: idle | synced | loaded | waiting | needs-permission | conflict | error
  const [syncStatus, setSyncStatus] = useState({ kind: "idle", text: "" });
  // The file controls start collapsed and open by themselves when something needs attention.
  const [fileControlsOpen, setFileControlsOpen] = useState(false);
  // The "?" next to the title opens the guide to the Quest System (src/quest-system.md).
  const [guideOpen, setGuideOpen] = useState(false);
  const syncHandleRef = useRef(null);
  const syncingRef = useRef(false);
  const syncAgainRef = useRef(false);
  const conflictQuestsRef = useRef(null); // the file's { quests, settings } while a conflict awaits a choice
  const questsRef = useRef(quests);
  const appSettingsRef = useRef(appSettings);
  const anyBusyRef = useRef(false);
  const activeNameRef = useRef("");

  const activeQuest = quests.find((quest) => quest.id === activeQuestId) || quests[0];
  const allMapsValid = quests.every((quest) => isValidMap(quest.settings));
  const anyBusy = quests.some(isQuestBusy);
  questsRef.current = quests;
  appSettingsRef.current = appSettings;
  anyBusyRef.current = anyBusy;
  activeNameRef.current = activeQuest.name;

  // Remember the open tab, including after it is renamed.
  useEffect(() => {
    try {
      window.localStorage.setItem(ACTIVE_QUEST_KEY, activeQuest.name);
    } catch {
      // Remembering the tab is optional; ignore storage failures.
    }
  }, [activeQuest.name]);

  // Persist every change to localStorage in the same Markdown format used by Import/Export.
  useEffect(() => {
    if (!allMapsValid) {
      return;
    }

    try {
      window.localStorage.setItem(STORAGE_KEY, serializeQuestsMarkdown(quests, appSettings));
      setStorageError("");
    } catch (error) {
      setStorageError(`Changes could not be saved in this browser: ${error.message}`);
    }
  }, [quests, appSettings, allMapsValid]);

  // Replaces the quests and settings with the file's, staying on the same tab when it still exists.
  function applyFileQuests({ quests: fileQuests, settings }) {
    const loaded = toLoadedQuests(fileQuests);
    setQuests(loaded);
    setAppSettings(settings);
    setActiveQuestId(
      (loaded.find((quest) => quest.name === activeNameRef.current) || loaded[0]).id,
    );
    setMapError("");
    stopRenamingTab();
  }

  // Compares this browser's quests, the file's and the copy from the last sync, then saves to
  // the file, loads from it, or asks which to keep when both changed.
  async function syncWithFile(handle, { requestPermission = false } = {}) {
    if (!handle) {
      return;
    }
    if (syncingRef.current) {
      syncAgainRef.current = true;
      return;
    }

    syncingRef.current = true;
    try {
      const permission = await checkPermission(handle, { request: requestPermission });
      if (permission !== "granted") {
        setSyncStatus({
          kind: "needs-permission",
          text: `Allow access to ${handle.name} to keep syncing.`,
        });
        return;
      }

      const text = await readFile(handle);
      const fileQuests = text.trim() ? parseQuestFile(text) : null;
      const fileHash = fileQuests ? questsHash(fileQuests.quests, fileQuests.settings) : null;
      const local = questsRef.current;
      const localHash = questsHash(local, appSettingsRef.current);
      const syncedHash = getSyncedHash();
      conflictQuestsRef.current = null;

      if (fileHash === localHash) {
        // Same content, but a file without a # Settings section gets one (with the default
        // blocker prompt) written in.
        if (!fileQuests.hasSettings && local.every((quest) => isValidMap(quest.settings))) {
          await writeFile(handle, serializeQuestsMarkdown(local, appSettingsRef.current));
        }
        setSyncedHash(localHash);
        setSyncStatus({ kind: "synced", text: `Up to date · ${timeNow()}` });
      } else if (!fileQuests || fileHash === syncedHash) {
        // Only this browser changed: save to the file.
        if (!local.every((quest) => isValidMap(quest.settings))) {
          return;
        }
        await writeFile(handle, serializeQuestsMarkdown(local, appSettingsRef.current));
        setSyncedHash(localHash);
        setSyncStatus({ kind: "synced", text: `Saved · ${timeNow()}` });
      } else if (localHash === syncedHash) {
        // Only the file changed (another device saved): load it.
        if (anyBusyRef.current) {
          setSyncStatus({
            kind: "waiting",
            text: "The file changed on another device. It will load when generating finishes.",
          });
          return;
        }
        applyFileQuests(fileQuests);
        setSyncedHash(fileHash);
        setSyncStatus({
          kind: "loaded",
          text: `Loaded changes from another device · ${timeNow()}`,
        });
      } else {
        conflictQuestsRef.current = fileQuests;
        setSyncStatus({
          kind: "conflict",
          text: `This browser and ${handle.name} both changed since they last synced. Choose which to keep; the other is replaced.`,
        });
      }
    } catch (error) {
      setSyncStatus({
        kind: "error",
        text: `Could not sync with ${handle.name}: ${error.message}`,
      });
    } finally {
      syncingRef.current = false;
      if (syncAgainRef.current) {
        syncAgainRef.current = false;
        setTimeout(() => syncWithFile(syncHandleRef.current), 0);
      }
    }
  }

  async function connectFile(pick) {
    setFileMessage("");
    setFileError("");

    let handle;
    try {
      handle = await pick();
    } catch (error) {
      if (error.name !== "AbortError") {
        setFileError(`Could not open the file: ${error.message}`);
      }
      return;
    }

    // A newly chosen file has no sync history, so any difference is resolved by asking.
    setSyncedHash(null);
    try {
      await checkPermission(handle, { request: true });
    } catch {
      // Asked again from the Reconnect button if needed.
    }
    const remembered = await saveHandle(handle);
    syncHandleRef.current = handle;
    setSyncHandle(handle);
    if (!remembered) {
      setFileMessage("This browser can't remember the file, so you'll pick it again next visit.");
    }
    await syncWithFile(handle);
  }

  async function disconnectFile() {
    await forgetHandle();
    syncHandleRef.current = null;
    conflictQuestsRef.current = null;
    setSyncHandle(null);
    setSyncStatus({ kind: "idle", text: "" });
  }

  function keepBrowserVersion() {
    // Treat the file as unchanged so this browser's quests are written over it.
    if (conflictQuestsRef.current) {
      const { quests: fileQuests, settings } = conflictQuestsRef.current;
      setSyncedHash(questsHash(fileQuests, settings));
    }
    syncWithFile(syncHandle);
  }

  function takeFileVersion() {
    // Treat this browser as unchanged so the file's quests are loaded.
    setSyncedHash(questsHash(questsRef.current, appSettingsRef.current));
    syncWithFile(syncHandle);
  }

  // Reconnect to the file remembered from the last visit.
  useEffect(() => {
    if (!FILE_SYNC_SUPPORTED) {
      return;
    }
    loadSavedHandle().then((handle) => {
      if (handle) {
        syncHandleRef.current = handle;
        setSyncHandle(handle);
      }
    });
  }, []);

  // Sync shortly after edits stop. Paused while a conflict waits for a choice.
  useEffect(() => {
    if (!syncHandle || syncStatus.kind === "conflict") {
      return undefined;
    }
    const timer = setTimeout(() => syncWithFile(syncHandle), SYNC_DELAY_MS);
    return () => clearTimeout(timer);
    // syncWithFile reads the latest quests through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quests, appSettings, syncHandle, syncStatus.kind]);

  // Pick up changes from other devices when returning to the app.
  useEffect(() => {
    function handleVisible() {
      if (document.visibilityState === "visible" && syncHandleRef.current) {
        syncWithFile(syncHandleRef.current);
      }
    }
    document.addEventListener("visibilitychange", handleVisible);
    window.addEventListener("focus", handleVisible);
    return () => {
      document.removeEventListener("visibilitychange", handleVisible);
      window.removeEventListener("focus", handleVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function updateQuest(id, update) {
    setQuests((current) => current.map((quest) => (quest.id === id ? update(quest) : quest)));
  }

  // Returns the id of a stop's item, first giving it one if it has none, so other stops can
  // link to it. Ids given since the last render are remembered so a second link
  // made before then reuses the same id.
  const givenItemIdsRef = useRef(new Map()); // card id -> item id
  function linkForeignItem(questId, cardId) {
    const card = questsRef.current
      .find((quest) => quest.id === questId)
      ?.cards.find((current) => current.id === cardId);
    if (!card) {
      return "";
    }

    const existing = card.itemId || givenItemIdsRef.current.get(cardId);
    if (existing) {
      return existing;
    }

    const itemId = newItemId(questsRef.current, givenItemIdsRef.current.values());
    givenItemIdsRef.current.set(cardId, itemId);
    updateQuest(questId, (quest) => ({
      ...quest,
      cards: quest.cards.map((current) =>
        current.id === cardId && !current.itemId ? { ...current, itemId } : current,
      ),
    }));
    return itemId;
  }

  function handleAddQuest() {
    let settings;
    try {
      settings = getDefaultSettings();
    } catch {
      settings = [...activeQuest.settings];
    }

    let number = quests.length + 1;
    while (isNameTaken(quests, `Quest ${number}`)) {
      number += 1;
    }

    const quest = toQuest({ name: `Quest ${number}`, settings, cards: [] });
    setQuests((current) => [...current, quest]);
    setActiveQuestId(quest.id);
  }

  function handleDeleteQuest(quest) {
    if (quests.length < 2) {
      return;
    }
    // Stops in other quests that link this quest's items keep their compound name as their
    // own item.
    const flattened = flattenLinksTo(quests, (current) => current.id === quest.id);
    const message =
      flattened.size > 0
        ? `Delete this quest? ${flattened.size} ${flattened.size === 1 ? "stop in another quest uses" : "stops in other quests use"} its items as foreign items. ${flattened.size === 1 ? "It keeps its" : "They keep their"} compound name as ${flattened.size === 1 ? "its" : "their"} own item, without foreign items.`
        : "Delete this quest?";
    if (!window.confirm(message)) {
      return;
    }

    const index = quests.findIndex((current) => current.id === quest.id);
    const remaining = quests
      .filter((current) => current.id !== quest.id)
      .map((current) => ({ ...current, cards: flattenCards(current.cards, flattened) }));
    setQuests(remaining);
    setActiveQuestId(remaining[Math.min(index, remaining.length - 1)].id);
  }

  function startRenamingTab(quest) {
    editingTabRef.current = quest.id;
    setEditingTabId(quest.id);
    setTabNameInput(quest.name);
    setTabEditError("");
  }

  function stopRenamingTab() {
    editingTabRef.current = "";
    setEditingTabId("");
    setTabNameInput("");
    setTabEditError("");
    setDescriptionEdit(null);
  }

  // An Events quest keeps its stops sorted by date, so switching to Events sorts them.
  function handleQuestTypeChange(questId, type) {
    updateQuest(questId, (quest) => ({
      ...quest,
      type,
      cards: type === "events" ? sortByDate(quest.cards) : quest.cards,
    }));
  }

  // Opens the quest card's name and description fields, focusing the one clicked.
  function openQuestCard(focus) {
    startRenamingTab(activeQuest);
    setDescriptionEdit({
      questId: activeQuest.id,
      original: activeQuest.description || "",
      focus,
    });
  }

  // Closes the quest card, undoing the name and description typed since it opened.
  function cancelQuestCard() {
    if (descriptionEdit) {
      const { questId, original } = descriptionEdit;
      updateQuest(questId, (quest) => ({ ...quest, description: original }));
    }
    stopRenamingTab();
  }

  const questCardOpen = editingTabId === activeQuest.id;
  const saveQuestCardRef = useRef(null);
  saveQuestCardRef.current = () => handleRenameTab(activeQuest);
  useEffect(() => {
    if (!editingTabId) {
      return undefined;
    }
    function handlePointerDown(event) {
      if (!questCardRef.current?.contains(event.target)) {
        saveQuestCardRef.current();
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [editingTabId]);

  function handleRenameTab(quest) {
    if (editingTabRef.current !== quest.id) {
      return;
    }

    const name = tabNameInput.trim();
    if (!name || name === quest.name) {
      stopRenamingTab();
      return;
    }

    if (isReservedQuestName(name)) {
      setTabEditError(`"${SETTINGS_HEADING}" is reserved for the quest file's settings.`);
      return;
    }
    if (isNameTaken(quests, name, quest.id)) {
      setTabEditError(`A quest named "${name}" already exists.`);
      return;
    }

    updateQuest(quest.id, (current) => ({ ...current, name }));
    stopRenamingTab();
  }

  function handleExport() {
    setFileMessage("");
    setFileError("");

    const markdown = serializeQuestsMarkdown(quests, appSettings);
    const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "quest.md";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    setFileMessage("Exported quest.md");
  }

  async function handleImport(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    setFileMessage("");
    setFileError("");

    try {
      const parsed = parseQuestFile(await file.text());
      const imported = toLoadedQuests(parsed.quests);
      setQuests(imported);
      setAppSettings(parsed.settings);
      setActiveQuestId(imported[0].id);
      setMapError("");
      stopRenamingTab();
      setFileMessage(
        `Imported ${imported.length} ${imported.length === 1 ? "quest" : "quests"} from ${file.name}`,
      );
    } catch (error) {
      setFileError(`Could not import ${file.name}: ${error.message}`);
    }
  }

  async function connectClaudeWith(readKeyText) {
    setClaudeError("");
    setClaudeConnecting(true);
    try {
      await connectClaude(await readKeyText());
    } catch (error) {
      setClaudeError(error.message);
    } finally {
      setClaudeConnecting(false);
    }
  }

  // Reads api.key through its remembered handle and connects. Without permission (and with
  // request false) it only remembers the handle, so the Reconnect button can ask for it.
  async function connectClaudeFromHandle(handle, { request }) {
    setSavedKeyHandle(handle);
    let permission;
    try {
      permission = await checkPermission(handle, { request, mode: "read" });
    } catch {
      permission = "prompt";
    }
    if (permission !== "granted") {
      if (request) {
        setClaudeError(`Allow access to ${handle.name} to connect Claude.`);
      }
      return;
    }

    await connectClaudeWith(async () => {
      try {
        return await readFile(handle);
      } catch (error) {
        if (error.name === "NotFoundError") {
          await deleteStoredHandle(CLAUDE_KEY_HANDLE);
          setSavedKeyHandle(null);
          throw new Error(`${handle.name} was moved or deleted. Choose it again.`);
        }
        throw error;
      }
    });
  }

  // Asks for the api.key file, remembers where it is when the browser allows, and connects.
  async function handleConnectClaude() {
    if (!FILE_SYNC_SUPPORTED) {
      claudeKeyInputRef.current?.click();
      return;
    }

    let handle;
    try {
      handle = await pickKeyFile();
    } catch (error) {
      if (error.name !== "AbortError") {
        setClaudeError(`Could not open the file: ${error.message}`);
      }
      return;
    }
    await storeHandle(CLAUDE_KEY_HANDLE, handle);
    await connectClaudeFromHandle(handle, { request: true });
  }

  // Fallback for browsers that can't remember files: the picked file is read once.
  function handleClaudeKeyFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) {
      connectClaudeWith(() => file.text());
    }
  }

  async function handleDisconnectClaude() {
    disconnectClaude();
    await deleteStoredHandle(CLAUDE_KEY_HANDLE);
    setSavedKeyHandle(null);
    setClaudeError("");
  }

  // Reconnect with the api.key remembered from the last visit, if access is still allowed.
  const claudeAutoConnectRef = useRef(false);
  useEffect(() => {
    // Once per page load (StrictMode runs effects twice in development).
    if (!FILE_SYNC_SUPPORTED || claudeAutoConnectRef.current) {
      return;
    }
    claudeAutoConnectRef.current = true;
    loadStoredHandle(CLAUDE_KEY_HANDLE).then((handle) => {
      if (handle && !getClaudeModel()) {
        connectClaudeFromHandle(handle, { request: false });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A sync conflict, lost file access, a sync error, or an error shown in the file controls.
  const fileIssue =
    ["conflict", "needs-permission", "error"].includes(syncStatus.kind) ||
    Boolean(fileError) ||
    Boolean(claudeError);
  useEffect(() => {
    if (fileIssue) {
      setFileControlsOpen(true);
    }
  }, [fileIssue]);

  // One line for the collapsed bar: an issue first, then what is connected.
  const fileControlsSummary = fileIssue
    ? syncStatus.kind === "conflict"
      ? "The quest file and this browser both changed"
      : syncStatus.kind === "needs-permission"
        ? "Access to the quest file was lost"
        : "Something went wrong with a file"
    : [
        syncHandle ? `Syncing with ${syncHandle.name}` : "Saved in this browser",
        claudeModel && "Claude connected",
      ]
        .filter(Boolean)
        .join(" · ");

  const fileControls = (
    <>
      <div className="load-controls">
        <button
          className="secondary-button load-button"
          type="button"
          disabled={anyBusy}
          onClick={() => importInputRef.current?.click()}
        >
          <FontAwesomeIcon icon={faFileImport} />
          Import
        </button>
        <input
          ref={importInputRef}
          type="file"
          accept=".md,.markdown,text/markdown,text/plain"
          hidden
          onChange={handleImport}
        />
        <button
          className="secondary-button load-button"
          type="button"
          disabled={!allMapsValid}
          onClick={handleExport}
        >
          <FontAwesomeIcon icon={faFileExport} />
          Export
        </button>
        <span>
          Changes are saved in this browser automatically. Import or export all quests as one
          Markdown file.
        </span>
      </div>
      {FILE_SYNC_SUPPORTED && (
        <div className="file-sync">
          {syncHandle ? (
            <>
              <div className="file-sync-row">
                <span className="file-sync-name">
                  <FontAwesomeIcon icon={faCloud} />
                  Syncing with <strong>{syncHandle.name}</strong>
                </span>
                <button
                  className="secondary-button load-button"
                  type="button"
                  onClick={disconnectFile}
                >
                  <FontAwesomeIcon icon={faLinkSlash} />
                  Stop syncing
                </button>
              </div>
              {syncStatus.text && (
                <p className={`file-sync-status is-${syncStatus.kind}`} role="status">
                  {syncStatus.text}
                </p>
              )}
              {syncStatus.kind === "needs-permission" && (
                <button
                  className="secondary-button load-button"
                  type="button"
                  onClick={() => syncWithFile(syncHandle, { requestPermission: true })}
                >
                  <FontAwesomeIcon icon={faRotate} />
                  Reconnect
                </button>
              )}
              {syncStatus.kind === "conflict" && (
                <div className="file-sync-row">
                  <button
                    className="secondary-button load-button"
                    type="button"
                    disabled={anyBusy}
                    onClick={keepBrowserVersion}
                  >
                    Keep this browser's version
                  </button>
                  <button
                    className="secondary-button load-button"
                    type="button"
                    disabled={anyBusy}
                    onClick={takeFileVersion}
                  >
                    Use the file's version
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="file-sync-row">
              <button
                className="secondary-button load-button"
                type="button"
                disabled={anyBusy}
                onClick={() => connectFile(pickExistingFile)}
              >
                <FontAwesomeIcon icon={faFolderOpen} />
                Open quest file…
              </button>
              {NEW_FILE_SUPPORTED && (
                <button
                  className="secondary-button load-button"
                  type="button"
                  disabled={!allMapsValid}
                  onClick={() => connectFile(pickNewFile)}
                >
                  <FontAwesomeIcon icon={faFileCirclePlus} />
                  Save to new file…
                </button>
              )}
              <span>
                Keep your quests in a file, for example in a Google Drive folder, that saves
                automatically and picks up changes from your other devices.
              </span>
            </div>
          )}
        </div>
      )}
      <div className="claude-controls">
        {claudeModel ? (
          <>
            <span className="file-sync-name">
              <FontAwesomeIcon icon={faPlug} />
              Connected to Claude · <strong>{claudeModel}</strong>
            </span>
            <button
              className="secondary-button load-button"
              type="button"
              disabled={anyBusy}
              onClick={handleDisconnectClaude}
            >
              <FontAwesomeIcon icon={faPlugCircleXmark} />
              Disconnect Claude
            </button>
          </>
        ) : (
          <>
            {savedKeyHandle && (
              <button
                className="secondary-button load-button"
                type="button"
                disabled={claudeConnecting || anyBusy}
                onClick={() => connectClaudeFromHandle(savedKeyHandle, { request: true })}
              >
                {claudeConnecting ? (
                  <span className="spinner" aria-hidden="true" />
                ) : (
                  <FontAwesomeIcon icon={faRotate} />
                )}
                {claudeConnecting ? "Connecting…" : "Reconnect Claude"}
              </button>
            )}
            <button
              className="secondary-button load-button"
              type="button"
              disabled={claudeConnecting || anyBusy}
              onClick={handleConnectClaude}
            >
              {claudeConnecting && !savedKeyHandle ? (
                <span className="spinner" aria-hidden="true" />
              ) : (
                <FontAwesomeIcon icon={faPlug} />
              )}
              {claudeConnecting && !savedKeyHandle
                ? "Connecting…"
                : savedKeyHandle
                  ? "Choose another key file…"
                  : "Connect Claude"}
            </button>
            <span>
              {savedKeyHandle
                ? `Uses ${savedKeyHandle.name} from your last visit; the browser asks once to allow reading it.`
                : FILE_SYNC_SUPPORTED
                  ? "Pick your api.key file to send suggestions and blockers to Claude instead of the local model. Its location is remembered for next time; the key itself is not stored."
                  : "Pick your api.key file to send suggestions and blockers to Claude instead of the local model. The key stays in this tab and is forgotten on reload."}
            </span>
          </>
        )}
        <input
          ref={claudeKeyInputRef}
          type="file"
          // No accept filter: mobile pickers filter by MIME type and grey out .key files.
          hidden
          onChange={handleClaudeKeyFile}
        />
      </div>
      {claudeError && (
        <p className="inline-error" role="alert">
          {claudeError}
        </p>
      )}
      {fileMessage && (
        <p className="save-message file-message" role="status">
          {fileMessage}
        </p>
      )}
      {fileError && (
        <p className="inline-error" role="alert">
          {fileError}
        </p>
      )}
    </>
  );

  return (
    <main className="app">
      <div className="workspace">
        <section
          className={`file-controls${fileControlsOpen ? " is-open" : ""}${fileIssue ? " has-issue" : ""}`}
          aria-label="Import, export and file sync"
        >
          <button
            className="file-controls-toggle"
            type="button"
            aria-expanded={fileControlsOpen}
            aria-controls="file-controls-body"
            onClick={() => setFileControlsOpen((open) => !open)}
          >
            <span className="file-controls-title">Files &amp; connections</span>
            <span className="file-controls-summary">
              {fileIssue && <FontAwesomeIcon icon={faTriangleExclamation} />}
              {fileControlsSummary}
            </span>
            <FontAwesomeIcon className="file-controls-chevron" icon={faChevronDown} />
          </button>
          {fileControlsOpen && (
            <div className="file-controls-body" id="file-controls-body">
              {fileControls}
            </div>
          )}
        </section>

        <header className="page-header">
          <div>
            <p className="eyebrow page-title">
              The Quest System
              <button
                className="guide-button"
                type="button"
                aria-label="How the Quest System works"
                title="How the Quest System works"
                aria-haspopup="dialog"
                onClick={() => setGuideOpen(true)}
              >
                <FontAwesomeIcon icon={faCircleQuestion} />
              </button>
            </p>
          </div>
        </header>
        <GuideDialog open={guideOpen} onClose={() => setGuideOpen(false)} />

        <nav className="quest-tabs" aria-label="Quests">
          {quests.map((quest) => {
            const isActive = quest.id === activeQuest.id;

            return (
              <div className={`quest-tab${isActive ? " is-active" : ""}`} key={quest.id}>
                <button
                  className="quest-tab-select"
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setActiveQuestId(quest.id)}
                >
                  {quest.name}
                </button>
              </div>
            );
          })}
          <button className="quest-tab-add" type="button" onClick={handleAddQuest}>
            <FontAwesomeIcon icon={faPlus} />
            New quest
          </button>
        </nav>

        {/* Closed, the card shows the quest name, and the description if there is one. Clicking
            either opens the card: a name field and a description field (to add one, if empty).
            It saves and closes on Enter, the check button, a click outside or tabbing out;
            Escape cancels both. */}
        <section
          className="map-builder quest-name-panel"
          aria-label="Quest name"
          ref={questCardRef}
          onBlur={(event) => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
              handleRenameTab(activeQuest);
            }
          }}
        >
          <div className="map-builder-setting">
            <span className="map-builder-label" id="quest-name-label">
              Quest
            </span>
            {questCardOpen ? (
              <form
                className="map-builder-edit"
                autoComplete="off"
                onSubmit={(event) => {
                  event.preventDefault();
                  handleRenameTab(activeQuest);
                }}
              >
                <input
                  autoComplete="off"
                  aria-labelledby="quest-name-label"
                  value={tabNameInput}
                  onChange={(event) => {
                    setTabNameInput(event.target.value);
                    setTabEditError("");
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      cancelQuestCard();
                    }
                  }}
                  autoFocus={descriptionEdit?.focus !== "description"}
                />
                <button
                  className="map-cell-icon-button"
                  type="submit"
                  aria-label="Save quest name and description"
                  title="Save"
                  onMouseDown={(event) => event.preventDefault()}
                >
                  <FontAwesomeIcon icon={faCheck} />
                </button>
              </form>
            ) : (
              <button
                className="map-builder-value editable-display"
                type="button"
                aria-label={`Quest name: ${activeQuest.name}. Click to edit`}
                title="Click to edit"
                onClick={() => openQuestCard("name")}
              >
                <strong>{activeQuest.name}</strong>
                <FontAwesomeIcon className="editable-display-icon" icon={faPen} />
              </button>
            )}
          </div>
          {(questCardOpen || activeQuest.description?.trim()) && (
            <div className="quest-description">
              <label className="map-builder-label" htmlFor={`quest-description-${activeQuest.id}`}>
                Description
              </label>
              {questCardOpen ? (
                // Saves as you type; Escape restores the description from before the card opened.
                <input
                  autoComplete="off"
                  id={`quest-description-${activeQuest.id}`}
                  value={activeQuest.description || ""}
                  onChange={(event) =>
                    updateQuest(activeQuest.id, (quest) => ({
                      ...quest,
                      description: event.target.value,
                    }))
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      handleRenameTab(activeQuest);
                    } else if (event.key === "Escape") {
                      cancelQuestCard();
                    }
                  }}
                  placeholder="Add a quick description of this quest…"
                  autoFocus={descriptionEdit?.focus === "description"}
                />
              ) : (
                <button
                  className="editable-display quest-description-display"
                  id={`quest-description-${activeQuest.id}`}
                  type="button"
                  title="Click to edit"
                  onClick={() => openQuestCard("description")}
                >
                  <span>{activeQuest.description.trim()}</span>
                  <FontAwesomeIcon className="editable-display-icon" icon={faPen} />
                </button>
              )}
            </div>
          )}
          {/* The quest type applies as soon as it is picked; Escape does not undo it. */}
          {questCardOpen && (
            <div className="quest-type">
              <label className="map-builder-label" htmlFor={`quest-type-${activeQuest.id}`}>
                Type
              </label>
              <select
                id={`quest-type-${activeQuest.id}`}
                value={activeQuest.type || DEFAULT_QUEST_TYPE}
                onChange={(event) => handleQuestTypeChange(activeQuest.id, event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    cancelQuestCard();
                  }
                }}
              >
                {QUEST_TYPES.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </section>
        {tabEditError && (
          <p className="inline-error" role="alert">
            {tabEditError}
          </p>
        )}
        {mapError && (
          <p className="inline-error" role="alert">
            {mapError}
          </p>
        )}
        {storageError && (
          <p className="inline-error" role="alert">
            {storageError}
          </p>
        )}

        <QuestEditor
          key={activeQuest.id}
          quest={activeQuest}
          allQuests={quests}
          linkForeignItem={linkForeignItem}
          updateQuest={updateQuest}
          blockerPrompt={appSettings.blockerPrompt}
          setBlockerPrompt={(blockerPrompt) =>
            setAppSettings((current) => ({ ...current, blockerPrompt }))
          }
        />

        <footer className="quest-danger-zone">
          <button
            className="delete-quest-button"
            type="button"
            disabled={quests.length < 2 || isQuestBusy(activeQuest)}
            onClick={() => handleDeleteQuest(activeQuest)}
          >
            <FontAwesomeIcon icon={faTrashCan} />
            Delete quest
          </button>
          <span>
            {quests.length < 2
              ? "The only quest can't be deleted. Add another quest first."
              : `Removes "${activeQuest.name}" with its map and route.`}
          </span>
        </footer>
      </div>

      <AppFooter />
    </main>
  );
}
