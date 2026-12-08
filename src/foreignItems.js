// Foreign items: a stop can combine its own item with items from other stops, in any quest,
// listed by id in its `parts` (with OWN_ITEM marking where its own item goes).

import { OWN_ITEM } from "./questMarkdown";
import { calendarDayCode, isCalendarQuest } from "./calendar";

// itemId -> { item, questId, questName, cardId, dayCode } for every stop item that has an id.
// dayCode is the stop's day code ("105") when it is in the Calendar quest, otherwise "".
export function indexItemsById(quests) {
  const byId = new Map();
  for (const quest of quests) {
    const isCalendar = isCalendarQuest(quest.name);
    quest.cards.forEach((card, index) => {
      if (card.itemId && !byId.has(card.itemId)) {
        byId.set(card.itemId, {
          item: card.item,
          questId: quest.id,
          questName: quest.name,
          cardId: card.id,
          dayCode: isCalendar ? calendarDayCode(index) : "",
        });
      }
    });
  }
  return byId;
}

/** The stop's own item and its foreign items, in order, joined by spaces. */
export function compoundItem(card, itemsById) {
  return card.parts
    .map((part) => (part === OWN_ITEM ? card.item : itemsById.get(part)?.item || ""))
    .map((item) => item.trim())
    .filter(Boolean)
    .join(" ");
}

/**
 * Before stops are deleted: finds the stops that link the items of the deleted stops and
 * returns card id -> that stop's compound name, which becomes its own item (see flattenCards).
 * Card ids are unique across quests. `isDeleted(quest, card)` says whether a stop is being
 * deleted; deleted stops are not flattened themselves.
 */
export function flattenLinksTo(quests, isDeleted) {
  const deletedItemIds = new Set();
  for (const quest of quests) {
    for (const card of quest.cards) {
      if (card.itemId && isDeleted(quest, card)) {
        deletedItemIds.add(card.itemId);
      }
    }
  }

  const flattened = new Map();
  if (deletedItemIds.size === 0) {
    return flattened;
  }

  const itemsById = indexItemsById(quests);
  for (const quest of quests) {
    for (const card of quest.cards) {
      if (!isDeleted(quest, card) && card.parts.some((part) => deletedItemIds.has(part))) {
        flattened.set(card.id, compoundItem(card, itemsById));
      }
    }
  }
  return flattened;
}

/** Gives each stop in `flattened` its compound name as its own item, with no foreign items. */
export function flattenCards(cards, flattened) {
  return flattened.size === 0
    ? cards
    : cards.map((card) =>
        flattened.has(card.id)
          ? { ...card, item: flattened.get(card.id), parts: [OWN_ITEM] }
          : card,
      );
}
