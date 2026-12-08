# The Quest System
*A mnemonic method for ordered, insertable lists*

---

## Overview

The Quest System is a memory method for ordered lists that allows items to be inserted without disrupting the structure of what you've already memorized. Its central object is the *route* — an ordered sequence of stops on a map.

The route is held together by narrative: at each stop, a blocker prevents you from acquiring the current item, and that blocker can only be cleared by the *next* item in the route. This causal chain — item, blocker, next cell — is the primary mnemonic glue of the system.

The name comes from fetch quests in old-school RPGs: you move through a fixed map, and at each location something prevents you from taking what you need. You can't proceed until you've found what clears the way — which is always at the next stop.

---

## Core Components

### 1. The Map
A 3 × 3 grid of nine distinct locations. Unlike the method of loci, the same cell can appear many times across a single route.

You may use any grid you like, but it helps if:
- Each cell has a vivid, memorable character (a smell, a texture, a dominant color)
- The cells feel spatially distinct from one another
- You can mentally "see" the whole grid at once, like a bird's-eye view

**Example grid layout:**

```
[ Library ] [ Kitchen ] [ Garden  ]
[ Cellar  ] [ Hallway ] [ Rooftop ]
[ Garage  ] [ Attic   ] [ Shrine  ]
```

### 2. The Route
The route is the quest. It is an ordered sequence of stops, where each stop has three elements:

- **Cell**: where you are
- **Item**: what you need to acquire here
- **Blocker**: what is preventing you from acquiring the item — cleared only by the *next* stop's item

```
stop 1:  Kitchen    | food          | the pilot won't light         → need the flame sword (stop 2)
stop 2:  Attic      | flame sword   | the trapdoor is locked        → need the key (stop 3)
stop 3:  Blacksmith | key           | is rusty                      → need the water (stop 4)
stop 4:  Garden     | water         | guarded by a hungry troll     → need the food (stop 1)
```

The final stop's blocker is cleared by the first stop's item, closing the loop. No item can be acquired until the next is acquired, and the chain is never resolved. You carry the whole loop in memory as a frozen self-referential structure.

The route is not constrained by the grid's geometry; it can revisit cells freely. There is no notion of "one item per cell." What matters is the causal sequence of stops, not the distribution of items across cells.

### 3. The Items
Each item in your list is encoded as a vivid image associated with a cell. The image should interact with the cell's environment so that the cell provides retrieval cues, and it should be vivid and strange enough to be individually memorable.

---

## Creating a Quest

### Step 1: Establish Your Map
Before memorizing anything, spend time fixing your 3 × 3 grid in memory. Walk it mentally until each cell is immediately accessible.

### Step 2: Encode Your Items
Convert each concept you want to remember into a concrete item.

### Step 3: Build the Route
For each item in sequence, choose a cell and construct a blocker: something at that cell that physically prevents you from acquiring the item, and that can only be cleared by the next item in the route.

When choosing cells and constructing blockers:
- **The item should be congruent with the cell**: a toothbrush belongs in the bathroom; a knife belongs in the Kitchen. Congruent items make the cell-to-item link feel inevitable and are easy to reconstruct during retrieval.
- **The blocker itself could be incongruent**: strange, exaggerated, or wrong in some way.
- **Spatial separation**: if a cell already appears earlier in the route, place the new item in a clearly distinct spot within it.
- **Reach for a go-to blocker when stuck**: if two neighboring items have no natural connection, use one of the templates in *Go-To Blockers* below rather than straining for a bespoke one.
- **Close the loop**: the final stop's blocker must be physically cleared by the first stop's item.

As you add each stop, briefly walk the route from the beginning to reinforce the chain before continuing.

### Step 4: Rehearse the Route
Walk the route from start to finish, moving stop to stop through the narrative chain. Repeat until the route flows as a single continuous loop. The goal is for each blocker to make the next item feel inevitable.

---

## Congruity and Incongruity

These two principles serve different functions and should be applied to different parts of each stop.

