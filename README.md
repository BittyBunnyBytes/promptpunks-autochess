# PromptPunks Autochess

A merge-style auto-battler for Reddit posts, for communities that like quick strategy games. Hire fighters, merge matching pairs, arrange them on a hex board and outlast three computer rivals. Everyone gets the same challenge each day, and the best scores appear on the post.

**Status:** local prototype. It has not been uploaded to Reddit or tried on a real phone.

## How to play

- Tap a card to hire a fighter. Every purchase deals three new cards.
- Two of the same fighter and star merge into the next star, up to four, and return one credit.
- Drag fighters to arrange them, or tap one and then a tile. Drop one on the cards to sell it.
- Two or four different fighters that share a trait get a bonus.
- Losing a fight costs hearts. The last one standing wins.

## Units

`src/shared/units.ts` holds the roster: 18 units costing 2 to 5 credits, each with its own ability and two of the six traits.

| Role | Played by | Job | Units |
|---|---|---|---|
| Tank | Abby | Drawn attacks, charges by being hit | Aegis 2, Bastion 3, Titan 4, Colossus 5 |
| Fighter | Alice | Heals a little from its own damage | Breaker 2, Fury 2, Vandal 3, Catalyst 4 |
| Assassin | Bratty | Leaps to the enemy's back line | Flicker 2, Shade 3, Phantom 4 |
| Marksman | Bitty | Long range | Volley 2, Sting 2, Longshot 3 |
| Caster | Helga | Charges by itself, strong abilities | Remedy 2, Hex 3, Blaze 3, Nova 5 |

`npm run balance` plays tens of thousands of random fights and works out how strong each unit and trait really is, how team styles do against each other and how whole matches go. Add `-- --tune` to have it correct health and damage. Units of one price should be equally strong, and each extra credit buys about a fifth more. `npm test` fails if a unit drifts more than 12% from that. After changing `units.ts` or `battle.ts`, change `SAVE` in `game.ts`, because a match saved halfway is replayed with the new rules.

## Run it

Double-click **PromptPunks Autochess** on the desktop, or run `tools/launch.sh`. Add `--phone` to let a phone on your network connect.

    npm install
    npm run dev            http://127.0.0.1:8791  (HOST=0.0.0.0 to open it from a phone)
    npm test               rules, replay, fairness and server tests
    npm run test:browser   plays it in Chromium
    npm run build && npm run size

Tap "Round 1" in the game to show frame rate, then again for 2,000 and 7,000 extra sprites. Use this on real phones.

## How it is built

- `src/shared` is the game itself. It has no clock, no browser code and exact arithmetic, so a match is a seed plus a list of moves. The browser sends only that list and the server replays it to get the score.
- `src/engine` is the reusable part: flat sprites, mesh-warped characters, a frame loop that adapts to slow devices, and synthesised sound.
- `src/client/arena.ts` is the whole arena as a shader, with no picture behind it. It is drawn once into a texture that also stores how much each pixel glows, so each frame only needs one lookup plus moving light.
- `src/client/actors.ts` moves the characters. The drawn poses are blended, and the mesh adds breathing, weight shifts, trailing coat and hair, and springy leans and squashes. The shadow is the same mesh laid flat.
- `src/client/cast-*.webp` are the only game pictures: Helga, Bitty, Alice, Abby and Bratty, 20 poses each, about 170 KB per character. They load one at a time, the ones in play first. Edit or add sheets in `art/`, then run `python3 tools/sheet.py` (needs Pillow and numpy). A new character needs four 1536 x 1024 green-screen sheets in the same layout, a name in `CAST`, and a number in `LOOK` in `game.ts`.
- `src/shared/commanders.ts` picks each day's commander and three rivals from all five characters. In any five days everyone leads once. The feed page lets a player pick someone else for the day; it only changes looks, and the pick stays in `localStorage`. `sheet.py` also writes `hero-*.webp` for the feed page, which downloads only today's.
- `src/server` is the Devvit server. `src/dev` stands in for Reddit locally and is never built.

## Devvit rules and how they are met

| Rule | Here |
|---|---|
| Inline posts must not block scrolling; taps only | The inline page only has buttons to tap, no gesture handlers and `touch-action: pan-y` |
| Expanded mode only after a tap | `requestExpandedMode` runs from the Play button |
| No outside requests from the page | Everything is bundled, and `http` is disabled |
| Mute button, no sound when hidden | Sound starts after a tap and stops when hidden |
| No third-party or Reddit IP | Original characters, names and sounds |
| Limited data, deletions respected | Only user ID, name and daily best, deleted after three days |

## Before publishing

- Playtest on a private subreddit with real iPhones and Android phones.
- Devvit has no account-deletion trigger; scores and names expire after three days instead. Confirm that Reddit accepts this.
- The daily challenge can be replayed for a better score, so repeat players have an advantage.
- Tune balance with real players.
- Three or four units share each character, told apart by outline colour and trait icons.
