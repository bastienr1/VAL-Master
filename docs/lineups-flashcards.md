# Line-up flashcards: a refresher deck

`/plays/lineups/flashcards`, the line-ups header's **Flashcards** tab.

A refresher, not a drill: nothing is pointed at on the map and nothing is
graded by the app. Each line-up is one card. The front is where it lands; the
back is how to get it there.

## The card

One sheet, after Bastien's mockup (2026-12-05): the question on top, the answer
under it, revealed in place rather than flipped.

**The look** (second mockup, 2026-12-05), in the app's own fonts:
- behind the question, the map's painting, top left, fading out: the map
  page's header art when one is uploaded (`mapheader.<uuid>`, then
  `map.<uuid>` in `art_slots`), else the game's map splash;
- behind the landing picture, the agent's full portrait with a glow in their
  colour, and two slashes in it;
- the agent's colour (`agentColor`, made vivid: the game's backdrop colours
  are dark) fills the slanted tabs; frames and lines glow in that colour
  lifted towards cyan (`--glow`);
- cut-corner boxes (`Chamfer`): the map pill and the card's number, "Lands
  here", the Answer panel, "Show the answer";
- red accents: slashes and a line by "Line-up flashcard", a dash before the
  question, a hatch bottom left, a mark on the Answer panel.

**Over the landing picture:** the map and side in a pill and the card's number
in the deck (`3 / 9`; "Again" when it came back).

**The question** (left on a wide screen, first on a phone):
- "Line-up flashcard" with its red marks, under the map's painting;
- the **Question** tab and the purpose as a red tag;
- the title, large;
- "Where do you stand, and where do you aim?"

**Where it lands** (right): the Result picture in a large slanted frame, marked
"Lands here"; "No Result picture" when it has none.

**The answer**, under the **Answer** tab:
- the ability, always shown: its icon in a ring in the agent's colour with the
  agent's, its name and key (`Recon Bolt (E)`), the agent. Three line-ups can
  share a title ("A Site from A Main") and differ only by ability;
- **01 Stand here** (with the stand callout, "A Lobby") and **02 Aim here**:
  the Stand and Aim pictures, blurred under "Show the answer" until Space,
  Enter or a click on the card reveals them; then each opens full size;
- once revealed, **03 Throw**: the recipe as chips (`recipeParts`): Stance,
  Movement, Click, Charge, Bounces. An unwritten part is a dashed "not written"
  chip, so a gap shows and can be filled on the board;
- the note, then the clip and **Open on the board ↗**.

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

2026-12-05, second mockup: Haven (his uploaded painting), Abyss (the game's
splash), at 1440 px before and after the reveal, and on a phone (375 px, no
sideways scroll).

2026-12-05, after the mockup restyle, signed in, on the Abyss deck: the card at
1440 px (question left, landing right, Sova's portrait and slashes in a vivid
blue, the answer blurred, then revealed with 01, 02, 03); a card with no
pictures (three "No … picture" frames); a phone (375 px: the question, the
landing, the answer stacked; no sideways scroll); the keys still run the deck.

Before it, on the same deck (9 Sova line-ups):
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
