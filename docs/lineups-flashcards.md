# Line-up flashcards: a refresher deck

`/plays/lineups/flashcards`, the line-ups header's **Flashcards** tab.

A refresher, not a drill: nothing is pointed at on the map and nothing is
graded by the app. Each line-up is one card. The front is where it lands; the
back is how to get it there.

## The card

**Front: where it lands.** The Result picture fills the card (4:3 on a phone,
16:9 wider), with scrims so what is over it reads on any picture:
- top left, the ability as a chip, large: its icon with the agent's, its name
  in the accent colour and its key (`Recon Bolt E`). Three line-ups can share a
  title ("A Site from A Main") and differ only by ability;
- top right, the map and side, and the purpose as a red tag;
- at its foot, "Lands here" and the title;
- under the picture, "Where do you stand, and where do you aim?" and **Show**.

A line-up without a Result picture shows "No Result picture" in its place.
Space, Enter or a click anywhere on the card shows the back.

**Back: how to throw it**, in order:
- a header recalling the front: a small Result picture, the title, the place
  and the ability chip;
- **1 Stand** with its callout ("B Link") and **2 Aim**: the Stand and Aim
  pictures side by side, each opening full size;
- **3 Throw**: the recipe as chips (`recipeParts`): Stance, Movement, Click,
  Charge, Bounces. An unwritten part is a dashed "not written" chip, so a gap
  shows and can be filled on the board;
- the note, then the clip and **Open on the board ↗** in the footer.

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

## Checked

2026-12-05, signed in, on the Abyss deck (9 Sova line-ups):
- **The front:** the Result picture with the chip, place, purpose and title
  over it; a line-up without one showed "No Result picture".
- **The back:** 1 Stand ("B Link"), 2 Aim, 3 Throw with Click "not
  written", the note.
- **A phone (375 px):** the front picture taller, the back header wrapping,
  no sideways scroll.
- **A full run with the keys:** one card answered Again came back last; the
  end read "9 cards · 8 knew it first time" with that card listed. **Only the
  1 missed** started a deck of one.
- **The board:** a line-up's **Flashcard** tab opened the deck on it alone,
  with "All of Abyss attack".
