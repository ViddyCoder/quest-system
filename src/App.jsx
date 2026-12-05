import { useEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCheck,
  faFileExport,
  faFileImport,
  faPen,
  faPlus,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import defaultQuestMarkdown from "../saved-quest.md?raw";
import {
  isValidMap,
  parseQuestsMarkdown,
  serializeQuestsMarkdown,
} from "./questMarkdown";
import QuestEditor, { toCards } from "./QuestEditor";

const STORAGE_KEY = "quest-system:quest";
let nextQuestId = 0;

function toQuest({ name, settings, cards }) {
  nextQuestId += 1;
  return { id: `quest-${nextQuestId}`, name, settings, cards: toCards(cards) };
}

function getDefaultSettings() {
  return parseQuestsMarkdown(defaultQuestMarkdown)[0].settings;
}

function loadInitialQuests() {
  let storedError = "";

  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) {
      return { quests: parseQuestsMarkdown(stored).map(toQuest), error: "" };
    }
  } catch (error) {
    storedError = error.message;
  }

  try {
    return {
      quests: [toQuest({ name: "Map 1", settings: getDefaultSettings(), cards: [] })],
      error: storedError
        ? `The quest stored in this browser could not be read (${storedError}). Started from the default map.`
        : "",
    };
  } catch (error) {
    return {
      quests: [toQuest({ name: "Map 1", settings: [], cards: [] })],
      error: `Could not load the default map from saved-quest.md: ${error.message}`,
    };
  }
}

function isNameTaken(quests, name, exceptId) {
  return quests.some(
    (quest) => quest.id !== exceptId && quest.name.toLowerCase() === name.toLowerCase(),
  );
}

function isQuestBusy(quest) {
  return quest.cards.some((card) => card.settingLoading || card.blockerLoading);
}

export default function App() {
  const [initial] = useState(loadInitialQuests);
  const [quests, setQuests] = useState(initial.quests);
  const [activeQuestId, setActiveQuestId] = useState(initial.quests[0].id);
  const [mapError, setMapError] = useState(initial.error);
  const [storageError, setStorageError] = useState("");
  const [fileMessage, setFileMessage] = useState("");
  const [fileError, setFileError] = useState("");
  const [editingTabId, setEditingTabId] = useState("");
  const [tabNameInput, setTabNameInput] = useState("");
  const [tabEditError, setTabEditError] = useState("");
  // Tracks the tab being renamed so a blur fired after Enter or Escape is ignored.
  const editingTabRef = useRef("");
  const importInputRef = useRef(null);

  const activeQuest = quests.find((quest) => quest.id === activeQuestId) || quests[0];
  const allMapsValid = quests.every((quest) => isValidMap(quest.settings));
  const anyBusy = quests.some(isQuestBusy);

  // Persist every change to localStorage in the same Markdown format used by Import/Export.
  useEffect(() => {
    if (!allMapsValid) {
      return;
    }

    try {
      window.localStorage.setItem(STORAGE_KEY, serializeQuestsMarkdown(quests));
      setStorageError("");
    } catch (error) {
      setStorageError(`Changes could not be saved in this browser: ${error.message}`);
    }
  }, [quests, allMapsValid]);

  function updateQuest(id, update) {
    setQuests((current) => current.map((quest) => (quest.id === id ? update(quest) : quest)));
  }

  function handleAddMap() {
    let settings;
    try {
      settings = getDefaultSettings();
    } catch {
      settings = [...activeQuest.settings];
    }

    let number = quests.length + 1;
    while (isNameTaken(quests, `Map ${number}`)) {
      number += 1;
    }

    const quest = toQuest({ name: `Map ${number}`, settings, cards: [] });
    setQuests((current) => [...current, quest]);
    setActiveQuestId(quest.id);
  }

  function handleDeleteMap(quest) {
    if (quests.length < 2 || !window.confirm("Delete this map?")) {
      return;
    }

    const index = quests.findIndex((current) => current.id === quest.id);
    const remaining = quests.filter((current) => current.id !== quest.id);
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
  }

  function handleRenameTab(quest) {
    if (editingTabRef.current !== quest.id) {
      return;
    }

    const name = tabNameInput.trim();
    if (!name || name === quest.name) {
      stopRenamingTab();
      return;
    }

    if (isNameTaken(quests, name, quest.id)) {
      setTabEditError(`A map named "${name}" already exists.`);
      return;
    }

    updateQuest(quest.id, (current) => ({ ...current, name }));
    stopRenamingTab();
  }

  function handleExport() {
    setFileMessage("");
    setFileError("");

    const markdown = serializeQuestsMarkdown(quests);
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
      const imported = parseQuestsMarkdown(await file.text()).map(toQuest);
      setQuests(imported);
      setActiveQuestId(imported[0].id);
      setMapError("");
      stopRenamingTab();
      setFileMessage(
        `Imported ${imported.length} ${imported.length === 1 ? "map" : "maps"} from ${file.name}`,
      );
    } catch (error) {
      setFileError(`Could not import ${file.name}: ${error.message}`);
    }
  }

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
          Changes are saved in this browser automatically. Import or export all maps as one
          Markdown file.
        </span>
      </div>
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
        <header className="page-header">
          <div>
            <p className="eyebrow">The Quest System</p>
            <h1>Build your route</h1>
          </div>
          <span className="map-label">3 × 3 permanent map</span>
        </header>

        <nav className="map-tabs" aria-label="Maps">
          {quests.map((quest) => {
            const isActive = quest.id === activeQuest.id;

            if (quest.id === editingTabId) {
              return (
                <form
                  className="map-tab is-active"
                  key={quest.id}
                  autoComplete="off"
                  onSubmit={(event) => {
                    event.preventDefault();
                    handleRenameTab(quest);
                  }}
                >
                  <input
                    className="map-tab-input"
                    autoComplete="off"
                    aria-label={`Rename ${quest.name}`}
                    value={tabNameInput}
                    onChange={(event) => {
                      setTabNameInput(event.target.value);
                      setTabEditError("");
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        stopRenamingTab();
                      }
                    }}
                    onBlur={() => handleRenameTab(quest)}
                    autoFocus
                  />
                  <button
                    className="map-tab-icon"
                    type="submit"
                    aria-label="Save map name"
                    title="Save name"
                    onMouseDown={(event) => event.preventDefault()}
                  >
                    <FontAwesomeIcon icon={faCheck} />
                  </button>
                </form>
              );
            }

            return (
              <div className={`map-tab${isActive ? " is-active" : ""}`} key={quest.id}>
                <button
                  className="map-tab-select"
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setActiveQuestId(quest.id)}
                >
                  {quest.name}
                </button>
                {isActive && (
                  <>
                    <button
                      className="map-tab-icon"
                      type="button"
                      aria-label={`Rename ${quest.name}`}
                      title="Rename map"
                      onClick={() => startRenamingTab(quest)}
                    >
                      <FontAwesomeIcon icon={faPen} />
                    </button>
                    <button
                      className="map-tab-icon"
                      type="button"
                      aria-label={`Delete ${quest.name}`}
                      title="Delete map"
                      disabled={quests.length < 2 || isQuestBusy(quest)}
                      onClick={() => handleDeleteMap(quest)}
                    >
                      <FontAwesomeIcon icon={faXmark} />
                    </button>
                  </>
                )}
              </div>
            );
          })}
          <button className="map-tab-add" type="button" onClick={handleAddMap}>
            <FontAwesomeIcon icon={faPlus} />
            New map
          </button>
        </nav>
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
          updateQuest={updateQuest}
          fileControls={fileControls}
        />
      </div>
    </main>
  );
}
