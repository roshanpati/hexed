# HEXED

A two-phone memory game with a push-your-luck twist. Static site: no build step, no server of its own.

## How to play

1. Open the site, tap **Start a game**, send the rival link to a friend. Each of you plays on your own phone.
2. On your turn, flip two tiles. A match is yours, and you may flip again or **Bank**.
3. Each extra pair in one turn is worth 1 more point. A miss ends the turn and banks what you found.
4. Flip a hex and you lose everything found this turn. Power pairs (Torch, Mirror, Hand, Amulet, Seal) fire when matched.
5. When only hexes are left, the higher score wins. **Practice round** on the first screen teaches it in about a minute.

## Run it locally

```sh
npm install                       # dev tools only (playwright, mqtt for the live sync test)
python3 -m http.server 8766       # from this folder, then open http://localhost:8766/
```

Links look like `index.html#r=ROOMCODE&s=1` (seat 1) and `&s=2` (seat 2). The two phones sync through public MQTT brokers; each phone writes only its own list of moves, and both compute the same game from them.

## Tests

With the local server running (set `BASE` if it is on another port, for example `BASE=http://localhost:8793/`):

```sh
node --test test/rules.test.mjs   # rules, literal boards
node test/sim.mjs                 # balance simulation
node test/net.live.mjs            # live sync over the public brokers
node test/e2e.mjs                 # two phones play a full game by tapping, then a rematch
BROWSER=webkit node test/e2e.mjs  # same, in WebKit (Safari engine)
REDUCED=1 node test/e2e.mjs       # same, with Reduce Motion on
node test/e2e-tour.mjs            # the practice round, start to end, then replay and skip
node test/shots.mjs               # screenshots at 4 sizes into test/shots/, plus contact-sheet.png
```

## Files

`engine.js` rules (pure) · `net.js` sync · `app.js` screens and the animation queue · `tiles.js` tile art · `ui-anim.js` every motion value · `sound.js` sound and vibration · `tour.js` practice board and spotlight · `DESIGN.md` design notes.
