import { useEffect, useRef, useState } from "react";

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

async function getJson(url) {
  const response = await fetch(url);
  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error || "The request failed");
  }

  return result;
}

export default function App() {
  const [settings, setSettings] = useState([]);
  const [mapLoading, setMapLoading] = useState(true);
  const [mapError, setMapError] = useState("");
  const [itemsInput, setItemsInput] = useState("");
  const [cards, setCards] = useState([]);
  const [placing, setPlacing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [saveError, setSaveError] = useState("");
  const [loadMessage, setLoadMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [insertAfterId, setInsertAfterId] = useState("");
  const [newItemInput, setNewItemInput] = useState("");
  const [activeStopIndex, setActiveStopIndex] = useState(-1);
  const [expandedNotesId, setExpandedNotesId] = useState("");
  const generationRef = useRef(0);

  useEffect(() => {
    let active = true;

    getJson("/api/map")
      .then(({ settings: loadedSettings }) => {
        if (
          !Array.isArray(loadedSettings) ||
          loadedSettings.length !== 9 ||
          loadedSettings.some(
            (setting) => typeof setting !== "string" || !setting.trim(),
          ) ||
          new Set(loadedSettings).size !== 9
        ) {
          throw new Error("The Map section must contain nine distinct settings.");
        }

        if (active) {
          setSettings(loadedSettings);
        }
      })
      .catch((error) => {
        if (active) {
          setMapError(error.message);
        }
      })
      .finally(() => {
        if (active) {
          setMapLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  function updateCard(id, changes) {
    setCards((current) =>
      current.map((card) => (card.id === id ? { ...card, ...changes } : card)),
    );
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
    setItemsInput(updatedCards.map((card) => card.item).join(", "));
    setSaveMessage("");
    setSaveError("");
  }

  async function assignSetting(card) {
    updateCard(card.id, { settingLoading: true, settingError: "" });

    try {
      const { setting } = await postJson("/api/placement", {
        item: card.item,
        settings,
      });

      if (!settings.includes(setting)) {
        throw new Error("The model did not select a setting from the map.");
      }

      updateCard(card.id, { setting, settingLoading: false });
    } catch (error) {
      updateCard(card.id, {
        settingLoading: false,
        settingError: error.message,
      });
    }
  }

  async function handleGeneratePlacement(event) {
    event.preventDefault();
    const items = itemsInput
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    if (items.length === 0 || placing || settings.length !== 9) {
      return;
    }

    setSaveMessage("");
    setSaveError("");
    generationRef.current += 1;
    const generation = generationRef.current;
    const nextCards = items.map((item, index) => ({
      id: `${generation}-${index}`,
      item,
      setting: "",
      settingLoading: true,
      settingError: "",
      blocker: "",
      blockerLoading: false,
      blockerError: "",
      notes: "",
    }));

    setCards(nextCards);
    setActiveStopIndex(0);
    setPlacing(true);
    await Promise.all(nextCards.map((card) => assignSetting(card)));

    if (generationRef.current === generation) {
      setPlacing(false);
    }
  }

  async function handleGenerateBlocker(card, nextCard) {
    setSaveMessage("");
    setSaveError("");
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

  async function handleInsertItem(event, index) {
    event.preventDefault();
    const item = newItemInput.trim();
    if (!item) {
      return;
    }

    const updatedCards = cards.map((card) => ({ ...card }));
    updatedCards[index] = {
      ...updatedCards[index],
      blocker: "",
      blockerError: "",
    };

    generationRef.current += 1;
    const insertedCard = {
      id: `${generationRef.current}-insert`,
      item,
      setting: "",
      settingLoading: true,
      settingError: "",
      blocker: "",
      blockerLoading: false,
      blockerError: "",
      notes: "",
    };
    updatedCards.splice(index + 1, 0, insertedCard);

    setCards(updatedCards);
    setActiveStopIndex((current) =>
      current < 0 ? 0 : current > index ? current + 1 : current,
    );
    setItemsInput(updatedCards.map((card) => card.item).join(", "));
    setInsertAfterId("");
    setNewItemInput("");
    setSaveMessage("");
    setSaveError("");
    await assignSetting(insertedCard);
  }

  async function handleSaveQuest() {
    setSaving(true);
    setSaveMessage("");
    setSaveError("");

    try {
      const { filename } = await postJson("/api/save", {
        cards: cards.map(({ item, setting, blocker, notes }) => ({
          item,
          setting,
          blocker,
          notes,
        })),
        settings,
      });
      setSaveMessage(`Saved to ${filename}`);
    } catch (error) {
      setSaveError(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleLoadQuest() {
    setLoadingSaved(true);
    setLoadMessage("");
    setLoadError("");

    try {
      const { cards: savedCards } = await getJson("/api/load");
      if (
        !Array.isArray(savedCards) ||
        savedCards.length === 0 ||
        savedCards.some(
          (card) =>
            typeof card.item !== "string" ||
            !card.item.trim() ||
            !settings.includes(card.setting),
        )
      ) {
        throw new Error("The saved quest contains invalid items or settings.");
      }

      generationRef.current += 1;
      const generation = generationRef.current;
      const restoredCards = savedCards.map((card, index) => ({
        id: `${generation}-${index}`,
        item: card.item,
        setting: card.setting,
        settingLoading: false,
        settingError: "",
        blocker: card.blocker || "",
        blockerLoading: false,
        blockerError: "",
        notes: card.notes || "",
      }));

      setCards(restoredCards);
      setActiveStopIndex(0);
      setItemsInput(restoredCards.map((card) => card.item).join(", "));
      setSaveMessage("");
      setSaveError("");
      setLoadMessage(`Loaded ${restoredCards.length} stops from saved-quest.md`);
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoadingSaved(false);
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
          {settings.map((setting, index) => (
            <div
              className={`map-cell${activeStop?.setting === setting ? " is-active" : ""}`}
              key={`${setting}-${index}`}
              aria-current={activeStop?.setting === setting ? "location" : undefined}
            >
              <span>{setting}</span>
            </div>
          ))}
        </section>
        {mapLoading && <p className="map-status">Loading map from saved-quest.md…</p>}
        {mapError && (
          <p className="inline-error" role="alert">
            Could not load the map from saved-quest.md: {mapError}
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
            </button>
          </div>
          {activeStop ? (
            <div className="active-stop-summary" aria-live="polite">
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
                      (activeStop.settingLoading ? "Finding setting…" : "Choose a setting")}
                  </strong>
                </div>
              </div>
              {activeStop.blocker && (
                <div className="summary-blocker">
                  <span>Blocker</span>
                  <p>{activeStop.blocker}</p>
                </div>
              )}
              <div className="summary-notes">
                <button
                  className="summary-notes-toggle"
                  type="button"
                  aria-expanded={expandedNotesId === activeStop.id}
                  aria-controls={`summary-notes-${activeStop.id}`}
                  aria-label={
                    expandedNotesId === activeStop.id ? "Hide notes" : "Show notes"
                  }
                  onClick={() =>
                    setExpandedNotesId((current) =>
                      current === activeStop.id ? "" : activeStop.id,
                    )
                  }
                >
                  <span aria-hidden="true">
                    {expandedNotesId === activeStop.id ? "↑" : "↓"}
                  </span>
                  Notes
                </button>
                <p
                  className="summary-notes-text"
                  id={`summary-notes-${activeStop.id}`}
                  hidden={expandedNotesId !== activeStop.id}
                >
                  {activeStop.notes?.trim() || "No notes for this stop."}
                </p>
              </div>
            </div>
          ) : (
            <p className="navigation-empty">
              Generate a route or load a saved quest to navigate its stops.
            </p>
          )}
        </section>

        <form className="items-form" onSubmit={handleGeneratePlacement}>
          <label htmlFor="items">Your items, in route order</label>
          <div className="input-row">
            <input
              id="items"
              value={itemsInput}
              onChange={(event) => setItemsInput(event.target.value)}
              placeholder="broom, blueberry, candle..."
              required
            />
            <button
              type="submit"
              disabled={
                placing ||
                loadingSaved ||
                saving ||
                mapLoading ||
                Boolean(mapError) ||
                Boolean(insertAfterId) ||
                cards.some((card) => card.settingLoading || card.blockerLoading)
              }
            >
              {placing ? "Finding settings…" : "Generate placement"}
            </button>
          </div>
          <p className="field-hint">
            Separate items with commas. Each item is matched to one map setting.
          </p>
        </form>

        <div className="load-controls">
          <button
            className="secondary-button load-button"
            type="button"
            disabled={
              loadingSaved ||
              placing ||
              saving ||
              mapLoading ||
              Boolean(mapError) ||
              Boolean(insertAfterId) ||
              cards.some((card) => card.blockerLoading || card.settingLoading)
            }
            onClick={handleLoadQuest}
          >
            {loadingSaved ? "Loading…" : "Load saved quest"}
          </button>
          <span>Restores items and settings from saved-quest.md without calling the LLM.</span>
        </div>
        {loadMessage && (
          <p className="save-message" role="status">
            {loadMessage}
          </p>
        )}
        {loadError && (
          <p className="inline-error" role="alert">
            {loadError}
          </p>
        )}

        {cards.length > 0 && (
          <section className="route-section" aria-label="Generated placements">
            <div className="route-heading">
              <h2>Your route</h2>
              <div className="route-actions">
                <span>{cards.length} {cards.length === 1 ? "stop" : "stops"}</span>
                <button
                  className="save-button"
                  type="button"
                  disabled={
                    saving ||
                    loadingSaved ||
                    mapLoading ||
                    Boolean(mapError) ||
                    placing ||
                    Boolean(insertAfterId) ||
                    cards.some((card) => card.blockerLoading) ||
                    cards.some(
                      (card) =>
                        card.settingLoading || !card.setting || !card.item.trim(),
                    )
                  }
                  onClick={handleSaveQuest}
                >
                  {saving ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
            {saveMessage && (
              <p className="save-message" role="status">
                {saveMessage}
              </p>
            )}
            {saveError && (
              <p className="inline-error" role="alert">
                {saveError}
              </p>
            )}

            <div className="route-list">
              {cards.map((card, index) => {
                const nextCard = cards[(index + 1) % cards.length];

                return (
                  <article className="stop-card" key={card.id}>
                    <div className="stop-index">{String(index + 1).padStart(2, "0")}</div>
                    <div className="stop-content">
                      <p className="stop-kicker">ITEM</p>
                      <label className="item-field-label" htmlFor={`item-${card.id}`}>
                        Item
                      </label>
                      <input
                        className="item-editor"
                        id={`item-${card.id}`}
                        value={card.item}
                        onChange={(event) => handleItemChange(index, event.target.value)}
                        required
                        disabled={
                          placing ||
                          loadingSaved ||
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
                              setSaveMessage("");
                              setSaveError("");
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
                        {card.settingError && (
                          <button
                            className="secondary-button retry-button"
                            type="button"
                            onClick={() => assignSetting(card)}
                          >
                            Retry
                          </button>
                        )}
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
                          {card.blockerLoading
                            ? "Generating blocker…"
                            : card.blocker
                              ? "Regenerate blocker"
                              : "Generate Blocker"}
                        </button>
                        {card.blocker && (
                          <div className="blocker-result" aria-live="polite">
                            <span>BLOCKER</span>
                            <textarea
                              className="blocker-editor"
                              aria-label={`Blocker for ${card.item}`}
                              value={card.blocker}
                              onChange={(event) => {
                                setSaveMessage("");
                                setSaveError("");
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
                        className="notes-editor"
                        id={`notes-${card.id}`}
                        value={card.notes || ""}
                        onChange={(event) => {
                          setSaveMessage("");
                          setSaveError("");
                          updateCard(card.id, { notes: event.target.value });
                        }}
                        rows={2}
                      />

                      <button
                        className="secondary-button insert-button"
                        type="button"
                        disabled={
                          placing ||
                          loadingSaved ||
                          saving ||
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
                        Insert item after
                      </button>
                      {insertAfterId === card.id && (
                        <form
                          className="insert-form"
                          onSubmit={(event) => handleInsertItem(event, index)}
                        >
                          <label htmlFor={`new-item-${card.id}`}>
                            New item after {card.item}
                          </label>
                          <div className="insert-form-row">
                            <input
                              id={`new-item-${card.id}`}
                              value={newItemInput}
                              onChange={(event) => setNewItemInput(event.target.value)}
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
