import { useEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faBackwardFast,
  faChevronLeft,
  faCheck,
  faChevronRight,
  faFileExport,
  faFileImport,
  faPen,
  faPlus,
  faWandMagicSparkles,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import defaultQuestMarkdown from "../saved-quest.md?raw";
import {
  isValidMap,
  parseQuestMarkdown,
  serializeQuestMarkdown,
} from "./questMarkdown";

const STORAGE_KEY = "quest-system:quest";

const EMPTY_STOP = { item: "", setting: "", blocker: "", notes: "" };

// Converts parsed stops into editable cards; a quest with no stops starts with one empty card.
function toCards(stops, generation) {
  return (stops.length > 0 ? stops : [EMPTY_STOP]).map((stop, index) => ({
    id: `${generation}-${index}`,
    item: stop.item,
    setting: stop.setting || "",
    settingLoading: false,
    settingError: "",
    blocker: stop.blocker || "",
    blockerLoading: false,
    blockerError: "",
    notes: stop.notes || "",
  }));
}

function loadInitialQuest() {
  let storedError = "";

  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) {
      return { ...parseQuestMarkdown(stored), error: "" };
    }
  } catch (error) {
    storedError = error.message;
  }

  try {
    const { settings } = parseQuestMarkdown(defaultQuestMarkdown);
    return {
      settings,
      cards: [],
      error: storedError
        ? `The quest stored in this browser could not be read (${storedError}). Started from the default map.`
        : "",
    };
  } catch (error) {
    return {
      settings: [],
      cards: [],
      error: `Could not load the default map from saved-quest.md: ${error.message}`,
    };
  }
}

async function postJson(url, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error || "The request failed");
  }

  return result;
}

