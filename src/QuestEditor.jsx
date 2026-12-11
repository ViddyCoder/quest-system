import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowDown,
  faArrowUp,
  faBackwardFast,
  faForwardFast,
  faCheck,
  faCopy,
  faChevronLeft,
  faChevronRight,
  faLightbulb,
  faMagnifyingGlass,
  faPen,
  faPlus,
  faRotateLeft,
  faSliders,
  faTrashCan,
  faWandMagicSparkles,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { LLM_ENABLED } from "./features";
import { newId } from "./ids";
import {
  calendarDayCode,
  calendarDayIndex,
  displayStopLabel,
  eventDateInputValue,
  firstCalendarQuest,
  formatDayCode,
  formatEventDate,
  isCalendarQuest,
  isEventsQuest,
  parseEventDate,
  shortEventDate,
  sortByDate,
} from "./calendar";
import { getClaudeModel, subscribeClaude } from "./llm/claude";
import { requestTask } from "./llm/requestTask";
import { DEFAULT_APP_SETTINGS, OWN_ITEM, isValidMap, parseParts } from "./questMarkdown";
import { compoundItem, flattenCards, flattenLinksTo, indexItemsById } from "./foreignItems";

const SNIPPET_RADIUS = 40;
const MAX_FOREIGN_SUGGESTIONS = 8;
// insertAfterId value for the first card's "Insert above" form (card ids look like "card-…").
const INSERT_AT_START = "start";
// The route list is windowed: only cards near the visible part of its scroll area are rendered.
const ESTIMATED_CARD_HEIGHT = 120;
const ESTIMATED_COMPACT_HEIGHT = 48; // an Events quest's compact route rows
const CARD_GAP = 8;
const OVERSCAN = 2; // cards rendered beyond each edge of the visible area

// The navigator's current stop for each quest, keyed by quest name: { [name]: stopIndex }.
const ACTIVE_STOPS_KEY = "quest-system:active-stops";

function readActiveStops() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(ACTIVE_STOPS_KEY) || "{}");
    return stored && typeof stored === "object" ? stored : {};
  } catch {
    return {};
  }
}

// Events quests whose route list shows the newest stops first, by quest name.
const NEWEST_FIRST_KEY = "quest-system:newest-first";

function readNewestFirst() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(NEWEST_FIRST_KEY) || "{}");
    return stored && typeof stored === "object" ? stored : {};
  } catch {
    return {};
  }
}

// Quests whose navigator editing card is open, by quest name, so a reload reopens it.
const INLINE_EDITING_KEY = "quest-system:inline-editing";

function readInlineEditing() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(INLINE_EDITING_KEY) || "{}");
    return stored && typeof stored === "object" ? stored : {};
  } catch {
    return {};
  }
}

// The route list's scroll position for each quest, by quest name: { [name]: { row, offset } },
// the row at the top of the list (in display order) and how far into it the list is scrolled.
// Stored by row rather than pixels, because rows off screen use estimated heights.
const ROUTE_SCROLL_KEY = "quest-system:route-scroll";

function readRouteScroll() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(ROUTE_SCROLL_KEY) || "{}");
    return stored && typeof stored === "object" ? stored : {};
  } catch {
    return {};
  }
}

function loadActiveStop(quest) {
  const index = readActiveStops()[quest.name];
  return Number.isInteger(index) && index >= 0 && index < quest.cards.length ? index : 0;
}

// Splits text into plain and matching parts so matches can be wrapped in <mark>.
function highlight(text, query) {
  const lower = text.toLowerCase();
  const parts = [];
  let from = 0;
  let at = lower.indexOf(query, from);

  while (at >= 0) {
    if (at > from) {
      parts.push(text.slice(from, at));
    }
    parts.push(<mark key={at}>{text.slice(at, at + query.length)}</mark>);
    from = at + query.length;
    at = lower.indexOf(query, from);
  }

  if (from < text.length) {
    parts.push(text.slice(from));
  }
  return parts;
}

// Returns the part of the notes around the first match, trimmed with ellipses.
function notesSnippet(notes, query) {
  const at = notes.toLowerCase().indexOf(query);
  const start = Math.max(0, at - SNIPPET_RADIUS);
  const end = Math.min(notes.length, at + query.length + SNIPPET_RADIUS);
  return `${start > 0 ? "…" : ""}${notes.slice(start, end).replace(/\s+/g, " ")}${end < notes.length ? "…" : ""}`;
}

const EMPTY_STOP = { item: "", setting: "", blocker: "", notes: "", parts: [OWN_ITEM], itemId: "" };

// Converts parsed stops into editable cards; a route with no stops starts with one empty card.
// Card ids are unique across every quest so in-flight LLM results always find their card.
export function toCards(stops) {
  return (stops.length > 0 ? stops : [EMPTY_STOP]).map((stop) => {
    return {
      id: newId("card"),
      item: stop.item,
      setting: stop.setting || "",
      settingLoading: false,
      settingError: "",
      blocker: stop.blocker || "",
      blockerLoading: false,
      blockerError: "",
      // A hint for generating this stop's blocker, kept in memory only (not saved). It is sent
      // while the hint field is open (blockerHintOpen) and has text.
      blockerHint: "",
      blockerHintOpen: false,
      itemLoading: false,
      itemError: "",
      itemChoices: [], // suggested items waiting for the user to pick one
      notes: stop.notes || "",
      // The stop's own item (OWN_ITEM) and linked foreign item ids, in compound order.
      parts: stop.parts ? [...stop.parts] : parseParts(""),
      // Persisted id of this stop's item, set once another stop links to it.
      itemId: stop.itemId || "",
      // The stop's date ("yyyy/mm/dd") in an Events quest; "" if it has none.
      date: stop.date || "",
    };
  });
}

// Moves stops from an old map onto a new one by grid position: a stop in the old map's
// third cell goes to the new map's third cell. Stops without a setting are left alone.
function moveStopsToMap(cards, previousSettings, nextSettings) {
  return cards.map((card) => {
    const position = previousSettings.indexOf(card.setting);
    return position >= 0 ? { ...card, setting: nextSettings[position] } : card;
  });
}

// A textarea that grows (and shrinks, down to its rows / min-height) to show all its text.
function AutoGrowTextarea(props) {
  const ref = useRef(null);
  const { value } = props;

  useLayoutEffect(() => {
    const textarea = ref.current;
    if (!textarea) {
      return undefined;
    }

    function fit() {
      textarea.style.height = "auto";
      const borders = textarea.offsetHeight - textarea.clientHeight;
      textarea.style.height = `${textarea.scrollHeight + borders}px`;
    }
    fit();

    // Refit when the card's width changes, since the text wraps differently.
    if (typeof ResizeObserver === "undefined") {
      return undefined;
    }
    let width = textarea.clientWidth;
    const observer = new ResizeObserver(() => {
      if (textarea.clientWidth !== width) {
        width = textarea.clientWidth;
        fit();
      }
    });
    observer.observe(textarea);
    return () => observer.disconnect();
  }, [value]);

  return <textarea ref={ref} {...props} />;
}

function hasForeignItems(card) {
  return card.parts.some((part) => part !== OWN_ITEM);
}