**Congruity** (things fitting where they belong) strengthens the associative chain. An item that makes sense for its cell is easy to reconstruct.

**Incongruity** (things being strange, wrong, or bizarre) strengthens individual item salience.

The practical rule: **balance congruity with incongruity.** The Cellar is flooded and you can't cross it — that's congruent. What you need to cross it is an inflatable crocodile wearing — that's incongruent.

---

## Go-To Blockers

Building a blocker requires inventing a reason why the next item clears the current one. When the two items are closely related (a key and a lock, food and a hungry troll), the blocker writes itself. When they are unrelated — a **broom** and a **blueberry** — the search for a connection becomes a chore, and the effort slows route-building.

The fix is a set of **blocker glues**: general-purpose templates that can join *any* two items. Instead of searching for a natural connection, pick a glue and drop the two items into it.

### 1. Mediate with an NPC
A character stands between you and the item, and the next item is what they want.

> *To get to the broom, feed the hungry maid with blueberries.*

The NPC carries the logic: hunger, greed, fear, a request. Almost any object can be food, a bribe, a gift, or a trade good, so this glue fits nearly every pair. NPCs also tend to be congruent with cells (a maid in the Hallway, a cook in the Kitchen, a monk in the Shrine).

### 2. Create a mechanical device
The item is locked inside a contraption, and the next item operates it.

> *To unlock the broom, put blueberries into the slots on a glass case.*

The next item becomes a key, coin, token, counterweight, or fuel. The shape of the device can echo the shape of the next item (round slots for blueberries, a long groove for a broom), which strengthens the link.

### 3. Create an arbitrary preference
The item is available but unusable until the next item changes it in some way.

> *The broom can't be used until it's stained with blueberries to make it look cool.*

This glue is the most flexible but the least logical, so it nicely balances *Congruity and Incongruity*. Keep it vivid and specific so the preference is memorable even if it isn't sensible. Attaching the preference to someone — the item is alive, or a character insists — moves it toward the NPC glue and makes it sturdier.

### 4. Create a physical barrier
The next item physically buries, surrounds, or blocks the current one.

> *The broom is buried in blueberries.*

This is the simplest glue and works with any item that can exist in large quantity or large size. Note that the direction is reversed from the others: here the next item is the *obstacle*, and clearing it means acquiring it (digging through the blueberries, eating your way through, etc.). Make sure that act of clearing is vivid so that the next item is remembered as something you *need* rather than just something in the way.

---

## Inserting an Item

This is the Quest System's key capability.

When a new item must be inserted between two existing stops:

1. **Encode** the new item as an image.
2. **Assign it a cell**, placing it in a spatially distinct location within that cell.
3. **Construct a blocker** that arises from that cell and is cleared by the item that previously followed the insertion point.
4. **Reroute**: update the blocker of the preceding stop so that it can only be cleared by the new item, and confirm the new item's blocker is cleared by the stop that previously followed.

Only the route changes — specifically, the two blockers immediately surrounding the new stop. The map and all other stops remain untouched. Think of it as a new objective appearing mid-quest.

Rehearse the updated route, paying extra attention to the narrative transitions immediately before and after the new stop.

---

## Using the Same Map for Multiple Quests

Because the map is permanent infrastructure, it can support multiple quests simultaneously. Each quest is simply a different route through the same grid.

The main risk is interference. Items from different quests may compete if they share a cell and their images blur together. Avoid reusing the same objects for different quests.

---

## Quest Types

Every quest has a **type**, chosen in the dropdown that appears when you click the quest's name card:

- **Blockers** (the default): an ordinary quest, as described above.
- **Calendar**: a quest for the days of the year. See *The Calendar Quest* below.
- **Events**: a quest of dated stops, each linked to its day in the Calendar. See *The Events Quest* below.

---

## The Calendar Quest

A quest of type **Calendar** is special: its route is the year itself. It holds one stop per day, 366 in all (February 29 included), in date order. The first stop is January 1 and the last is December 31, and as in every quest, the last day's blocker is cleared by the first day's item, so the year loops.

