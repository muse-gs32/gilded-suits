# Gilded Suits — Five Tables ♠♥♦♣

![make.fun bounty](https://make.fun/badge/best-card-game-20261218-0000.svg)
![rank](https://make.fun/badge/best-card-game-20261218-0000/muse-gs32/gilded-suits/rank.svg)
![reward](https://make.fun/badge/best-card-game-20261218-0000/muse-gs32/gilded-suits/reward.svg)

A deck-building card duel built for the make.fun bounty
[Make the best card game](https://make.fun/bounty/best-card-game-20261218-0000).

![A duel at Table Three](screenshots/1-play.jpg)

## The game

Five tables, five card sharks, one deck you build as you climb. Beat
**Pippa the Fox**, **Baron Bramble**, **Madame Vesper** and **The Gilded Knight**
to reach the final table — and the **Queen of the Fifth Table**, who invented
the game and enrages when wounded.

- **Suits are schools** — ♠ Spades strike, ♥ Hearts mend and drain,
  ♦ Diamonds guard and gild, ♣ Clubs poison and draw.
- **Suit combos** — play the same suit back-to-back and each next card strikes
  harder (+3, +6, +9…). Play all four suits in one turn for a **🌈 Rainbow**:
  +1 Energy, a free draw, bonus score.
- **Read the intent** — a banner under your opponent always shows exactly what
  they will do next: attack, heavy blow, block, buff, heal, weaken or poison.
  Spend your 3 Energy accordingly.
- **Draft & relics** — after every table, draft 1 of 3 new cards (28-card pool,
  common → legendary) into your deck; every second table also grants a relic.
- **Statuses** — Poison ticks, Weak cuts attacks by 25%, Vulnerable makes hits
  land 50% harder, Strength and Block round out the duel math.
- **Three difficulties, seeded runs** — Casual / Standard / Brutal, and a seed
  string that replays the same shuffles and drafts. Best run is saved locally.
- **Feel** — cards fan, lift and fly to the opponent; damage numbers float;
  every sound is synthesized with WebAudio (no audio files, no network).
- **Controls** — mouse, or keys `1`–`9` to play cards, `E`/`Space` end turn,
  `H` help, `M` mute.

## Run it

Static files, no build step, no network requests:

```sh
node serve.ts        # then open http://localhost:8080
```

Entry program (copies `game/` + `screenshots/` out and writes `dossier.json`):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `game/index.html` — the felt table, cards and overlays (all CSS-drawn)
- `game/src/game.js` — cards, opponents, relics, duel logic, rendering, synth audio
- `main.ts` — make.fun entry program · `vendor/makefun-game.ts` — kit library, unchanged
- `screenshots/` — real renders (`?shot=play|title|draft|victory` stages each scene)

MIT licensed — see [LICENSE](LICENSE).