// Edits one quest: its map and route. State lives in the parent's quest list, keyed by quest id,
// so LLM requests that finish after switching tabs still update the right quest.
// allQuests supplies foreign items; linkForeignItem(questId, cardId) returns that stop's item id,
// giving it one if needed.
export default function QuestEditor({
  quest,
  allQuests,
  linkForeignItem,
  updateQuest,
  blockerPrompt,
  setBlockerPrompt,
}) {
  const { id: questId, settings, cards } = quest;
  // A Calendar quest labels its stops by day code (e.g. 01.05 for January 5) instead of index, and
  // an Events quest by date (1/5), or by index for a stop without one.
  const isCalendar = isCalendarQuest(quest);
  const isEvents = isEventsQuest(quest);
  const labelOf = (index) =>
    (isEvents && shortEventDate(cards[index]?.date)) || displayStopLabel(isCalendar, index);
  const positionWord = isCalendar ? "DAY" : "STOP";
  // Height assumed for route rows not yet measured.
  const estimatedCardHeight = isEvents ? ESTIMATED_COMPACT_HEIGHT : ESTIMATED_CARD_HEIGHT;
  // The stop's position in its summary: the full date in an Events quest ("2026/1/3 Sat"), the
  // day code in a Calendar quest, otherwise the stop number (with the count, if asked).
  function positionText(index, withCount = false) {
    if (isEvents) {
      return formatEventDate(cards[index]?.date) || "NO DATE";
    }
    if (isCalendar) {
      return `DAY ${labelOf(index)}`;
    }
    return `STOP ${labelOf(index)}${withCount ? ` / ${cards.length}` : ""}`;
  }
  // LLM buttons need the dev server's local model or a connected Claude.
  const claudeModel = useSyncExternalStore(subscribeClaude, getClaudeModel);
  const llmAvailable = LLM_ENABLED || Boolean(claudeModel);
  // The foreign item search being typed: one card at a time.
  const [foreignSearch, setForeignSearch] = useState({ cardId: "", text: "", highlight: 0 });
  const [insertAfterId, setInsertAfterId] = useState("");
  // Whether the blocker prompt editor (opened by the Prompt button) is showing.
  const [promptOpen, setPromptOpen] = useState(false);
  const [newItemInput, setNewItemInput] = useState("");
  const [activeStopIndex, setActiveStopIndex] = useState(() => loadActiveStop(quest));
  const [listScrollTop, setListScrollTop] = useState(0);
  const [listHeight, setListHeight] = useState(0);
  // Events only: list the route newest first. Display only; the stops stay in date order.
  const [newestFirst, setNewestFirst] = useState(() => readNewestFirst()[quest.name] === true);
  const [focusedCardId, setFocusedCardId] = useState("");
  // The navigator's Edit opens the active stop's editing card under the navigation buttons.
  // Remembered per quest, so the card stays open across reloads.
  const [inlineEditing, setInlineEditing] = useState(
    () => readInlineEditing()[quest.name] === true && quest.cards.length > 0,
  );
  const [, setMeasureVersion] = useState(0);
  const listRef = useRef(null);
  const pendingScrollIndexRef = useRef(null);
  const saveScrollTimerRef = useRef(0);
  const saveScrollRef = useRef(() => {});
  const cardHeightsRef = useRef(new Map()); // card id -> measured height
  const cardRefCallbacksRef = useRef(new Map()); // card id -> stable ref callback
  const observedCardsRef = useRef(new Map()); // card id -> observed element
  const resizeObserverRef = useRef(null);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef(null);
  const [selectedCellIndex, setSelectedCellIndex] = useState(-1);
  const [editingCellIndex, setEditingCellIndex] = useState(-1);
  const [cellNameInput, setCellNameInput] = useState("");
  const [cellEditError, setCellEditError] = useState("");
  // The map card is open: its setting field plus Copy map and Suggest Layout. Closed, it shows
  // only the map setting as text.
  const [editingMapSetting, setEditingMapSetting] = useState(false);
  // The quest picked in the "Copy map" form; empty while the form is closed.
  const [copySourceId, setCopySourceId] = useState("");
  const [mapSettingInput, setMapSettingInput] = useState("");
  // Track the cell / map setting being edited so a blur fired after Enter or Escape is ignored.
  const editingCellRef = useRef(-1);
  const editingMapSettingRef = useRef(false);
  const mapCardRef = useRef(null);

  function setCards(next) {
    updateQuest(questId, (current) => ({
      ...current,
      cards: typeof next === "function" ? next(current.cards) : next,
    }));
  }

  function setSettings(next) {
    updateQuest(questId, (current) => ({
      ...current,
      settings: typeof next === "function" ? next(current.settings) : next,
    }));
  }

  const mapReady = isValidMap(settings);
  const layoutLoading = Boolean(quest.layoutLoading);
  const busy =
    Boolean(insertAfterId) ||
    layoutLoading ||
    cards.some((card) => card.itemLoading || card.settingLoading || card.blockerLoading);

  function startEditingMapSetting() {
    editingMapSettingRef.current = true;
    setEditingMapSetting(true);
    setMapSettingInput(quest.mapSetting || "");
  }

  function stopEditingMapSetting() {
    editingMapSettingRef.current = false;
    setEditingMapSetting(false);
    setMapSettingInput("");
  }

  function handleSaveMapSetting() {
    if (!editingMapSettingRef.current) {
      return;
    }

    const mapSetting = mapSettingInput.trim();
    updateQuest(questId, (current) => ({ ...current, mapSetting }));
    setCopySourceId("");
    stopEditingMapSetting();
  }

  // Cancels the typed map setting and closes the map card.
  function cancelEditingMapSetting() {
    setCopySourceId("");
    stopEditingMapSetting();
  }

  // The open map card saves and closes when a click lands outside it.
  const saveMapSettingRef = useRef(handleSaveMapSetting);
  saveMapSettingRef.current = handleSaveMapSetting;
  useEffect(() => {
    if (!editingMapSetting) {
      return undefined;
    }
    function handlePointerDown(event) {
      if (!mapCardRef.current?.contains(event.target)) {
        saveMapSettingRef.current();
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [editingMapSetting]);

  // Other quests whose map can be copied into this one.
  const copyableQuests = allQuests.filter(
    (otherQuest) => otherQuest.id !== questId && isValidMap(otherQuest.settings),
  );

  // Replaces this quest's map (its nine cells and map setting) with another quest's. Stops keep
  // their grid position: a stop in the old top-left cell moves to the new top-left cell.
  function handleCopyMap() {
    const source = copyableQuests.find((otherQuest) => otherQuest.id === copySourceId);
    if (
      !source ||
      !window.confirm(
        `Replace this quest's map with the map from "${source.name}"? Stops keep their places on the grid.`,
      )
    ) {
      return;
    }

    const previousSettings = settings;
    const copiedSettings = [...source.settings];
    updateQuest(questId, (current) => ({
      ...current,
      mapSetting: source.mapSetting || "",
      settings: copiedSettings,
      cards: moveStopsToMap(current.cards, previousSettings, copiedSettings),
    }));
    setSelectedCellIndex(-1);
    setCopySourceId("");
    stopEditingMapSetting();
  }

  // Asks the LLM for nine locations that suit the map setting. Stops keep their grid
  // position: a stop in the old top-left cell moves to the new top-left cell.
  // The map card stays open; the typed map setting is saved first and used for the request.
  async function handleSuggestLayout() {
    const mapSetting = mapSettingInput.trim();
    const previousSettings = settings;
    updateQuest(questId, (current) => ({
      ...current,
      mapSetting,
      layoutLoading: true,
      layoutError: "",
    }));

    try {
      const { settings: layout } = await requestTask("layout", { mapSetting });

      if (!isValidMap(layout)) {
        throw new Error("The model did not return nine distinct locations.");
      }

      updateQuest(questId, (current) => ({
        ...current,
        layoutLoading: false,
        settings: layout,
        cards: moveStopsToMap(current.cards, previousSettings, layout),
      }));
      setSelectedCellIndex(-1);
    } catch (error) {
      updateQuest(questId, (current) => ({
        ...current,
        layoutLoading: false,
        layoutError: error.message,
      }));
    }
  }

  function updateCard(id, changes) {
    setCards((current) =>
      current.map((card) => (card.id === id ? { ...card, ...changes } : card)),
    );
  }

  function handleDeleteStop(index) {
    const deletedId = cards[index].id;
    // Stops that link this stop's item keep their compound name as their own item.
    const flattened = flattenLinksTo(allQuests, (_, card) => card.id === deletedId);
    const message =
      flattened.size > 0
        ? `Delete this stop? ${flattened.size} other ${flattened.size === 1 ? "stop uses" : "stops use"} its item as a foreign item. ${flattened.size === 1 ? "It keeps its" : "They keep their"} compound name as ${flattened.size === 1 ? "its" : "their"} own item, without foreign items.`
        : "Delete this stop?";
    if (!window.confirm(message)) {
      return;
    }

    for (const otherQuest of allQuests) {
      if (otherQuest.id !== questId && otherQuest.cards.some((card) => flattened.has(card.id))) {
        updateQuest(otherQuest.id, (current) => ({
          ...current,
          cards: flattenCards(current.cards, flattened),
        }));
      }
    }

    let remainingCards = flattenCards(
      cards.filter((_, cardIndex) => cardIndex !== index),
      flattened,
    );

    // Other stops keep their blockers as written, including the one before the deleted stop.
    if (remainingCards.length === 0) {
      remainingCards = toCards([]);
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

  // Moves the navigator to a stop and scrolls the route list to it if it is out of view.
  // An open insert form belongs to the stop the editor leaves, so it closes.
  function goToStop(index) {
    if (index !== activeStopIndex) {
      setInsertAfterId("");
    }
    setActiveStopIndex(index);
    scrollListToStop(index);
  }

  // The pencil on the route list's current stop: opens the editing card (if it is closed),
  // and scrolls up to it. Nothing is focused, so no keyboard pops up on touch screens.
  function handleEditFromList(index) {
    flushSync(() => {
      if (index !== activeStopIndex) {
        setInsertAfterId("");
        setActiveStopIndex(index);
      }
      setInlineEditing(true);
    });
    const card = cards[index];
    document
      .getElementById(`stop-${card.id}`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleEditActiveStop() {
    if (inlineEditing) {
      setInlineEditing(false);
      setInsertAfterId(""); // its insert form is hidden with the editor
      return;
    }
    if (!activeStop) {
      return;
    }

    // Opens without focusing a field; the stop is read before it is changed.
    setInlineEditing(true);
  }

  // A date input's value as a stop date: "" when cleared, null while it isn't a full date yet
  // (the input passes through years like 0002 while one is typed).
  function dateFromInput(value) {
    const date = parseEventDate(value);
    if (!value) {
      return "";
    }
    return date && Number(date.slice(0, 4)) >= 1000 ? date : null;
  }

  // Sets an Events stop's date and moves the stop to its place by date (see datedChanges). The
  // navigator (and the editor, if open) follows it.
  function handleDateChange(card, value) {
    const date = dateFromInput(value);
    if (date === null || date === card.date) {
      return;
    }

    const { updateParts, ...changes } = datedChanges(card, date);
    const sorted = (current) =>
      sortByDate(
        current.map((currentCard) =>
          currentCard.id === card.id
            ? { ...currentCard, ...changes, parts: updateParts(currentCard.parts) }
            : currentCard,
        ),
      );

    setCards(sorted);
    if (cards[activeStopIndex]?.id === card.id) {
      const index = sorted(cards).findIndex((currentCard) => currentCard.id === card.id);
      setActiveStopIndex(index);
      pendingScrollIndexRef.current = index;
    }
  }

  // The changes for giving an Events stop a date. The stop links the item of that day in the first
  // Calendar quest as a foreign item, in place of the previous date's item. Unlike a foreign item
  // added by hand, the day's item leaves the stop's setting alone. With no Calendar quest (or no
  // stop for that day in it), only the date changes. Returns { date, updateParts(parts) }.
  function datedChanges(card, date) {
    const calendar = firstCalendarQuest(allQuests);
    const dayCard = (forDate) =>
      forDate ? calendar?.cards[calendarDayIndex(forDate)] : undefined;
    const oldItemId = dayCard(card.date)?.itemId || "";
    const newDayCard = dayCard(date);
    const newItemId = newDayCard ? linkForeignItem(calendar.id, newDayCard.id) : "";

    const updateParts = (parts) => {
      if (oldItemId === newItemId) {
        return parts;
      }
      const oldPosition = parts.indexOf(oldItemId);
      const kept = parts.filter((part) => part !== oldItemId);
      if (!newItemId || kept.includes(newItemId)) {
        return kept;
      }
      const position = oldPosition >= 0 ? oldPosition : kept.length;
      return [...kept.slice(0, position), newItemId, ...kept.slice(position)];
    };
    return { date, updateParts };
  }

  // Renaming an item keeps every blocker as written; regenerate or edit them by hand if needed.
  function handleItemChange(cardId, item) {
    updateCard(cardId, { item });
  }

  // Asks the LLM for items that fit the stop's notes; the user picks one from the choices.
  async function handleSuggestItem(card) {
    updateCard(card.id, { itemLoading: true, itemError: "", itemChoices: [] });

    try {
      const { items } = await requestTask("item", { notes: card.notes || "" });
      updateCard(card.id, { itemChoices: items, itemLoading: false });
    } catch (error) {
      updateCard(card.id, { itemLoading: false, itemError: error.message });
    }
  }

  async function handleSuggestSetting(card) {
    updateCard(card.id, { settingLoading: true, settingError: "" });

    try {
      const { setting } = await requestTask("placement", {
        item: card.item,
        settings,
      });

      if (!settings.includes(setting)) {
        throw new Error("The model did not select a setting from the map.");
      }

      // The blocker is kept as written, like when the setting is changed by hand.
      updateCard(card.id, { setting, settingLoading: false });
    } catch (error) {
      updateCard(card.id, {
        settingLoading: false,
        settingError: error.message,
      });
    }
  }

  // Where a linked item comes from: its stop number in this quest, or the other quest's name.
  function itemSource(sourceQuestId, sourceQuestName, sourceCardId) {
    if (sourceQuestId !== questId) {
      return sourceQuestName;
    }
    const index = cards.findIndex((current) => current.id === sourceCardId);
    return index >= 0 ? `${isCalendar ? "Day" : "Stop"} ${labelOf(index)}` : sourceQuestName;
  }

  // Items from other stops, in this quest or another, that match the typed text, best first.
  function foreignSuggestions(card, text) {
    const query = text.trim().toLowerCase();
    if (!query) {
      return [];
    }

    const matches = [];
    for (const otherQuest of allQuests) {
      for (const otherCard of otherQuest.cards) {
        const name = otherCard.item.trim();
        const notes = otherCard.notes || "";
        if (
          !name ||
          otherCard.id === card.id ||
          (otherCard.itemId && card.parts.includes(otherCard.itemId))
        ) {
          continue;
        }

        // Rank: item name starts with the text, item name contains it, only the notes do.
        const position = name.toLowerCase().indexOf(query);
        const notesMatch = notes.toLowerCase().includes(query);
        if (position < 0 && !notesMatch) {
          continue;
        }
        matches.push({
          questId: otherQuest.id,
          questName: otherQuest.name,
          source: itemSource(otherQuest.id, otherQuest.name, otherCard.id),
          cardId: otherCard.id,
          item: name,
          notes: notesMatch ? notes : "",
          rank: position === 0 ? 0 : position > 0 ? 1 : 2,
        });
      }
    }

    return matches
      .sort((first, second) => first.rank - second.rank || first.item.localeCompare(second.item))
      .slice(0, MAX_FOREIGN_SUGGESTIONS);
  }

  function closeForeignSearch() {
    setForeignSearch({ cardId: "", text: "", highlight: 0 });
  }

  // The setting in this quest's map at the same grid cell as the foreign stop's setting in its
  // own map, or "" when that stop has no setting on its map.
  function settingMatching(sourceQuestId, sourceCardId) {
    const sourceQuest = allQuests.find((current) => current.id === sourceQuestId);
    const sourceCard = sourceQuest?.cards.find((current) => current.id === sourceCardId);
    const cell = sourceCard?.setting ? sourceQuest.settings.indexOf(sourceCard.setting) : -1;
    return cell >= 0 ? settings[cell] : "";
  }

  // Adding a foreign item also moves the stop to the foreign stop's grid cell on this map.
  function handleAddForeignItem(card, suggestion) {
    const itemId = linkForeignItem(suggestion.questId, suggestion.cardId);
    if (itemId) {
      const setting = settingMatching(suggestion.questId, suggestion.cardId);
      setCards((current) =>
        current.map((currentCard) =>
          currentCard.id === card.id && !currentCard.parts.includes(itemId)
            ? {
                ...currentCard,
                parts: [...currentCard.parts, itemId],
                ...(setting && { setting }),
              }
            : currentCard,
        ),
      );
    }
    closeForeignSearch();
  }

  function handleRemoveForeignItem(cardId, itemId) {
    setCards((current) =>
      current.map((card) =>
        card.id === cardId
          ? { ...card, parts: card.parts.filter((part) => part !== itemId) }
          : card,
      ),
    );
  }

  // Moves one part of a compound item up (-1) or down (+1).
  function handleMovePart(cardId, index, direction) {
    setCards((current) =>
      current.map((card) => {
        const target = index + direction;
        if (card.id !== cardId || target < 0 || target >= card.parts.length) {
          return card;
        }
        const parts = [...card.parts];
        [parts[index], parts[target]] = [parts[target], parts[index]];
        return { ...card, parts };
      }),
    );
  }

  // The current blocker stays in place while generating; it is replaced only by a new one,
  // and kept if the request fails.
  // Refine instead sends the current blocker to be copy-edited.
  async function handleGenerateBlocker(card, nextCard, refine = false) {
    updateCard(card.id, { blockerLoading: true, blockerRefining: refine, blockerError: "" });

    try {
      // Stops with foreign items are sent as compound items.
      const { blocker } = refine
        ? await requestTask("refine", { text: card.blocker })
        : await requestTask("blocker", {
            item: compoundItem(card, itemsById),
            nextItem: compoundItem(nextCard, itemsById),
            setting: card.setting,
            prompt: blockerPrompt,
            hint: card.blockerHintOpen ? card.blockerHint : "",
          });

      if (!blocker) {
        throw new Error("The model did not return a blocker.");
      }

      // Keep the replaced blocker so Undo can restore it (in memory only; lost on reload).
      setCards((current) =>
        current.map((currentCard) =>
          currentCard.id === card.id
            ? {
                ...currentCard,
                blocker,
                blockerLoading: false,
                blockerRefining: false,
                blockerUndo: currentCard.blocker,
              }
            : currentCard,
        ),
      );
    } catch (error) {
      updateCard(card.id, {
        blockerLoading: false,
        blockerRefining: false,
        blockerError: error.message,
      });
    }
  }

  // Restores the blocker that the last generated one replaced.
  function handleUndoBlocker(card) {
    updateCard(card.id, { blocker: card.blockerUndo ?? "", blockerUndo: null });
  }

  // In an Events quest the insert form asks for a date: the new stop has that date (with its
  // Calendar item, see datedChanges), an empty item and no setting, takes its place by date, and
  // becomes current.
  function handleInsertEvent(event) {
    event.preventDefault();
    const date = dateFromInput(newItemInput);
    if (!date) {
      return;
    }

    const [newCard] = toCards([{ item: "" }]);
    const { updateParts, ...changes } = datedChanges(newCard, date);
    const dated = { ...newCard, ...changes, parts: updateParts(newCard.parts) };
    const updatedCards = sortByDate([...cards, dated]);
    const newIndex = updatedCards.indexOf(dated);

    showInsertedStop(updatedCards, newIndex);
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

    const insertedCards = toCards(items.map((item) => ({ item })));
    const updatedCards = [...cards];
    updatedCards.splice(index + 1, 0, ...insertedCards);

    showInsertedStop(updatedCards, index + 1);
  }

  // After an insert: the first new stop (at `index` in `updatedCards`) becomes current and opens
  // in the editor with its item field focused, and the list scrolls to it once it has been laid
  // out. The insert form closes.
  function showInsertedStop(updatedCards, index) {
    // Set before the render below, whose layout effect does the scrolling.
    pendingScrollIndexRef.current = index;
    flushSync(() => {
      setCards(updatedCards);
      setActiveStopIndex(index);
      setInlineEditing(true);
      setInsertAfterId("");
      setNewItemInput("");
    });
    document.getElementById(`item-${updatedCards[index].id}`)?.focus({ preventScroll: true });
  }

  // New stops can follow a stop with an item, while no other insert form is open and no LLM
  // request is running.
  // A stop counts as filled in when it has a name, its own or from foreign items (an Events
  // stop's may come only from its date's Calendar item), or a date.
  function canInsertAfter(card) {
    return (
      // In an Events quest the new stop goes in by date, so the stop it opens from can be empty.
      Boolean(card && (isEvents || compoundItem(card, itemsById) || card.date)) &&
      !(insertAfterId && insertAfterId !== card.id) &&
      !cards.some(
        (currentCard) =>
          currentCard.itemLoading || currentCard.settingLoading || currentCard.blockerLoading,
      )
    );
  }

  // How the insert form names the stop the new items follow.
  function insertLabel(index) {
    const position = positionText(index);
    return compoundItem(cards[index], itemsById) || (isEvents ? position : position.toLowerCase());
  }

  // Opens or closes the insert form after a stop.
  function toggleInsertAfter(cardId) {
    setInsertAfterId((current) => (current === cardId ? "" : cardId));
    setNewItemInput("");
  }

  // The form for new stops, after the stop at `index` (-1 inserts before the first stop).
  function renderInsertForm(formId, label, index) {
    if (isEvents) {
      return renderInsertEventForm(formId);
    }
    return (
      <form
        autoComplete="off"
        className="insert-form"
        onSubmit={(event) => handleInsertItem(event, index)}
      >
        <label htmlFor={`new-item-${formId}`}>{label}</label>
        <div className="insert-form-row">
          <input
            autoComplete="off"
            id={`new-item-${formId}`}
            value={newItemInput}
            onChange={(event) => setNewItemInput(event.target.value)}
            placeholder="lantern, rope, key…"
            aria-describedby={`new-item-hint-${formId}`}
            autoFocus
            required
          />
          <button className="insert-confirm" type="submit" disabled={!newItemInput.trim()}>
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
        <p className="insert-hint" id={`new-item-hint-${formId}`}>
          Separate items with commas to add several stops in order.
        </p>
      </form>
    );
  }

  // The Events version of the insert form: a date for one new stop, which goes in by date
  // wherever the form was opened.
  function renderInsertEventForm(formId) {
    return (
      <form autoComplete="off" className="insert-form" onSubmit={handleInsertEvent}>
        <label htmlFor={`new-item-${formId}`}>Date of the new event</label>
        <div className="insert-form-row">
          <input
            id={`new-item-${formId}`}
            type="date"
            value={newItemInput}
            onChange={(event) => setNewItemInput(event.target.value)}
            aria-describedby={`new-item-hint-${formId}`}
            autoFocus
            required
          />
          <button
            className="insert-confirm"
            type="submit"
            disabled={!dateFromInput(newItemInput)}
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
        <p className="insert-hint" id={`new-item-hint-${formId}`}>
          The new stop takes its place by date
          {firstCalendarQuest(allQuests) ? ", with that day's Calendar item" : ""}.
        </p>
      </form>
    );
  }

  const activeStop = cards[activeStopIndex] || null;
  // The stop whose editing card is open under the navigation buttons, if any.
  const inlineEditId = inlineEditing && activeStop ? activeStop.id : "";
  const itemsById = indexItemsById(allQuests);
  // The navigator's stop as shown in the navigator and its map cell: the compound item when
  // the stop has foreign items, otherwise its own item.
  const activeItemName = activeStop
    ? hasForeignItems(activeStop)
      ? compoundItem(activeStop, itemsById)
      : activeStop.item.trim()
    : "";
  function cardHeight(card) {
    return cardHeightsRef.current.get(card.id) ?? estimatedCardHeight;
  }

  // The route list's order, as card indices: the stops' order, except that an Events quest shown
  // newest first lists its dated stops latest first (undated stops stay last).
  const displayOrder = cards.map((_, index) => index);
  if (isEvents && newestFirst) {
    const dated = displayOrder.filter((index) => cards[index].date);
    const undated = displayOrder.filter((index) => !cards[index].date);
    displayOrder.splice(0, displayOrder.length, ...dated.reverse(), ...undated);
  }
  const displayPosition = []; // card index -> row in the list
  displayOrder.forEach((index, position) => {
    displayPosition[index] = position;
  });

  const cardOffsets = []; // card index -> top of its row
  const rowOffsets = []; // row -> its top
  let routeHeight = 0;
  displayOrder.forEach((index, position) => {
    cardOffsets[index] = routeHeight;
    rowOffsets.push(routeHeight);
    routeHeight += cardHeight(cards[index]) + (position < cards.length - 1 ? CARD_GAP : 0);
  });

  // The last row starting at or above a scroll position.
  function rowAt(y) {
    let low = 0;
    let high = cards.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (rowOffsets[mid] <= y) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }
    return low;
  }

  const renderedIndices = new Set();
  if (cards.length > 0) {
    const first = Math.max(0, rowAt(listScrollTop) - OVERSCAN);
    const last = Math.min(
      cards.length - 1,
      rowAt(listScrollTop + (listHeight || estimatedCardHeight * 2)) + OVERSCAN,
    );
    for (let position = first; position <= last; position += 1) {
      renderedIndices.add(displayOrder[position]);
    }
  }
  // Keep a row that holds focus mounted even when scrolled away.
  const focusedIndex = focusedCardId
    ? cards.findIndex((card) => card.id === focusedCardId)
    : -1;
  if (focusedIndex >= 0) {
    renderedIndices.add(focusedIndex);
  }
  // In list order, so tabbing through the rows follows what is on screen.
  const renderedCards = [...renderedIndices].sort(
    (a, b) => displayPosition[a] - displayPosition[b],
  );

  function getResizeObserver() {
    if (!resizeObserverRef.current && typeof ResizeObserver !== "undefined") {
      resizeObserverRef.current = new ResizeObserver((entries) => {
        const list = listRef.current;
        let changed = false;
        let scrollAdjust = 0;

        for (const entry of entries) {
          const id = entry.target.dataset.cardId;
          const height = entry.target.offsetHeight;
          if (!id || height === 0) {
            continue;
          }

          const previous = cardHeightsRef.current.get(id) ?? estimatedCardHeight;
          if (height !== previous) {
            // Keep the view steady when a card above the visible area changes height.
            if (list && entry.target.offsetTop + previous <= list.scrollTop) {
              scrollAdjust += height - previous;
            }
            changed = true;
          }
          cardHeightsRef.current.set(id, height);
        }

        if (scrollAdjust && list) {
          list.scrollTop += scrollAdjust;
        }
        if (changed) {
          setMeasureVersion((version) => version + 1);
        }
      });
    }
    return resizeObserverRef.current;
  }

  // One stable ref callback per card, so cards are observed only when they mount or unmount.
  function cardRef(id) {
    let callback = cardRefCallbacksRef.current.get(id);
    if (!callback) {
      callback = (element) => {
        const observer = getResizeObserver();
        const previous = observedCardsRef.current.get(id);
        if (previous && previous !== element) {
          observer?.unobserve(previous);
          observedCardsRef.current.delete(id);
        }
        if (element) {
          observedCardsRef.current.set(id, element);
          observer?.observe(element);
        }
      };
      cardRefCallbacksRef.current.set(id, callback);
    }
    return callback;
  }

  // `sync: false` is for effects, where flushSync is not allowed.
  function scrollListToStop(index, { alignTop = false, sync = true } = {}) {
    const list = listRef.current;
    if (!list || index < 0 || index >= cards.length) {
      return;
    }

    const top = cardOffsets[index];
    const bottom = top + cardHeight(cards[index]);
    const inView = top >= list.scrollTop && bottom <= list.scrollTop + list.clientHeight;
    if (alignTop || !inView) {
      list.scrollTop = top;
      if (sync) {
        flushSync(() => setListScrollTop(list.scrollTop));
      } else {
        setListScrollTop(list.scrollTop);
      }
    }
  }

  // Scrolls to a stop that was just inserted, once this render has laid it out.
  useLayoutEffect(() => {
    const index = pendingScrollIndexRef.current;
    if (index !== null && index < cards.length) {
      pendingScrollIndexRef.current = null;
      scrollListToStop(index, { sync: false });
    }
  });

  // Remember the list's scroll position, as the top row and the distance into it.
  saveScrollRef.current = () => {
    const list = listRef.current;
    if (!list || cards.length === 0) {
      return;
    }
    const row = rowAt(list.scrollTop);
    const offset = Math.max(0, Math.round(list.scrollTop - rowOffsets[row]));
    try {
      window.localStorage.setItem(
        ROUTE_SCROLL_KEY,
        JSON.stringify({ ...readRouteScroll(), [quest.name]: { row, offset } }),
      );
    } catch {
      // Remembering the position is optional; ignore storage failures.
    }
  };

  function handleListScroll(event) {
    setListScrollTop(event.currentTarget.scrollTop);
    window.clearTimeout(saveScrollTimerRef.current);
    saveScrollTimerRef.current = window.setTimeout(() => saveScrollRef.current(), 150);
  }

  // Save a scroll the timer has not written yet when the page goes away.
  useEffect(() => {
    const flush = () => {
      if (saveScrollTimerRef.current) {
        window.clearTimeout(saveScrollTimerRef.current);
        saveScrollTimerRef.current = 0;
        saveScrollRef.current();
      }
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  // Open the list where it was last scrolled, or else at the remembered stop.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || cards.length === 0) {
      return;
    }
    const saved = readRouteScroll()[quest.name];
    let top = 0;
    if (saved && Number.isInteger(saved.row) && saved.row >= 0 && saved.row < cards.length) {
      const rowHeight = cardHeight(cards[displayOrder[saved.row]]);
      top = rowOffsets[saved.row] + Math.min(Math.max(0, Number(saved.offset) || 0), rowHeight);
    } else {
      top = cardOffsets[activeStopIndex] ?? 0;
    }
    if (top > 0) {
      list.scrollTop = top;
      setListScrollTop(list.scrollTop);
    }
    // Only on mount; later moves go through goToStop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver === "undefined") {
      return undefined;
    }
    const observer = new ResizeObserver(() => setListHeight(list.clientHeight));
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  // Measure the cards that mounted before this effect ran. In development, StrictMode runs this
  // effect, its cleanup, then the effect again; re-observing here keeps those first cards measured
  // instead of leaving them at the estimated height (which made taller cards overlap).
  useEffect(() => {
    const observer = getResizeObserver();
    observedCardsRef.current.forEach((element) => observer?.observe(element));
    return () => {
      observer?.disconnect();
      resizeObserverRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleNewestFirstChange(checked) {
    setNewestFirst(checked);
    // The current stop moves to the other end of the list; keep it in view.
    pendingScrollIndexRef.current = activeStopIndex;
    try {
      window.localStorage.setItem(
        NEWEST_FIRST_KEY,
        JSON.stringify({ ...readNewestFirst(), [quest.name]: checked }),
      );
    } catch {
      // Remembering the choice is optional; ignore storage failures.
    }
  }

  // Remember the navigator's stop so a reload (or returning to this tab) reopens it.
  useEffect(() => {
    try {
      window.localStorage.setItem(
        ACTIVE_STOPS_KEY,
        JSON.stringify({ ...readActiveStops(), [quest.name]: activeStopIndex }),
      );
    } catch {
      // Remembering the stop is optional; ignore storage failures.
    }
  }, [quest.name, activeStopIndex]);

  // Remember whether the navigator's editing card is open.
  useEffect(() => {
    try {
      const stored = readInlineEditing();
      if (inlineEditing) {
        stored[quest.name] = true;
      } else {
        delete stored[quest.name];
      }
      window.localStorage.setItem(INLINE_EDITING_KEY, JSON.stringify(stored));
    } catch {
      // Remembering the editor is optional; ignore storage failures.
    }
  }, [quest.name, inlineEditing]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const searchResults = normalizedQuery
    ? cards
        .map((card, index) => ({ card, index }))
        .filter(
          ({ card }) =>
            card.item.toLowerCase().includes(normalizedQuery) ||
            (card.notes || "").toLowerCase().includes(normalizedQuery),
        )
    : [];

  function clearSearch() {
    setSearchQuery("");
    searchInputRef.current?.focus();
  }

  // A stop's details, read-only: shown in the current stop panel and in each route list row.
  // Top row: item on the left, setting on the right. Bottom row: blocker and notes.
  // Foreign items from the Calendar quest add their day codes after the position.
  function renderStopSummary(card, position) {
    const notes = card.notes?.trim();
    // An Events stop's own date already shows, so its day's code is left out.
    const dateCode = isEvents ? calendarDayCode(calendarDayIndex(card.date)) : "";
    const dayCodes = card.parts
      .filter((part) => part !== OWN_ITEM)
      .map((part) => itemsById.get(part)?.dayCode)
      .filter((code) => code && code !== dateCode)
      .map(formatDayCode);

    // Events stops are compact: "2026/1/3 Sat - Item - Setting", then the blocker and the notes
    // on their own lines when there are any.
    if (isEvents) {
      return (
        <div className="summary-compact">
          <p className="summary-compact-head">
            <span className="summary-compact-date">{position}</span>
            <span className="summary-compact-separator"> - </span>
            <strong className="summary-compact-item">
              {compoundItem(card, itemsById) || "Unnamed item"}
            </strong>
            {card.setting && (
              <>
                <span className="summary-compact-separator"> - </span>
                <span className="summary-compact-setting">{card.setting}</span>
              </>
            )}
            {dayCodes.length > 0 && (
              <span className="summary-compact-setting"> - Day {dayCodes.join(", ")}</span>
            )}
          </p>
          {card.blocker && <p className="summary-compact-line">{card.blocker}</p>}
          {notes && <p className="summary-compact-line summary-compact-notes">{notes}</p>}
        </div>
      );
    }

    return (
      <div className="summary-main">
        <span className="summary-position">
          {position}
          {dayCodes.length > 0 && ` - Day ${dayCodes.join(", ")}`}
        </span>
        <div className="summary-fields">
          {/* A stop with foreign items shows its compound item in place of its own item. */}
          <div>
            <span>{hasForeignItems(card) ? "Compound item" : "Item"}</span>
            <strong>{compoundItem(card, itemsById) || "Unnamed item"}</strong>
          </div>
          <div>
            <span>Setting</span>
            <strong>
              {card.setting || (card.settingLoading ? "Finding setting…" : "Choose a setting")}
            </strong>
          </div>
        </div>
        {(card.blocker || notes) && (
          <div className="summary-aside">
            {card.blocker && (
              <div className="summary-blocker">
                <span>Blocker</span>
                <p>{card.blocker}</p>
              </div>
            )}
            {notes && (
              <div className="summary-blocker summary-notes">
                <span>Notes</span>
                <p>{notes}</p>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // One stop's editing card, shown under the navigation buttons while the navigator's Edit is open.
  function renderStopCard(index) {
    const card = cards[index];
    const nextCard = cards[(index + 1) % cards.length];
    const itemName = compoundItem(card, itemsById);
    const nextItemName = compoundItem(nextCard, itemsById);
    const searching = foreignSearch.cardId === card.id;
    const foreignQuery = searching ? foreignSearch.text.trim().toLowerCase() : "";
    const suggestions = searching ? foreignSuggestions(card, foreignSearch.text) : [];
    const highlighted = Math.min(foreignSearch.highlight, suggestions.length - 1);

    return (
      <article className="stop-card" id={`stop-${card.id}`}>
        <div className="stop-index">{labelOf(index)}</div>
        <div className="stop-content">
          {index === 0 && (
            <div className="insert-above">
              <button
                className="secondary-button insert-button"
                type="button"
                disabled={
                  Boolean(insertAfterId && insertAfterId !== INSERT_AT_START) ||
                  cards.some(
                    (currentCard) =>
                      currentCard.itemLoading ||
                      currentCard.settingLoading ||
                      currentCard.blockerLoading,
                  )
                }
                onClick={() => {
                  setInsertAfterId((current) =>
                    current === INSERT_AT_START ? "" : INSERT_AT_START,
                  );
                  setNewItemInput("");
                }}
              >
                <FontAwesomeIcon icon={faPlus} />
                Insert above
              </button>
              {insertAfterId === INSERT_AT_START &&
                renderInsertForm("start", "New items before the first stop", -1)}
            </div>
          )}
          {isEvents && (
            <div className="stop-date">
              <label className="stop-kicker" htmlFor={`date-${card.id}`}>
                DATE
              </label>
              <input
                id={`date-${card.id}`}
                type="date"
                value={eventDateInputValue(card.date)}
                onChange={(event) => handleDateChange(card, event.target.value)}
              />
            </div>
          )}
          {/* Notes come first: they describe the stop, and Suggest Item works from them. */}
          <div className="stop-notes">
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
          </div>
          <p className="stop-kicker">ITEM</p>
          <label className="item-field-label" htmlFor={`item-${card.id}`}>
            Item
          </label>
          <div className="item-row">
            <input
              autoComplete="off"
              className="item-editor"
              id={`item-${card.id}`}
              value={card.item}
              onChange={(event) => handleItemChange(card.id, event.target.value)}
              disabled={card.itemLoading}
              required
            />
            {llmAvailable && (
              <button
                className="secondary-button suggest-setting-button"
                type="button"
                title={
                  card.notes?.trim()
                    ? "Suggest an item from this stop's notes"
                    : "Write notes for this stop first"
                }
                disabled={!card.notes?.trim() || card.itemLoading || layoutLoading}
                onClick={() => handleSuggestItem(card)}
              >
                {card.itemLoading ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    Suggesting…
                  </>
                ) : (
                  <>
                    <FontAwesomeIcon icon={faWandMagicSparkles} />
                    Suggest Item
                  </>
                )}
              </button>
            )}
          </div>
          {card.itemChoices?.length > 0 && (
            <div className="item-choices" role="group" aria-label="Suggested items">
              <span>Pick an item:</span>
              {card.itemChoices.map((choice) => (
                <button
                  key={choice}
                  className="item-choice"
                  type="button"
                  onClick={() => updateCard(card.id, { item: choice, itemChoices: [] })}
                >
                  {choice}
                </button>
              ))}
              <button
                className="map-cell-icon-button"
                type="button"
                aria-label="Dismiss suggested items"
                title="Dismiss"
                onClick={() => updateCard(card.id, { itemChoices: [] })}
              >
                <FontAwesomeIcon icon={faXmark} />
              </button>
            </div>
          )}
          {card.itemError && (
            <p className="inline-error" role="alert">
              {card.itemError}
            </p>
          )}

          <div className="foreign-items">
            {hasForeignItems(card) && (
              <>
                <p className="notes-label">
                  Foreign items <span>Items from other stops</span>
                </p>
                <ol className="compound-parts" aria-label="Compound item order">
                  {card.parts.map((part, partIndex) => {
                    const own = part === OWN_ITEM;
                    const foreign = own ? null : itemsById.get(part);
                    const name = own
                      ? card.item.trim() || "This stop's item"
                      : foreign?.item.trim() || "Missing item";

                    return (
                      <li
                        key={part}
                        className={`compound-part${own ? " is-own" : ""}${!own && !foreign ? " is-missing" : ""}`}
                      >
                        <span className="compound-part-name">
                          {name}
                          <span className="compound-part-source">
                            {own
                              ? "this stop"
                              : foreign
                                ? itemSource(
                                    foreign.questId,
                                    foreign.questName,
                                    foreign.cardId,
                                  )
                                : "removed from its quest"}
                          </span>
                        </span>
                        <span className="compound-part-buttons">
                          <button
                            className="map-cell-icon-button"
                            type="button"
                            aria-label={`Move ${name} up`}
                            title="Move up"
                            disabled={partIndex === 0}
                            onClick={() => handleMovePart(card.id, partIndex, -1)}
                          >
                            <FontAwesomeIcon icon={faArrowUp} />
                          </button>
                          <button
                            className="map-cell-icon-button"
                            type="button"
                            aria-label={`Move ${name} down`}
                            title="Move down"
                            disabled={partIndex === card.parts.length - 1}
                            onClick={() => handleMovePart(card.id, partIndex, 1)}
                          >
                            <FontAwesomeIcon icon={faArrowDown} />
                          </button>
                          {!own && (
                            <button
                              className="map-cell-icon-button"
                              type="button"
                              aria-label={`Remove ${name}`}
                              title="Remove foreign item"
                              onClick={() => handleRemoveForeignItem(card.id, part)}
                            >
                              <FontAwesomeIcon icon={faXmark} />
                            </button>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ol>
                <p className="compound-preview">
                  Compound item: <strong>{itemName || "—"}</strong>
                </p>
              </>
            )}
            {/* "+ Item" opens the search for an item from another stop, in any quest. */}
            {!searching ? (
              <button
                className="secondary-button foreign-add-button"
                type="button"
                title="Add an item from another stop"
                onClick={() =>
                  setForeignSearch({ cardId: card.id, text: "", highlight: 0 })
                }
              >
                <FontAwesomeIcon icon={faPlus} />
                Item
              </button>
            ) : (
            <input
              autoComplete="off"
              className="foreign-input"
              id={`foreign-${card.id}`}
              aria-label="Search items in other stops"
              autoFocus
              role="combobox"
              aria-expanded={suggestions.length > 0}
              aria-controls={`foreign-suggestions-${card.id}`}
              aria-activedescendant={
                suggestions.length > 0
                  ? `foreign-suggestion-${card.id}-${highlighted}`
                  : undefined
              }
              placeholder="Type an item or words from its notes, in any stop…"
              value={foreignSearch.text}
              onChange={(event) =>
                setForeignSearch({
                  cardId: card.id,
                  text: event.target.value,
                  highlight: 0,
                })
              }
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  if (suggestions.length > 0) {
                    event.preventDefault();
                    const step = event.key === "ArrowDown" ? 1 : -1;
                    setForeignSearch((current) => ({
                      ...current,
                      highlight:
                        (highlighted + step + suggestions.length) % suggestions.length,
                    }));
                  }
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  if (suggestions[highlighted]) {
                    handleAddForeignItem(card, suggestions[highlighted]);
                  }
                } else if (event.key === "Escape") {
                  closeForeignSearch();
                }
              }}
              onBlur={closeForeignSearch}
            />
            )}
            {searching && foreignSearch.text.trim() && (
              <ul
                className="foreign-suggestions"
                id={`foreign-suggestions-${card.id}`}
                role="listbox"
                aria-label="Items from other stops"
              >
                {suggestions.length === 0 ? (
                  <li className="foreign-suggestions-empty">
                    No items in other stops match.
                  </li>
                ) : (
                  suggestions.map((suggestion, suggestionIndex) => (
                    <li
                      key={suggestion.cardId}
                      id={`foreign-suggestion-${card.id}-${suggestionIndex}`}
                      role="option"
                      aria-selected={suggestionIndex === highlighted}
                      className={`foreign-suggestion${suggestionIndex === highlighted ? " is-highlighted" : ""}`}
                      // Keep focus in the input so its blur doesn't close the list first.
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() =>
                        setForeignSearch((current) => ({
                          ...current,
                          highlight: suggestionIndex,
                        }))
                      }
                      onClick={() => handleAddForeignItem(card, suggestion)}
                    >
                      <span className="search-result-item">
                        {highlight(suggestion.item, foreignQuery)}
                      </span>
                      <span className="search-result-setting">
                        {" "}
                        · {suggestion.source}
                      </span>
                      {suggestion.notes && (
                        <span className="search-result-notes foreign-suggestion-notes">
                          {highlight(
                            notesSnippet(suggestion.notes, foreignQuery),
                            foreignQuery,
                          )}
                        </span>
                      )}
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>

          <label className="setting-label" htmlFor={`setting-${card.id}`}>
            Setting
          </label>
          <div className="setting-row">
            <select
              id={`setting-${card.id}`}
              value={card.setting}
              onChange={(event) =>
                // Changing the setting keeps the blocker; regenerate or edit it if needed.
                updateCard(card.id, { setting: event.target.value })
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
            {llmAvailable && (
              <button
                className="secondary-button suggest-setting-button"
                type="button"
                disabled={
                  !card.item.trim() ||
                  !mapReady ||
                  layoutLoading ||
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
            )}
          </div>

          {card.settingError && (
            <p className="inline-error" role="alert">
              {card.settingError}
            </p>
          )}

          <div className="blocker-area">
            <div className="blocker-actions">
            {llmAvailable && (
              <button
                className="blocker-button"
                type="button"
                disabled={
                  !card.setting ||
                  !itemName ||
                  !nextItemName ||
                  card.blockerLoading ||
                  layoutLoading ||
                  Boolean(insertAfterId)
                }
                onClick={() => handleGenerateBlocker(card, nextCard)}
              >
                {card.blockerLoading && !card.blockerRefining ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    Generating blocker…
                  </>
                ) : (
                  <>
                    <FontAwesomeIcon icon={faWandMagicSparkles} />
                    {card.blocker ? "Regenerate blocker" : "Generate Blocker"}
                    {card.blockerHintOpen && card.blockerHint.trim() && " with hint"}
                  </>
                )}
              </button>
            )}
            {/* Copy-edits the blocker already written. */}
            {llmAvailable && (
              <button
                className="blocker-button"
                type="button"
                title="Copy-edit this blocker for clarity, readability, cadence and vocabulary"
                disabled={
                  !card.blocker.trim() ||
                  card.blockerLoading ||
                  layoutLoading ||
                  Boolean(insertAfterId)
                }
                onClick={() => handleGenerateBlocker(card, nextCard, true)}
              >
                {card.blockerLoading && card.blockerRefining ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    Refining&hellip;
                  </>
                ) : (
                  <>
                    <FontAwesomeIcon icon={faWandMagicSparkles} />
                    Refine
                  </>
                )}
              </button>
            )}
            {/* Opens this stop's hint field; while open with text, generating follows the hint. */}
            {llmAvailable && (
              <button
                className={`secondary-button blocker-undo-button${
                  card.blockerHintOpen && card.blockerHint.trim() ? " is-active" : ""
                }`}
                type="button"
                aria-expanded={card.blockerHintOpen}
                title="Give a hint that the generated blocker should follow"
                onClick={() => updateCard(card.id, { blockerHintOpen: !card.blockerHintOpen })}
              >
                <FontAwesomeIcon icon={faLightbulb} />
                Hint
              </button>
            )}
            {/* Opens the blocker prompt, shared by every quest (the file's # Settings). */}
            {llmAvailable && (
              <button
                className="secondary-button blocker-undo-button"
                type="button"
                aria-expanded={promptOpen}
                title="Edit the prompt used to generate blockers"
                onClick={() => setPromptOpen((open) => !open)}
              >
                <FontAwesomeIcon icon={faSliders} />
                Prompt
              </button>
            )}
            {card.blockerUndo != null && !card.blockerLoading && (
              <button
                className="secondary-button blocker-undo-button"
                type="button"
                title={
                  card.blockerUndo
                    ? "Put back the blocker this one replaced"
                    : "Remove the generated blocker"
                }
                onClick={() => handleUndoBlocker(card)}
              >
                <FontAwesomeIcon icon={faRotateLeft} />
                Undo
              </button>
            )}
            </div>
            {llmAvailable && card.blockerHintOpen && (
              <div className="blocker-prompt">
                <label htmlFor={`blocker-hint-${card.id}`}>
                  HINT <small>(the generated blocker follows it closely; not saved)</small>
                </label>
                <AutoGrowTextarea
                  id={`blocker-hint-${card.id}`}
                  autoComplete="off"
                  className="blocker-prompt-editor"
                  value={card.blockerHint}
                  onChange={(event) => updateCard(card.id, { blockerHint: event.target.value })}
                  placeholder="e.g. A grumpy lighthouse keeper won't hand it over until it's polished"
                  rows={2}
                />
                <div className="blocker-prompt-actions">
                  <button
                    className="secondary-button blocker-undo-button"
                    type="button"
                    disabled={!card.blockerHint}
                    onClick={() => updateCard(card.id, { blockerHint: "" })}
                  >
                    <FontAwesomeIcon icon={faXmark} />
                    Clear
                  </button>
                  <button
                    className="secondary-button blocker-undo-button"
                    type="button"
                    onClick={() => updateCard(card.id, { blockerHintOpen: false })}
                  >
                    <FontAwesomeIcon icon={faXmark} />
                    Close (stop using hint)
                  </button>
                </div>
              </div>
            )}
            {llmAvailable && promptOpen && (
              <div className="blocker-prompt">
                <label htmlFor={`blocker-prompt-${card.id}`}>
                  BLOCKER PROMPT <small>(used for every quest; saved in # Settings)</small>
                </label>
                <AutoGrowTextarea
                  id={`blocker-prompt-${card.id}`}
                  autoComplete="off"
                  className="blocker-prompt-editor"
                  value={blockerPrompt}
                  onChange={(event) => setBlockerPrompt(event.target.value)}
                  placeholder={DEFAULT_APP_SETTINGS.blockerPrompt}
                  rows={4}
                />
                <div className="blocker-prompt-actions">
                  <button
                    className="secondary-button blocker-undo-button"
                    type="button"
                    disabled={blockerPrompt === DEFAULT_APP_SETTINGS.blockerPrompt}
                    onClick={() => setBlockerPrompt(DEFAULT_APP_SETTINGS.blockerPrompt)}
                  >
                    <FontAwesomeIcon icon={faRotateLeft} />
                    Reset to default
                  </button>
                  <button
                    className="secondary-button blocker-undo-button"
                    type="button"
                    onClick={() => setPromptOpen(false)}
                  >
                    <FontAwesomeIcon icon={faXmark} />
                    Close
                  </button>
                </div>
              </div>
            )}
            <div className="blocker-result">
              <span>BLOCKER</span>
              <AutoGrowTextarea
                autoComplete="off"
                className="blocker-editor"
                aria-label={`Blocker for ${card.item || `${positionWord.toLowerCase()} ${labelOf(index)}`}`}
                value={card.blocker}
                onChange={(event) => {
                  updateCard(card.id, { blocker: event.target.value });
                }}
                placeholder={`What stands in the way of the ${itemName || "item"}, and how does the ${nextItemName || "next item"} clear it?`}
                disabled={card.blockerLoading}
                rows={3}
              />
              {/* The next stop's own item, editable here: it is what clears this blocker. */}
              <div className="cleared-by">
                <label htmlFor={`next-item-${card.id}`}>Cleared by:</label>
                <input
                  autoComplete="off"
                  id={`next-item-${card.id}`}
                  value={nextCard.item}
                  onChange={(event) => handleItemChange(nextCard.id, event.target.value)}
                  placeholder={`Item for ${positionWord.toLowerCase()} ${labelOf((index + 1) % cards.length)}`}
                  disabled={nextCard.itemLoading}
                />
              </div>
              {hasForeignItems(nextCard) && (
                <small>
                  With its foreign items: <strong>{nextItemName || "—"}</strong>
                </small>
              )}
            </div>
            {card.blockerError && (
              <p className="inline-error" role="alert">
                {card.blockerError}
              </p>
            )}
          </div>


          {/* Insert item after on the left; Delete and Done (which closes the editor) on the
              right. The insert form opens below them. */}
          <div className="stop-card-footer">
            <div className="stop-card-actions">
              <button
                className="secondary-button insert-button"
                type="button"
                disabled={!canInsertAfter(card)}
                onClick={() => toggleInsertAfter(card.id)}
              >
                <FontAwesomeIcon icon={faPlus} />
                Insert item after
              </button>
              <div className="stop-card-actions-end">
                <button
                  className="delete-button"
                  type="button"
                  aria-label={`Delete ${positionWord.toLowerCase()} ${labelOf(index)}`}
                  disabled={busy}
                  onClick={() => handleDeleteStop(index)}
                >
                  <FontAwesomeIcon icon={faTrashCan} />
                  Delete
                </button>
                <button className="done-button" type="button" onClick={handleEditActiveStop}>
                  <FontAwesomeIcon icon={faCheck} />
                  Done
                </button>
              </div>
            </div>
            {insertAfterId === card.id &&
              renderInsertForm(card.id, `New items after ${insertLabel(index)}`, index)}
          </div>
        </div>
      </article>
    );
  }

  // The navigation buttons. With the editing card open they also show below it, so the next
  // stop is one click away after editing this one.
  function renderNavigator(label, below = false) {
    return (
      <section
        className={`route-navigator${below ? " is-below-editor" : ""}`}
        aria-label={label}
      >
        <div className="route-navigation-buttons">
          <button
            className="navigation-button"
            type="button"
            disabled={!activeStop || activeStopIndex === 0}
            onClick={() => goToStop(0)}
          >
            <FontAwesomeIcon icon={faBackwardFast} />
            First
          </button>
          <button
            className="navigation-button"
            type="button"
            disabled={cards.length < 2}
            onClick={() =>
              goToStop((activeStopIndex - 1 + cards.length) % cards.length)
            }
          >
            <FontAwesomeIcon icon={faChevronLeft} />
            Previous
          </button>
          <button
            className="navigation-button navigation-next"
            type="button"
            disabled={cards.length < 2}
            onClick={() => goToStop((activeStopIndex + 1) % cards.length)}
          >
            Next
            <FontAwesomeIcon icon={faChevronRight} />
          </button>
          <button
            className="navigation-button"
            type="button"
            disabled={!activeStop || activeStopIndex === cards.length - 1}
            onClick={() => goToStop(cards.length - 1)}
          >
            Last
            <FontAwesomeIcon icon={faForwardFast} />
          </button>
          <button
            className="navigation-button"
            type="button"
            disabled={!activeStop}
            aria-expanded={Boolean(inlineEditId)}
            onClick={handleEditActiveStop}
          >
            <FontAwesomeIcon icon={inlineEditId ? faCheck : faPen} />
            {inlineEditId ? "Done" : "Edit"}
          </button>
          {/* Like the editing card's "Insert item after", for the current stop. */}
          <button
            className="navigation-button"
            type="button"
            disabled={!canInsertAfter(activeStop)}
            aria-expanded={Boolean(activeStop) && insertAfterId === activeStop.id}
            onClick={() => toggleInsertAfter(activeStop.id)}
          >
            <FontAwesomeIcon icon={faPlus} />
            Insert
          </button>
        </div>
      </section>
    );
  }

  return (
    <>
      <section
        className="map-builder"
        aria-label="Map creation"
        ref={mapCardRef}
        onBlur={(event) => {
          // Tabbing out of the open card saves and closes it, like clicking outside.
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
            handleSaveMapSetting();
          }
        }}
      >
        <div className="map-builder-setting">
          <span className="map-builder-label" id={`map-setting-label-${questId}`}>
            Map
          </span>
          {editingMapSetting ? (
            <form
              className="map-builder-edit"
              autoComplete="off"
              onSubmit={(event) => {
                event.preventDefault();
                handleSaveMapSetting();
              }}
            >
              <input
                autoComplete="off"
                aria-labelledby={`map-setting-label-${questId}`}
                value={mapSettingInput}
                onChange={(event) => setMapSettingInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    cancelEditingMapSetting();
                  }
                }}
                placeholder="haunted lighthouse, desert bazaar…"
                autoFocus
              />
              <button
                className="map-cell-icon-button"
                type="submit"
                aria-label="Save map setting"
                title="Save"
                onMouseDown={(event) => event.preventDefault()}
              >
                <FontAwesomeIcon icon={faCheck} />
              </button>
            </form>
          ) : (
            // Shown as text; clicking it turns it into the field above.
            <button
              className="map-builder-value editable-display"
              type="button"
              aria-label={`Map setting: ${quest.mapSetting || "not set"}. Click to edit`}
              title="Click to edit"
              disabled={layoutLoading}
              onClick={startEditingMapSetting}
            >
              <strong className={quest.mapSetting ? "" : "is-empty"}>
                {quest.mapSetting || "Not set"}
              </strong>
              <FontAwesomeIcon className="editable-display-icon" icon={faPen} />
            </button>
          )}
        </div>
        {/* Copy map and Suggest Layout show only while the map card is open. */}
        {editingMapSetting && (
        <div className="map-builder-actions">
          {copySourceId ? (
            <form
              className="copy-map-form"
              autoComplete="off"
              onSubmit={(event) => {
                event.preventDefault();
                handleCopyMap();
              }}
            >
              <label className="visually-hidden" htmlFor={`copy-map-${questId}`}>
                Quest to copy the map from
              </label>
              <select
                id={`copy-map-${questId}`}
                value={copySourceId}
                onChange={(event) => setCopySourceId(event.target.value)}
                autoFocus
              >
                {copyableQuests.map((otherQuest) => (
                  <option key={otherQuest.id} value={otherQuest.id}>
                    {otherQuest.name}
                    {otherQuest.mapSetting ? ` · ${otherQuest.mapSetting}` : ""}
                  </option>
                ))}
              </select>
              <button className="insert-confirm" type="submit" disabled={busy}>
                Copy
              </button>
              <button
                className="secondary-button insert-cancel"
                type="button"
                onClick={() => setCopySourceId("")}
              >
                Cancel
              </button>
            </form>
          ) : (
            <button
              className="secondary-button suggest-setting-button"
              type="button"
              title={
                copyableQuests.length > 0
                  ? "Use another quest's map in this quest"
                  : "Add another quest with a map first"
              }
              disabled={
                busy || editingCellIndex >= 0 || copyableQuests.length === 0
              }
              onClick={() => setCopySourceId(copyableQuests[0].id)}
            >
              <FontAwesomeIcon icon={faCopy} />
              Copy map
            </button>
          )}
          {llmAvailable && (
            <button
              className="blocker-button suggest-layout-button"
              type="button"
              disabled={
                busy || editingCellIndex >= 0 || !mapSettingInput.trim()
              }
              onClick={handleSuggestLayout}
            >
              {layoutLoading ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  Suggesting layout…
                </>
              ) : (
                <>
                  <FontAwesomeIcon icon={faWandMagicSparkles} />
                  Suggest Layout
                </>
              )}
            </button>
          )}
        </div>
        )}
      </section>
      {quest.layoutError && (
        <p className="inline-error" role="alert">
          {quest.layoutError}
        </p>
      )}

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
              {isActive && !isEditing && (
                <span className="map-cell-item">{activeItemName || "Unnamed item"}</span>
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

      {selectedCellIndex >= 0 && settings[selectedCellIndex] && (() => {
        const location = settings[selectedCellIndex];
        const stopsHere = cards
          .map((card, index) => ({ card, index }))
          .filter(({ card }) => card.setting === location);

        return (
          <section className="location-panel" aria-label={`Items in ${location}`}>
            <div className="location-panel-heading">
              <h3>
                Items in this location <span>· {location}</span>
              </h3>
              <button
                className="route-search-clear"
                type="button"
                aria-label="Close items in this location"
                title="Close"
                disabled={editingCellIndex >= 0}
                onClick={() => setSelectedCellIndex(-1)}
              >
                <FontAwesomeIcon icon={faXmark} />
              </button>
            </div>
            {stopsHere.length === 0 ? (
              <p className="location-panel-empty">No stops are set in this location yet.</p>
            ) : (
              <ul className="search-results-list">
                {stopsHere.map(({ card, index }) => (
                  <li key={card.id}>
                    <button
                      className={`search-result${index === activeStopIndex ? " is-active" : ""}`}
                      type="button"
                      aria-current={index === activeStopIndex ? "true" : undefined}
                      onClick={() => goToStop(index)}
                    >
                      <span className="search-result-stop">
                        {labelOf(index)}
                      </span>
                      <span className="search-result-body">
                        <span className="search-result-item">{card.item || "Unnamed item"}</span>
                        {card.blocker && (
                          <span className="search-result-notes">{card.blocker}</span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })()}

      {renderNavigator("Route navigation")}

      {/* With the editor open, the form shows in the editing card instead. */}
      {!inlineEditId && activeStop && insertAfterId === activeStop.id && (
        <section className="navigator-insert" aria-label="Insert after current stop">
          {renderInsertForm(
            `navigator-${activeStop.id}`,
            `New items after ${insertLabel(activeStopIndex)}`,
            activeStopIndex,
          )}
        </section>
      )}

      {inlineEditId ? (
        <section className="inline-stop-editor" aria-label="Edit current stop">
          {renderStopCard(activeStopIndex)}
          {renderNavigator("Route navigation below the editor", true)}
        </section>
      ) : (
      <section className="current-stop-panel" aria-label="Current stop">
        {activeStop ? (
          <div className="active-stop-summary" aria-live="polite">
            {renderStopSummary(activeStop, positionText(activeStopIndex, true))}
          </div>
        ) : (
          <p className="navigation-empty">
            Add a stop or import a quest file to navigate its stops.
          </p>
        )}
      </section>
      )}

      <section className="search-panel" aria-label="Search stops">
        <div className="route-search" role="search">
          <FontAwesomeIcon className="route-search-icon" icon={faMagnifyingGlass} />
          <input
            ref={searchInputRef}
            className="route-search-input"
            type="text"
            autoComplete="off"
            aria-label="Search items and notes"
            aria-controls={`search-results-${questId}`}
            placeholder="Search items and notes…"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && searchQuery) {
                clearSearch();
              }
            }}
          />
          {searchQuery && (
            <button
              className="route-search-clear"
              type="button"
              aria-label="Clear search"
              title="Clear search"
              onClick={clearSearch}
            >
              <FontAwesomeIcon icon={faXmark} />
            </button>
          )}
        </div>
        {normalizedQuery && (
          <div
            className="search-results"
            id={`search-results-${questId}`}
            aria-live="polite"
          >
            <p className="search-results-count">
              {searchResults.length === 0
                ? "No stops match."
                : `${searchResults.length} ${searchResults.length === 1 ? "stop matches" : "stops match"}`}
            </p>
            {searchResults.length > 0 && (
              <ul className="search-results-list">
                {searchResults.map(({ card, index }) => {
                  const notes = card.notes || "";
                  const notesMatch = notes.toLowerCase().includes(normalizedQuery);

                  return (
                    <li key={card.id}>
                      <button
                        className={`search-result${index === activeStopIndex ? " is-active" : ""}`}
                        type="button"
                        aria-current={index === activeStopIndex ? "true" : undefined}
                        onClick={() => goToStop(index)}
                      >
                        <span className="search-result-stop">
                          {labelOf(index)}
                        </span>
                        <span className="search-result-body">
                          <span className="search-result-item">
                            {card.item ? highlight(card.item, normalizedQuery) : "Unnamed item"}
                            {card.setting && (
                              <span className="search-result-setting"> · {card.setting}</span>
                            )}
                          </span>
                          {notesMatch && (
                            <span className="search-result-notes">
                              {highlight(notesSnippet(notes, normalizedQuery), normalizedQuery)}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </section>

      {cards.length > 0 && (
        <section className="route-section" aria-label="Generated placements">
          <div className="route-heading">
            <h2>Your route</h2>
            <div className="route-actions">
              <span>
                {cards.length} {cards.length === 1 ? "stop" : "stops"}
              </span>
            </div>
          </div>

          {isEvents && (
            <label className="route-order-option">
              <input
                type="checkbox"
                checked={newestFirst}
                onChange={(event) => handleNewestFirstChange(event.target.checked)}
              />
              Newest first
            </label>
          )}

          <div
            className="route-window"
            ref={listRef}
            onScroll={handleListScroll}
            onFocus={(event) => {
              const cardElement = event.target.closest("[data-card-id]");
              if (cardElement) {
                setFocusedCardId(cardElement.dataset.cardId);
              }
            }}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                setFocusedCardId("");
              }
            }}
          >
            <div className="route-window-track" style={{ height: routeHeight }}>
            {renderedCards.map((index) => {
              const card = cards[index];

              return (
                <div
                  className="route-window-card"
                  key={card.id}
                  data-card-id={card.id}
                  ref={cardRef(card.id)}
                  style={{ top: cardOffsets[index] }}
                >
                  {/* Read-only; clicking a row makes it the navigator's stop (and the editor's). */}
                  <div
                    className={`route-stop${isEvents ? " is-compact" : ""}${index === activeStopIndex ? " is-active" : ""}`}
                  >
                    <button
                      className="route-stop-select"
                      type="button"
                      aria-label={`Go to ${positionWord.toLowerCase()} ${labelOf(index)}: ${compoundItem(card, itemsById) || "Unnamed item"}`}
                      aria-current={index === activeStopIndex ? "true" : undefined}
                      onClick={() => goToStop(index)}
                    />
                    {renderStopSummary(card, positionText(index))}
                    {/* Shown on the stop that was clicked: edit it in the card above. */}
                    {index === activeStopIndex && (
                      <button
                        className="route-stop-edit"
                        type="button"
                        aria-label={`Edit ${positionWord.toLowerCase()} ${labelOf(index)}`}
                        title="Edit this stop"
                        onClick={() => handleEditFromList(index)}
                      >
                        <FontAwesomeIcon icon={faPen} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
