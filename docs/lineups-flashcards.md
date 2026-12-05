# Line-up flashcards: a refresher deck

`/plays/lineups/flashcards`, the line-ups header's **Flashcards** tab.

A refresher, not a drill: nothing is pointed at on the map and nothing is
graded by the app. Each line-up is one card. The front names it and asks how
it is thrown. The back shows the answer the way it is read before a game.

## The card

**Front:**
- the map and side, and the purpose when it has one;
- the agent and the ability's icon, its name and key (`Recon Bolt (E)`): three
  line-ups can share a title ("A Site from A Main") and differ only by ability;
- the title, and "How do you throw it?".

Space, Enter or a click shows the back.

**Back:**
- the three pictures (Stand, Aim, Result), each opening full size; a missing
  one is a dashed "No Aim picture";
- "How to throw it", part by part (`recipeParts`): Stance, Movement, Click,
  Charge, Bounces. An unwritten part reads "Not written", so a gap shows and can
  be filled on the board;
- the note, the clip when there is one, and **Open on the board ↗**.

## A run through the deck

- **Knew it** (→ or K) takes the card out of the deck.
- **Again** (← or A) puts it back at the end, so it comes round once more
  before the deck ends; the last card left stays until it is known.
- The bar counts the cards known out of the deck; a card already missed once
  says "Again".
- **The end:** "9 cards · 7 knew it first time", the cards that took more than
  one go (each with a link to the board), **Go again** (a new shuffle) and
  **Only the n missed**.

Nothing is stored: a run lasts as long as the page. Remembering across days
which cards are missed would need a table; it is not built.

## Which line-ups

The address holds the deck, so other pages link into it (`flashcardsLink`,
`parseDeckFilter`):

- `?map=&agent=&side=&purpose=`: each narrows, the purpose as on the library
  (`none` for line-ups without one). The page offers them as a map and an agent
  menu, side chips and the library's purpose chips.
- `?id=`: one line-up alone. A line-up's card on the board has a **Flashcard**
  tab that opens it this way; the page then offers "All of Abyss attack".

**Order** (`deckLineups`): the library's (map, agent, side, ability C Q E X,
title), shuffled by default (`shuffled`, seeded); **Shuffle** off keeps the
library's order.

**Links in:** the library's Flashcards tab carries the map, agent, side and
purpose it is on; the deck's Library tab carries them back.

## Code

- `src/lib/lineupFlashcards.ts`: pure, tested (`lineupFlashcards.test.ts`):
  the filter and its address, the deck and its order, the session (`answer`,
  `finished`, `summary`) and the recipe's parts.
- `src/pages/LineupFlashcards.tsx`: the page, `Flashcard` and `DeckRun` (one
  run, keyed by the deck's order and the run number, so a new filter or Go
  again starts fresh).
- `LineupsHeader` takes `active` and `links`: the Library and Flashcards tabs
  are links; Collections and My Line-ups stay "Soon".
- The line-ups come from `lineupsResource`, shared and invalidated by every
  write in `lineups.ts`.