export default function App() {
  const [initialQuest] = useState(loadInitialQuest);
  const [settings, setSettings] = useState(initialQuest.settings);
  const [mapError, setMapError] = useState(initialQuest.error);
  const [cards, setCards] = useState(() => toCards(initialQuest.cards, 0));
  const [fileMessage, setFileMessage] = useState("");
  const [fileError, setFileError] = useState("");
  const [storageError, setStorageError] = useState("");
  const [insertAfterId, setInsertAfterId] = useState("");
  const [newItemInput, setNewItemInput] = useState("");
  const [activeStopIndex, setActiveStopIndex] = useState(0);
  const [selectedCellIndex, setSelectedCellIndex] = useState(-1);
  const [editingCellIndex, setEditingCellIndex] = useState(-1);
  const [cellNameInput, setCellNameInput] = useState("");
  const [cellEditError, setCellEditError] = useState("");
  // Tracks the cell being renamed so a blur fired after Enter or Escape is ignored.
  const editingCellRef = useRef(-1);
  const generationRef = useRef(0);
  const importInputRef = useRef(null);

  const mapReady = isValidMap(settings);
  const busy =
    Boolean(insertAfterId) ||
    cards.some((card) => card.settingLoading || card.blockerLoading);

  // Persist every change to localStorage in the same Markdown format used by Import/Export.
  useEffect(() => {
    if (!mapReady) {
      return;
    }

    try {
      window.localStorage.setItem(STORAGE_KEY, serializeQuestMarkdown(settings, cards));
      setStorageError("");
    } catch (error) {
      setStorageError(`Changes could not be saved in this browser: ${error.message}`);
    }
  }, [settings, cards, mapReady]);

  function updateCard(id, changes) {
    setCards((current) =>
      current.map((card) => (card.id === id ? { ...card, ...changes } : card)),
    );
  }

  function handleDeleteStop(index) {
    if (!window.confirm("Delete this stop?")) {
      return;
    }

    const deletedId = cards[index].id;
    let remainingCards = cards.filter((_, cardIndex) => cardIndex !== index);

    if (remainingCards.length === 0) {
      generationRef.current += 1;
      remainingCards = toCards([], generationRef.current);
    } else {
      // The previous stop's blocker was cleared by the deleted item, so it no longer applies.
      const previousIndex = (index - 1 + remainingCards.length) % remainingCards.length;
      remainingCards[previousIndex] = {
        ...remainingCards[previousIndex],
        blocker: "",
        blockerError: "",
      };
    }

    setCards(remainingCards);
    setActiveStopIndex((current) =>
      Math.min(current > index ? current - 1 : current, remainingCards.length - 1),
    );
    if (insertAfterId === deletedId) {
      setInsertAfterId("");
      setNewItemInput("");
    }
  }

  function handleSelectCell(index) {
    if (editingCellIndex >= 0) {
      return;
    }
    setSelectedCellIndex((current) => (current === index ? -1 : index));
  }

  function startEditingCell(index) {
    setSelectedCellIndex(index);
    editingCellRef.current = index;
    setEditingCellIndex(index);
    setCellNameInput(settings[index]);
    setCellEditError("");
  }

  function stopEditingCell() {
    editingCellRef.current = -1;
    setEditingCellIndex(-1);
    setCellNameInput("");
    setCellEditError("");
  }

  // Renames a map cell and moves every stop that used the old name onto the new one.
  function handleRenameCell(index) {
    if (editingCellRef.current !== index) {
      return;
    }

    const oldName = settings[index];
    const newName = cellNameInput.trim();

    if (!newName || newName === oldName) {
      stopEditingCell();
      return;
    }

    const duplicate = settings.some(
      (setting, settingIndex) =>
        settingIndex !== index && setting.toLowerCase() === newName.toLowerCase(),
    );
    if (duplicate) {
      setCellEditError(`"${newName}" is already on the map.`);
      return;
    }

    setSettings((current) =>
      current.map((setting, settingIndex) => (settingIndex === index ? newName : setting)),
    );
    setCards((current) =>
      current.map((card) =>
        card.setting === oldName ? { ...card, setting: newName } : card,
      ),
    );
    stopEditingCell();
  }

  function handleEditActiveStop() {
    if (!activeStop) {
      return;
    }

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(`stop-${activeStop.id}`)?.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    });
    document.getElementById(`item-${activeStop.id}`)?.focus({ preventScroll: true });
  }

  function handleItemChange(index, item) {
    const updatedCards = cards.map((card) => ({ ...card }));
    const previousIndex = (index - 1 + updatedCards.length) % updatedCards.length;

    updatedCards[index] = {
      ...updatedCards[index],
      item,
      blocker: "",
      blockerError: "",
    };
    updatedCards[previousIndex] = {
      ...updatedCards[previousIndex],
      blocker: "",
      blockerError: "",
    };

    setCards(updatedCards);
  }

  async function handleSuggestSetting(card) {
    updateCard(card.id, { settingLoading: true, settingError: "" });

    try {
      const { setting } = await postJson("/api/placement", {
        item: card.item,
        settings,
      });

      if (!settings.includes(setting)) {
        throw new Error("The model did not select a setting from the map.");
      }

      updateCard(card.id, {
        setting,
        settingLoading: false,
        blocker: card.setting === setting ? card.blocker : "",
        blockerError: "",
      });
    } catch (error) {
      updateCard(card.id, {
        settingLoading: false,
        settingError: error.message,
      });
    }
  }

  async function handleGenerateBlocker(card, nextCard) {
    updateCard(card.id, { blockerLoading: true, blockerError: "", blocker: "" });

    try {
      const { blocker } = await postJson("/api/blocker", {
        item: card.item,
        nextItem: nextCard.item,
        setting: card.setting,
      });

      if (!blocker) {
        throw new Error("The model did not return a blocker.");
      }

      updateCard(card.id, { blocker, blockerLoading: false });
    } catch (error) {
      updateCard(card.id, {
        blockerLoading: false,
        blockerError: error.message,
      });
    }
  }

  function handleInsertItem(event, index) {
    event.preventDefault();
    const items = newItemInput
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (items.length === 0) {
      return;
    }

    generationRef.current += 1;
    const insertedCards = toCards(
      items.map((item) => ({ item })),
      `${generationRef.current}-insert`,
    );
    const updatedCards = [...cards];
    updatedCards.splice(index + 1, 0, ...insertedCards);

    setCards(updatedCards);
    setActiveStopIndex((current) =>
      current < 0 ? 0 : current > index ? current + insertedCards.length : current,
    );
    setInsertAfterId("");
    setNewItemInput("");
  }

  function handleExportQuest() {
    setFileMessage("");
    setFileError("");

    const markdown = serializeQuestMarkdown(settings, cards);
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

  async function handleImportQuest(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    setFileMessage("");
    setFileError("");

    try {
      const { settings: importedSettings, cards: importedCards } = parseQuestMarkdown(
        await file.text(),
      );

      generationRef.current += 1;
      const restoredCards = toCards(importedCards, generationRef.current);

      setSettings(importedSettings);
      setMapError("");
      setCards(restoredCards);
      setActiveStopIndex(0);
      setInsertAfterId("");
      setNewItemInput("");
      setFileMessage(
        `Imported ${restoredCards.length} ${restoredCards.length === 1 ? "stop" : "stops"} from ${file.name}`,
      );
    } catch (error) {
      setFileError(`Could not import ${file.name}: ${error.message}`);
    }
  }

  const activeStop = cards[activeStopIndex] || null;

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

        <section className="map-panel" aria-label="Quest map">
          {settings.map((setting, index) => {
            const isActive = activeStop?.setting === setting;
            const isSelected = selectedCellIndex === index;
            const isEditing = editingCellIndex === index;
            const className = [
              "map-cell",
              isActive && "is-active",
              isSelected && "is-selected",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <div
                className={className}
                key={index}
                aria-current={isActive ? "location" : undefined}
                onClick={() => handleSelectCell(index)}
              >
                {isEditing ? (
                  <form
                    className="map-cell-edit"
                    autoComplete="off"
                    onSubmit={(event) => {
                      event.preventDefault();
                      handleRenameCell(index);
                    }}
                  >
                    <input
                      autoComplete="off"
                      aria-label={`Rename ${setting}`}
                      value={cellNameInput}
                      onChange={(event) => {
                        setCellNameInput(event.target.value);
                        setCellEditError("");
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") {
                          stopEditingCell();
                        }
                      }}
                      onBlur={() => handleRenameCell(index)}
                      autoFocus
                    />
                    <button
                      className="map-cell-icon-button"
                      type="submit"
                      aria-label="Save name"
                      title="Save name"
                      onMouseDown={(event) => event.preventDefault()}
                    >
                      <FontAwesomeIcon icon={faCheck} />
                    </button>
                  </form>
                ) : (
                  <div className="map-cell-name">
                    <button
                      className="map-cell-select"
                      type="button"
                      aria-pressed={isSelected}
                      onClick={(event) => {
                        event.stopPropagation();
                        handleSelectCell(index);
                      }}
                    >
                      {setting}
                    </button>
                    {isSelected && (
                      <button
                        className="map-cell-icon-button"
                        type="button"
                        aria-label={`Rename ${setting}`}
                        title="Rename"
                        disabled={busy}
                        onClick={(event) => {
                          event.stopPropagation();
                          startEditingCell(index);
                        }}
                      >
                        <FontAwesomeIcon icon={faPen} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </section>
        {cellEditError && (
          <p className="inline-error" role="alert">
            {cellEditError}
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

        <section className="route-navigator" aria-label="Route navigation">
          <div className="route-navigation-buttons">
            <button
              className="navigation-button"
              type="button"
              disabled={!activeStop || activeStopIndex === 0}
              onClick={() => setActiveStopIndex(0)}
            >
              <FontAwesomeIcon icon={faBackwardFast} />
              Rewind
            </button>
            <button
              className="navigation-button"
              type="button"
              disabled={cards.length < 2}
              onClick={() =>
                setActiveStopIndex(
                  (current) => (current - 1 + cards.length) % cards.length,
                )
              }
            >
              <FontAwesomeIcon icon={faChevronLeft} />
              Previous
            </button>
            <button
              className="navigation-button navigation-next"
              type="button"
              disabled={cards.length < 2}
              onClick={() =>
                setActiveStopIndex((current) => (current + 1) % cards.length)
              }
            >
              Next
              <FontAwesomeIcon icon={faChevronRight} />
            </button>
            <button
              className="navigation-button"
              type="button"
              disabled={!activeStop}
              onClick={handleEditActiveStop}
            >
              <FontAwesomeIcon icon={faPen} />
              Edit
            </button>
          </div>
          {activeStop ? (
            <div className="active-stop-summary" aria-live="polite">
              <div className="summary-main">
                <div className="summary-details">
                  <span className="summary-position">
                    STOP {String(activeStopIndex + 1).padStart(2, "0")} / {cards.length}
                  </span>
                  <div className="summary-fields">
                    <div>
                      <span>Item</span>
                      <strong>{activeStop.item || "Unnamed item"}</strong>
                    </div>
                    <div>
                      <span>Setting</span>
                      <strong>
                        {activeStop.setting ||
                          (activeStop.settingLoading
                            ? "Finding setting…"
                            : "Choose a setting")}
                      </strong>
                    </div>
                  </div>
                </div>
                <div className="summary-aside">
                  {activeStop.blocker && (
                    <div className="summary-blocker">
                      <span>Blocker</span>
                      <p>{activeStop.blocker}</p>
                    </div>
                  )}
                  <div className="summary-blocker summary-notes">
                    <span>Notes</span>
                    <p>{activeStop.notes?.trim() || "No notes"}</p>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <p className="navigation-empty">
              Add a stop or import a quest file to navigate its stops.
            </p>
          )}
        </section>

        <div className="load-controls">
          <button
            className="secondary-button load-button"
            type="button"
            disabled={busy}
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
            onChange={handleImportQuest}
          />
          <button
            className="secondary-button load-button"
            type="button"
            disabled={!mapReady}
            onClick={handleExportQuest}
          >
            <FontAwesomeIcon icon={faFileExport} />
            Export
          </button>
          <span>Changes are saved in this browser automatically. Import or export a Markdown quest file.</span>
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

        {cards.length > 0 && (
          <section className="route-section" aria-label="Generated placements">
            <div className="route-heading">
              <h2>Your route</h2>
              <div className="route-actions">
                <span>{cards.length} {cards.length === 1 ? "stop" : "stops"}</span>
              </div>
            </div>

            <div className="route-list">
              {cards.map((card, index) => {
                const nextCard = cards[(index + 1) % cards.length];

                return (
                  <article className="stop-card" id={`stop-${card.id}`} key={card.id}>
                    <button
                      className="delete-stop-button"
                      type="button"
                      aria-label={`Delete stop ${index + 1}`}
                      title="Delete stop"
                      disabled={busy}
                      onClick={() => handleDeleteStop(index)}
                    >
                      <FontAwesomeIcon icon={faXmark} />
                    </button>
                    <div className="stop-index">{String(index + 1).padStart(2, "0")}</div>
                    <div className="stop-content">
                      <p className="stop-kicker">ITEM</p>
                      <label className="item-field-label" htmlFor={`item-${card.id}`}>
                        Item
                      </label>
                      <input
                        autoComplete="off"
                        className="item-editor"
                        id={`item-${card.id}`}
                        value={card.item}
                        onChange={(event) => handleItemChange(index, event.target.value)}
                        required
                        disabled={
                          cards.some(
                            (currentCard) =>
                              currentCard.settingLoading || currentCard.blockerLoading,
                          )
                        }
                      />

                      <label className="setting-label" htmlFor={`setting-${card.id}`}>
                        Setting
                      </label>
                      <div className="setting-row">
                        <select
                          id={`setting-${card.id}`}
                          value={card.setting}
                          onChange={(event) =>
                            {
                              updateCard(card.id, {
                                setting: event.target.value,
                                blocker: "",
                                blockerError: "",
                              });
                            }
                          }
                          disabled={card.settingLoading || card.blockerLoading}
                        >
                          <option value="">
                            {card.settingLoading ? "Finding a setting…" : "Choose a setting"}
                          </option>
                          {settings.map((setting) => (
                            <option key={setting} value={setting}>
                              {setting}
                            </option>
                          ))}
                        </select>
                        <button
                          className="secondary-button suggest-setting-button"
                          type="button"
                          disabled={
                            !card.item.trim() ||
                            !mapReady ||
                            card.settingLoading ||
                            card.blockerLoading
                          }
                          onClick={() => handleSuggestSetting(card)}
                        >
                          {card.settingLoading ? (
                            <>
                              <span className="spinner" aria-hidden="true" />
                              Suggesting…
                            </>
                          ) : (
                            <>
                              <FontAwesomeIcon icon={faWandMagicSparkles} />
                              Suggest setting
                            </>
                          )}
                        </button>
                      </div>

                      {card.settingError && (
                        <p className="inline-error" role="alert">
                          {card.settingError}
                        </p>
                      )}

                      <div className="blocker-area">
                        <button
                          className="blocker-button"
                          type="button"
                          disabled={
                            !card.setting ||
                            !card.item.trim() ||
                            !nextCard.item.trim() ||
                            card.blockerLoading ||
                            Boolean(insertAfterId)
                          }
                          onClick={() => handleGenerateBlocker(card, nextCard)}
                        >
                          {card.blockerLoading ? (
                            <>
                              <span className="spinner" aria-hidden="true" />
                              Generating blocker…
                            </>
                          ) : (
                            <>
                              <FontAwesomeIcon icon={faWandMagicSparkles} />
                              {card.blocker ? "Regenerate blocker" : "Generate Blocker"}
                            </>
                          )}
                        </button>
                        {card.blocker && (
                          <div className="blocker-result" aria-live="polite">
                            <span>BLOCKER</span>
                            <textarea
                              autoComplete="off"
                              className="blocker-editor"
                              aria-label={`Blocker for ${card.item}`}
                              value={card.blocker}
                              onChange={(event) => {
                                updateCard(card.id, { blocker: event.target.value });
                              }}
                              rows={3}
                            />
                            <small>
                              Cleared by next item: <strong>{nextCard.item}</strong>
                            </small>
                          </div>
                        )}
                        {card.blockerError && (
                          <p className="inline-error" role="alert">
                            {card.blockerError}
                          </p>
                        )}
                      </div>

                      <label className="notes-label" htmlFor={`notes-${card.id}`}>
                        Notes <span>Optional</span>
                      </label>
                      <textarea
                        autoComplete="off"
                        className="notes-editor"
                        id={`notes-${card.id}`}
                        value={card.notes || ""}
                        onChange={(event) => {
                          updateCard(card.id, { notes: event.target.value });
                        }}
                        rows={2}
                      />

                      <button
                        className="secondary-button insert-button"
                        type="button"
                        disabled={
                          !card.item.trim() ||
                          Boolean(insertAfterId && insertAfterId !== card.id) ||
                          cards.some(
                            (currentCard) =>
                              currentCard.settingLoading || currentCard.blockerLoading,
                          )
                        }
                        onClick={() => {
                          setInsertAfterId((current) =>
                            current === card.id ? "" : card.id,
                          );
                          setNewItemInput("");
                        }}
                      >
                        <FontAwesomeIcon icon={faPlus} />
                        Insert item after
                      </button>
                      {insertAfterId === card.id && (
                        <form
                          autoComplete="off"
                          className="insert-form"
                          onSubmit={(event) => handleInsertItem(event, index)}
                        >
                          <label htmlFor={`new-item-${card.id}`}>
                            New items after {card.item}
                          </label>
                          <div className="insert-form-row">
                            <input
                              autoComplete="off"
                              id={`new-item-${card.id}`}
                              value={newItemInput}
                              onChange={(event) => setNewItemInput(event.target.value)}
                              placeholder="lantern, rope, key…"
                              aria-describedby={`new-item-hint-${card.id}`}
                              autoFocus
                              required
                            />
                            <button
                              className="insert-confirm"
                              type="submit"
                              disabled={!newItemInput.trim()}
                            >
                              Insert
                            </button>
                            <button
                              className="secondary-button insert-cancel"
                              type="button"
                              onClick={() => {
                                setInsertAfterId("");
                                setNewItemInput("");
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                          <p className="insert-hint" id={`new-item-hint-${card.id}`}>
                            Separate items with commas to add several stops in order.
                          </p>
                        </form>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
