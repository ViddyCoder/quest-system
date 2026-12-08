// Foreign items: a stop can combine its own item with items from other stops, in any quest,
// listed by id in its `parts` (with OWN_ITEM marking where its own item goes).

import { OWN_ITEM } from "./questMarkdown";
import {
  calendarDayCode,
  calendarDayIndex,
  firstCalendarQuest,
  isCalendarQuest,
  isEventsQuest,
} from "./calendar";

// itemId -> { item, questId, questName, cardId, dayCode } for every stop item that has an id.
// dayCode is the stop's day code ("105") when it is in the Calendar quest, otherwise "".
export function indexItemsById(quests) {
  const byId = new Map();
  for (const quest of quests) {
    const isCalendar = isCalendarQuest(quest);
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

/**
 * On load: links each dated stop in an Events quest to its day's item in the first Calendar
 * quest, by the rules used when a date is set in the app, so stops added by editing the file
 * by hand get their Calendar item too. A stop that already links its day's item is left alone.
 * A newly linked stop without a setting also takes the one in the same grid cell as the day's
 * stop; a setting already written is kept. Calendar stops that had no item id get one from
 * `makeItemId(reserved)`, which must avoid the ids in `reserved` as well as those in use.
 * Returns the quests unchanged when there is nothing to link.
 */
export function linkEventDays(quests, makeItemId) {
  const calendar = firstCalendarQuest(quests);
  if (!calendar || !quests.some(isEventsQuest)) {
    return quests;
  }

  const givenIds = new Map(); // Calendar stop index -> item id given here
  function dayItemId(index) {
    const dayCard = calendar.cards[index];
    if (dayCard.itemId) {
      return dayCard.itemId;
    }
    if (!givenIds.has(index)) {
      givenIds.set(index, makeItemId([...givenIds.values()]));
    }
    return givenIds.get(index);
  }

  let changed = false;
  const linked = quests.map((quest) => {
    if (!isEventsQuest(quest)) {
      return quest;
    }
    let questChanged = false;
    const cards = quest.cards.map((card) => {
      const index = card.date ? calendarDayIndex(card.date) : -1;
      const dayCard = calendar.cards[index];
      if (!dayCard) {
        return card;
      }
      const itemId = dayItemId(index);
      if (card.parts.includes(itemId)) {
        return card;
      }
      questChanged = true;
      const cell = dayCard.setting ? calendar.settings.indexOf(dayCard.setting) : -1;
      return {
        ...card,
        parts: [...card.parts, itemId],
        ...(!card.setting && cell >= 0 && { setting: quest.settings[cell] }),
      };
    });
    if (!questChanged) {
      return quest;
    }
    changed = true;
    return { ...quest, cards };
  });

  if (!changed) {
    return quests;
  }
  return linked.map((quest) =>
    quest.id === calendar.id && givenIds.size > 0
      ? {
          ...quest,
          cards: quest.cards.map((card, index) =>
            givenIds.has(index) ? { ...card, itemId: givenIds.get(index) } : card,
          ),
        }
      : quest,
  );
}