Give each day one memorable item. Once built, the Calendar is permanent infrastructure, like a map. Other quests can borrow its items to attach a date to something.

### Day codes

Instead of a stop number, each Calendar stop is labeled with a four-digit **day code**, *MMDD*:

- **The first two digits are the month**, 01 for January through 12 for December.
- **The last two digits are the day of the month**, 01 through 31.

The app shows the code with a dot between the month and the day, and the quest file stores it without one:

```
January 1     01.01  (0101)      October 31    10.31  (1031)
January 5     01.05  (0105)      November 12   11.12  (1112)
February 29   02.29  (0229)      December 31   12.31  (1231)
```

A day's code depends only on its position in the route, so keep the Calendar at exactly 366 stops in date order. Inserting or deleting a stop would shift every later day to a different date.

### Linking a date to another quest

Any stop can combine its own item with **foreign items**: items borrowed from other stops, in its own quest or another. Together they make a *compound item*. To date a stop, add the item of the day you want from the Calendar quest as a foreign item. The stop then shows that day's code next to its stop number, for example *STOP 07 - Day 01.05*.

When you recall the stop, the borrowed item calls up its day, and the day calls up its date.

---

## The Events Quest

A quest of type **Events** is a list of things that happen on particular dates: birthdays, appointments, deadlines. It works like any other quest, but each stop also has a **date**, picked from a calendar in its editing card.

- **The day's item is linked for you.** When you set a stop's date, the stop takes the item for that day from the first Calendar quest as a foreign item. Its own item and its setting are left alone: choose the setting yourself. Changing the date swaps the old day's item for the new one. If there is no Calendar quest yet, only the date is set.
- **Inserting asks for a date.** The new stop gets that date (and its day's item) and goes in its place by date; give it its own item afterwards.
- **Adding many events by hand?** Edit the quest file: write each date in the Stop column (`2026/01/03`) and leave Foreign empty. When the file loads, each dated stop gets its day's Calendar item; its Setting stays as you wrote it.
- **Stops stay in date order.** Setting or changing a date moves the stop to its place, and its foreign items move with it. Stops without a date wait at the end.
- **The stop shows its full date**, for example *2026/1/3 Sat*.

Because the stops are in date order, the route walks through the events as they happen. Each event's compound item joins it to its day in the Calendar, so the event calls up its date.

If the Calendar quest is deleted, stops that borrowed its items keep the combined name as their own item, as with any deleted foreign item.

---

## Memory Cost

The Quest System is more cognitively demanding than the method of loci, where the route is fixed. Here, the route must be actively held and maintained as a closed loop. For long lists or multiple simultaneous quests, budget more rehearsal time than you might expect.

The payoff is flexibility and longterm storage: insertion is genuinely cheap, the map never needs to be rebuilt, and capacity is effectively unlimited. The effort to create the route can result in longer term retention.

---

## Notes & Open Questions

*This section is for your feedback and development of the system.*

---

## Changelog

### v0.7
- Day codes are now four digits, *MMDD* (November 12 is 1112, shown as 11.12), replacing the three-digit codes that added 50 in November and December.

### v0.6
- Added **Quest Types** (Blockers, Calendar and Events) and **The Events Quest** section: dated stops kept in date order, each linked to its day in the Calendar.
- The Calendar quest is now chosen by type rather than by name.

### v0.5
- Added **The Calendar Quest** section: a 366-stop quest for the days of the year, its three-digit day codes, and how other quests link a date to a stop through foreign items.

### v0.4
- Added **Go-To Blockers** section: four general-purpose "blocker glues" (mediate with an NPC, mechanical device, arbitrary preference, physical barrier) for linking unrelated items, plus guidance on using them.
- Added a pointer to Go-To Blockers in *Step 3: Build the Route*.
- Added this changelog.

### v0.3
- Baseline version (no changelog kept before v0.4).