# HEXED design notes

## Concept and signature moment

Two friends, two phones, one shared board of face-down tiles. The game is memory plus nerve: every flip is public, so the board is a shared memory test, and every match asks "one more?". The signature moment is the hex: the cursed tile flares, the board shakes, the haul chips fall out of the tray, and the rival watches it happen at the same time on their own phone. It is the moment people talk about afterwards ("I had 14 at risk and flipped the hex").

## Look: a lacquer table, porcelain tiles

| Token | Value | Use |
|---|---|---|
| Ground | `#12040A` to `#3A0E18` radial | oxblood lacquer table |
| Face-down tile | black lacquer, silver hexagon inlay | the same for every tile; no hints |
| Face-up tile | porcelain `#EEF1F4` gradient | art sits on porcelain, so colours read |
| Me | celadon `#9FE3D6` | my plate, my turn glow on the board |
| Rival | saffron `#F2B75B` | rival plate, rival turn glow |
| Hex | vermilion `#FF4B2B` on black | the only red-glow face |
| Type | Unbounded 600/800 (display), Figtree 500-800 (interface) | geometric display face, no serif |

Chosen against the sister game SWIPE (ink-blue vault, gold) and against the banned list: no forest green, no cream or paper grounds, no terracotta, no chartreuse, no purple gradient, no neon on dark grey.

## Tile art (`tiles.js`)

Original SVG, 64 x 64. Each kind differs by silhouette first and colour second, so it reads for colour-blind players: crown (three points), goblet (chalice), coins (two round coins with square holes), torch (flame on a handle), mirror (hand mirror), hand (open palm), amulet (teardrop with an eye), seal (scalloped wax seal with a hexagon stamp), hex (hexagon with an evil eye and cracks). The point value sits in the top-left corner of every face except the hex.

## Layout

| Size | Layout |
|---|---|
| 390 x 844, 360 x 740 (phones) | rival plate on top, board, this-turn tray, my plate at the bottom. The board sits low so its lower rows and the Bank control are in thumb reach. Tiles measure 48 px at 360 wide and 53 px at 390 (44 px minimum). |
| 820 x 1180 (tablet, portrait) | same stack, bigger tiles and gaps, board up to 700 px. |
| 1440 x 900 (desktop) | three columns: rival card, board, my card; the tray sits under the board. Cards show the full bank. The landing and lobby go to two columns. |
| short landscape phones | tray moves to the right column. |

## One primary action per moment

- flip phases: the board is the only action.
- decide: tap any face-down tile to keep going (one tap sends continue + flip), or **Bank N** in the tray.
- power: the board lights up for picks (Torch, Mirror) or a sheet lists the rival's pairs (Hand); **Skip** is a quiet text control.
- No instruction sentences in the real game. The only teaching is the practice round (the founder's override for games).

## Motion (`ui-anim.js`)

Every duration and easing lives in one object `M` and is copied into CSS variables `--t-*`; no timing literals elsewhere. Animation is driven by the engine log: each phone animates only events it has not shown yet, in order, so both phones see the same beat. More than 6 new events at once (reload, reconnect) jump straight to the final state.

| Moment | Motion | Time |
|---|---|---|
| flip | 3D turn of the tile (P22 reveal flip) | 260 ms |
| miss | both stay face up, then flip back; the next player waits for it | 1200 ms hold |
| match | pair snaps, both faces fly into the tray as a chip | 360 + 480 ms |
| hex | tile flares and shakes, board vignette, chips fall, minus points float up | 1150 ms hold |
| torch | actor: 2 faces shown; watcher: the same 2 tiles glow, face down | 2500 ms |
| mirror | two tiles lift and slide to each other's place | 640 ms |
| bank | chips fly to the score, score counts up | 520 ms |
| sheets | follow the finger, spring back or away (P07), bounce 0.3 | spring |
| tile press | small tilt toward the finger (P88) | live |

Reduce Motion: flips become crossfades, no shakes, no flights or tilts; timing of holds stays the same so both phones stay in step. No loop runs forever; the landing story plays once.

## Sound and vibration (`sound.js`)

Synthesised with WebAudio, no files. One haptic per meaning (P58): tick (own flip), snap (match), alarm (hex), bank, select. Vibration only runs after a user tap and fails silently where it does not exist (iPhone Safari). Mute is stored per device.

## Privacy and fairness

A face-down kind is never put in the page: the front face is emptied after every flip-back. There is no "seen" marker, history or hint. The Torch peek exists only on the actor's phone; the watcher's page receives which 2 tiles glowed, not what they are.

## Accessibility

Every tile is a button named like "Row 2, tile 5, face down" (or the kind when face up, or "empty"). Focus is visible. Kinds differ by shape, not only colour. A polite live region announces flips, matches and hexes.

## References

Values below are my estimates from well-known layouts of these games, not fresh measurements taken in this session.

| Game | What HEXED takes from it |
|---|---|
| Concentration / Memory (classic card game) | the face-down grid and the flip-two turn; all flips public |
| Can't Stop (Sid Sackson) | push your luck: keep rolling or stop and bank; a bust loses the turn's progress (our hex) |
| Zombie Dice | a visible "bust" symbol that ends the turn and wipes the haul; short turns, lots of table talk |
| Balatro | score count-up and chip flights that make points feel physical; small tilt on press |
| Microsoft Mahjong / Mahjong Titans | porcelain tile faces with depth on a dark table; tile size around 14-16% of board width |
| Clash Royale | rival at the top, me at the bottom; a short fixed emote set instead of chat |
| Wordle | one reveal flip at a steady pace, with the result readable at a glance on both sides |
