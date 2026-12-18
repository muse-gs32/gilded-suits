'use strict';
/* Gilded Suits — Five Tables.
   A deck-building card duel: climb five tables, draft a card after every win,
   chain suits for combo damage, and read the opponent's intent before it lands.
   Everything is drawn with CSS and suit glyphs; every sound is synthesized. */

// ---------------------------------------------------------------- utilities
const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const params = new URLSearchParams(location.search);

// Seeded RNG (mulberry32) so a seed string replays the same run.
function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function makeRng(seedStr) {
  let a = hashSeed(seedStr) || 1;
  return function rng() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rng = makeRng('gilded');
const randInt = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------- audio
// Tiny WebAudio synth: no audio files, every cue is an oscillator envelope.
let audioCtx = null;
let muted = localStorage.getItem('gilded-muted') === '1';
function ensureAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; }
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}
function tone(freq, dur, type, gain, slideTo, delay) {
  if (muted || !audioCtx) return;
  const t0 = audioCtx.currentTime + (delay || 0);
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = type || 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(gain || 0.12, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(audioCtx.destination);
  osc.start(t0); osc.stop(t0 + dur + 0.02);
}
const sfx = {
  click: () => tone(620, 0.07, 'triangle', 0.08),
  draw: () => tone(340, 0.12, 'sine', 0.07, 560),
  play: () => { tone(480, 0.1, 'triangle', 0.1, 760); },
  hit: (big) => { tone(big ? 150 : 210, 0.18, 'sawtooth', 0.11, 70); tone(90, 0.22, 'sine', 0.14, 50); },
  block: () => tone(240, 0.14, 'square', 0.06, 180),
  heal: () => { tone(520, 0.22, 'sine', 0.09); tone(780, 0.3, 'sine', 0.09, null, 0.1); },
  poison: () => tone(300, 0.3, 'sine', 0.09, 140),
  combo: (n) => tone(520 + n * 130, 0.16, 'triangle', 0.12),
  hurt: () => tone(180, 0.25, 'sawtooth', 0.12, 90),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.34, 'triangle', 0.12, null, i * 0.13)),
  lose: () => [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4, 'triangle', 0.11, null, i * 0.16)),
  draft: () => { tone(659, 0.18, 'sine', 0.1); tone(988, 0.28, 'sine', 0.1, null, 0.09); },
};

// ---------------------------------------------------------------- card data
// Suits are the four schools: spades strike, hearts mend, diamonds guard, clubs poison.
const SUITS = {
  spades:   { glyph: '♠', name: 'Spades',   school: 'Strike' },
  hearts:   { glyph: '♥', name: 'Hearts',   school: 'Mend' },
  diamonds: { glyph: '♦', name: 'Diamonds', school: 'Guard' },
  clubs:    { glyph: '♣', name: 'Clubs',    school: 'Venom' },
};
const SUIT_KEYS = Object.keys(SUITS);

// fx keys: dmg, hits, block, heal, draw, energy, poison, weak, vuln, str, drain, gold(score)
const CARDS = {
  // starter cards
  cut:      { name: 'Keen Cut',      suit: 'spades',   cost: 1, rarity: 'common', fx: { dmg: 7 },               text: 'Deal <b>7</b> damage.' },
  guard:    { name: 'Table Guard',   suit: 'diamonds', cost: 1, rarity: 'common', fx: { block: 8 },             text: 'Gain <b>8</b> Block.' },
  sip:      { name: 'Warm Sip',      suit: 'hearts',   cost: 1, rarity: 'common', fx: { heal: 5, block: 3 },    text: 'Heal <b>5</b>. Gain <b>3</b> Block.' },
  thorn:    { name: 'Thorn Jab',     suit: 'clubs',    cost: 1, rarity: 'common', fx: { dmg: 4, poison: 3 },    text: 'Deal <b>4</b> damage. Apply <b>3</b> Poison.' },
  // spades — strike
  flurry:   { name: 'Twin Flurry',   suit: 'spades',   cost: 1, rarity: 'common', fx: { dmg: 4, hits: 2 },      text: 'Deal <b>4</b> damage twice.' },
  lunge:    { name: 'Duelist Lunge', suit: 'spades',   cost: 2, rarity: 'rare',   fx: { dmg: 15 },              text: 'Deal <b>15</b> damage.' },
  riposte:  { name: 'Riposte',       suit: 'spades',   cost: 1, rarity: 'rare',   fx: { dmg: 6, block: 6 },     text: 'Deal <b>6</b> damage. Gain <b>6</b> Block.' },
  execution:{ name: 'Final Verdict', suit: 'spades',   cost: 3, rarity: 'epic',   fx: { dmg: 26 },              text: 'Deal <b>26</b> damage.' },
  whet:     { name: 'Whetstone',     suit: 'spades',   cost: 1, rarity: 'rare',   fx: { str: 2 },               text: 'Gain <b>2</b> Strength for this duel.' },
  expose:   { name: 'Expose Flaw',   suit: 'spades',   cost: 1, rarity: 'common', fx: { dmg: 5, vuln: 2 },      text: 'Deal <b>5</b> damage. Apply <b>2</b> Vulnerable.' },
  // hearts — mend
  embrace:  { name: 'Kind Embrace',  suit: 'hearts',   cost: 1, rarity: 'common', fx: { heal: 9 },              text: 'Heal <b>9</b>.' },
  drain:    { name: 'Scarlet Drain', suit: 'hearts',   cost: 2, rarity: 'rare',   fx: { dmg: 10, drain: 6 },    text: 'Deal <b>10</b> damage. Heal <b>6</b>.' },
  heartbeat:{ name: 'Second Heart',  suit: 'hearts',   cost: 2, rarity: 'epic',   fx: { heal: 14, draw: 1 },    text: 'Heal <b>14</b>. Draw <b>1</b> card.' },
  soothe:   { name: 'Soothe',        suit: 'hearts',   cost: 0, rarity: 'common', fx: { weak: 2 },              text: 'Apply <b>2</b> Weak. Costs nothing.' },
  pulse:    { name: 'Pulse Wave',    suit: 'hearts',   cost: 1, rarity: 'rare',   fx: { dmg: 8, heal: 3 },      text: 'Deal <b>8</b> damage. Heal <b>3</b>.' },
  // diamonds — guard
  aegis:    { name: 'Gilded Aegis',  suit: 'diamonds', cost: 2, rarity: 'rare',   fx: { block: 16 },            text: 'Gain <b>16</b> Block.' },
  mirror:   { name: 'Mirror Shard',  suit: 'diamonds', cost: 1, rarity: 'rare',   fx: { block: 7, dmg: 5 },     text: 'Gain <b>7</b> Block. Deal <b>5</b> damage.' },
  jackpot:  { name: 'Jackpot',       suit: 'diamonds', cost: 1, rarity: 'epic',   fx: { energy: 2, draw: 1 },   text: 'Gain <b>2</b> Energy. Draw <b>1</b> card.' },
  vault:    { name: 'The Vault',     suit: 'diamonds', cost: 3, rarity: 'legendary', fx: { block: 24, gold: 40 }, text: 'Gain <b>24</b> Block and <b>40</b> Score.' },
  bribe:    { name: 'Velvet Bribe',  suit: 'diamonds', cost: 1, rarity: 'common', fx: { weak: 2, gold: 15 },    text: 'Apply <b>2</b> Weak. Gain <b>15</b> Score.' },
  // clubs — venom & draw
  venom:    { name: 'Venom Coat',    suit: 'clubs',    cost: 1, rarity: 'common', fx: { poison: 6 },            text: 'Apply <b>6</b> Poison.' },
  insight:  { name: 'Club Insight',  suit: 'clubs',    cost: 0, rarity: 'rare',   fx: { draw: 2 },              text: 'Draw <b>2</b> cards. Costs nothing.' },
  bramble:  { name: 'Bramble Wall',  suit: 'clubs',    cost: 1, rarity: 'common', fx: { block: 6, poison: 3 },  text: 'Gain <b>6</b> Block. Apply <b>3</b> Poison.' },
  catalyst: { name: 'Catalyst',      suit: 'clubs',    cost: 1, rarity: 'epic',   fx: { poisonX2: true },       text: 'Double the enemy\'s Poison.' },
  feast:    { name: 'Rot Feast',     suit: 'clubs',    cost: 2, rarity: 'rare',   fx: { dmg: 9, poison: 5 },    text: 'Deal <b>9</b> damage. Apply <b>5</b> Poison.' },
  // rainbow / wild
  masquerade:{ name: 'Masquerade',   suit: 'hearts',   cost: 1, rarity: 'epic',   fx: { dmg: 6, block: 6, draw: 1 }, text: 'Deal <b>6</b>, gain <b>6</b> Block, draw <b>1</b>.' },
  allin:    { name: 'All In',        suit: 'diamonds', cost: 2, rarity: 'legendary', fx: { dmg: 18, draw: 2 },  text: 'Deal <b>18</b> damage. Draw <b>2</b> cards.' },
  encore:   { name: 'Encore',        suit: 'clubs',    cost: 1, rarity: 'rare',   fx: { energy: 1, draw: 1 },   text: 'Gain <b>1</b> Energy. Draw <b>1</b> card.' },
};
const DRAFT_POOL = Object.keys(CARDS).filter((id) => !['cut', 'guard', 'sip', 'thorn'].includes(id));
const STARTER_DECK = ['cut', 'cut', 'cut', 'guard', 'guard', 'guard', 'sip', 'sip', 'thorn', 'thorn', 'flurry', 'bribe'];

// ---------------------------------------------------------------- opponents
// intent kinds: attack, heavy, block, buff, heal, weaken, poison
const OPPONENTS = [
  { name: 'Pippa the Fox', title: 'Table One · card sharp & pickpocket', face: '🦊', suit: 'diamonds', hp: 44,
    pattern: ['attack', 'attack', 'block', 'weaken', 'attack', 'heavy'],
    taunt: '"First table is friendly, darling. Mostly."' },
  { name: 'Baron Bramble', title: 'Table Two · lord of the thorny clubs', face: '🦉', suit: 'clubs', hp: 62,
    pattern: ['poison', 'attack', 'block', 'attack', 'buff', 'heavy'],
    taunt: '"My garden eats challengers. Slowly."' },
  { name: 'Madame Vesper', title: 'Table Three · the heart that never breaks', face: '🦢', suit: 'hearts', hp: 80,
    pattern: ['attack', 'heal', 'weaken', 'heavy', 'block', 'attack'],
    taunt: '"Sit, dear. Let me mend you — then end you."' },
  { name: 'The Gilded Knight', title: 'Table Four · blade of the house', face: '♞', suit: 'spades', hp: 98,
    pattern: ['attack', 'buff', 'heavy', 'attack', 'block', 'heavy'],
    taunt: '"The house always fields its best sword."' },
  { name: 'Queen of the Fifth Table', title: 'Final Table · she invented the game', face: '👑', suit: 'spades', hp: 132, boss: true,
    pattern: ['heavy', 'attack', 'poison', 'buff', 'attack', 'heal', 'heavy'],
    taunt: '"Five tables, child. I am the fifth."' },
];

// ---------------------------------------------------------------- relics
const RELICS = [
  { id: 'chip',   icon: '🪙', name: 'Lucky Chip',     text: 'Start every duel with 8 Block.' },
  { id: 'glove',  icon: '🧤', name: 'Silk Glove',     text: 'Draw 1 extra card on turn 1 of each duel.' },
  { id: 'vial',   icon: '🧪', name: 'Venom Vial',     text: 'Your Poison deals +2 damage each tick.' },
  { id: 'heart',  icon: '💗', name: 'Spare Heart',    text: 'Heal 10 after every table you win.' },
  { id: 'lens',   icon: '🔍', name: 'Cheater\'s Lens', text: 'Combo bonus is +2 stronger.' },
  { id: 'boot',   icon: '🥾', name: 'Duelist Boots',  text: '+1 Energy on the first turn of each duel.' },
  { id: 'mirror', icon: '🪞', name: 'Pocket Mirror',  text: 'Reflect 3 damage whenever you are hit.' },
  { id: 'crown',  icon: '👑', name: 'Paper Crown',    text: '+25% Score from everything.' },
];

const DIFFICULTIES = {
  casual:   { label: 'Casual',   note: '90 HP · gentler tables',  playerHp: 90, enemyHp: 0.85, enemyDmg: 0.8 },
  standard: { label: 'Standard', note: '75 HP · the real game',   playerHp: 75, enemyHp: 1.0,  enemyDmg: 1.0 },
  brutal:   { label: 'Brutal',   note: '65 HP · the house cheats', playerHp: 65, enemyHp: 1.18, enemyDmg: 1.25 },
};

// ---------------------------------------------------------------- game state
const G = {
  screen: 'title', difficulty: 'standard', seed: 'gilded-1',
  table: 0, turn: 1, score: 0, busy: false,
  player: null, enemy: null,
  deck: [], drawPile: [], hand: [], discardPile: [],
  energy: 3, maxEnergy: 3,
  comboSuit: null, comboCount: 0, suitsThisTurn: new Set(), rainbowDone: false,
  relics: [], logLines: [],
  best: JSON.parse(localStorage.getItem('gilded-best') || '{"table":0,"wins":0,"score":0}'),
};
const hasRelic = (id) => G.relics.some((r) => r.id === id);
function addScore(n) {
  G.score += Math.round(hasRelic('crown') ? n * 1.25 : n);
}
function log(msg) {
  G.logLines.unshift(msg);
  G.logLines = G.logLines.slice(0, 9);
  $('log').innerHTML = G.logLines.map((l) => `<div>${l}</div>`).join('');
}
let toastTimer = null;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.style.opacity = '1';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.style.opacity = '0'; }, 1900);
}
function floatNum(anchorEl, text, color) {
  const r = anchorEl.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'floatNum';
  el.textContent = text;
  el.style.color = color;
  el.style.left = (r.left + r.width / 2 - 20 + (Math.random() * 44 - 22)) + 'px';
  el.style.top = (r.top + 8) + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1100);
}

function newRun(difficulty, seed) {
  G.difficulty = difficulty;
  G.seed = seed || ('gilded-' + Math.floor(Math.random() * 90000 + 10000));
  rng = makeRng(G.seed);
  const d = DIFFICULTIES[difficulty];
  G.table = 0; G.score = 0; G.relics = []; G.logLines = [];
  G.player = { hp: d.playerHp, maxHp: d.playerHp, block: 0, str: 0, poison: 0, weak: 0, vuln: 0 };
  G.deck = STARTER_DECK.slice();
  startDuel(0);
}

function startDuel(tableIdx) {
  G.table = tableIdx;
  G.screen = 'battle';
  G.turn = 1;
  G.busy = false;
  const base = OPPONENTS[tableIdx];
  const d = DIFFICULTIES[G.difficulty];
  const hp = Math.round(base.hp * d.enemyHp);
  G.enemy = {
    ...base, hp, maxHp: hp, block: 0, str: 0, poison: 0, weak: 0, vuln: 0,
    intentIdx: randInt(0, base.pattern.length - 1), enraged: false, handSize: 5,
  };
  G.player.block = hasRelic('chip') ? 8 : 0;
  G.player.str = 0; G.player.poison = 0; G.player.weak = 0; G.player.vuln = 0;
  G.drawPile = shuffle(G.deck.slice());
  G.hand = []; G.discardPile = [];
  G.maxEnergy = 3;
  log(`<b>${esc(base.name)}</b> takes the seat. ${esc(base.taunt)}`);
  hideOverlay();
  beginPlayerTurn(true);
}

function rollIntent() {
  const e = G.enemy;
  const kind = e.pattern[e.intentIdx % e.pattern.length];
  e.intentIdx++;
  const table = G.table;
  const dmgScale = DIFFICULTIES[G.difficulty].enemyDmg;
  const atk = Math.round((7 + table * 3 + randInt(0, 3)) * dmgScale);
  const heavy = Math.round((13 + table * 4 + randInt(0, 4)) * dmgScale);
  const intents = {
    attack: { kind, icon: '⚔️', value: atk, label: `Attack for ${atk}`, sub: 'Block it or take it on the chin' },
    heavy:  { kind, icon: '💥', value: heavy, label: `Heavy blow for ${heavy}`, sub: 'A haymaker — guard up!' },
    block:  { kind, icon: '🛡️', value: 9 + table * 3, label: `Gain ${9 + table * 3} Block`, sub: 'Strike now or wait it out' },
    buff:   { kind, icon: '🔥', value: 2, label: 'Gain 2 Strength', sub: 'Every later hit lands harder' },
    heal:   { kind, icon: '💚', value: 10 + table * 3, label: `Heal ${10 + table * 3}`, sub: 'Finish fast or out-damage it' },
    weaken: { kind, icon: '🌀', value: 2, label: 'Weaken you (2)', sub: 'Your attacks deal 25% less' },
    poison: { kind, icon: '☠️', value: 4 + table, label: `Poison you (${4 + table})`, sub: 'Ticks at the start of your turn' },
  };
  e.intent = intents[kind];
}

function drawCards(n) {
  for (let i = 0; i < n; i++) {
    if (G.hand.length >= 9) break;
    if (G.drawPile.length === 0) {
      if (G.discardPile.length === 0) break;
      G.drawPile = shuffle(G.discardPile);
      G.discardPile = [];
      log('Discard reshuffled into the draw pile.');
    }
    G.hand.push(G.drawPile.pop());
  }
}

function beginPlayerTurn(first) {
  // poison ticks on the player, block expires, fresh energy and hand
  if (G.player.poison > 0) {
    hurtPlayer(G.player.poison, true);
    log(`Poison bites you for ${G.player.poison}.`);
    G.player.poison = Math.max(0, G.player.poison - 1);
    if (checkDefeat()) { render(); return; }
  }
  if (!first) G.player.block = 0;
  G.energy = G.maxEnergy + (first && hasRelic('boot') ? 1 : 0);
  G.comboSuit = null; G.comboCount = 0;
  G.suitsThisTurn = new Set(); G.rainbowDone = false;
  $('playedRow').innerHTML = '';
  drawCards(first && hasRelic('glove') ? 6 : 5);
  rollIntent();
  sfx.draw();
  render();
}

// damage to the enemy, honouring block / vulnerable / weak / strength
function damageEnemy(raw, opts) {
  const e = G.enemy;
  let amount = raw + (opts && opts.noStr ? 0 : G.player.str);
  if (G.player.weak > 0 && !(opts && opts.noStr)) amount = Math.floor(amount * 0.75);
  if (e.vuln > 0) amount = Math.floor(amount * 1.5);
  amount = Math.max(0, amount);
  const blocked = Math.min(e.block, amount);
  e.block -= blocked;
  const dealt = amount - blocked;
  e.hp -= dealt;
  addScore(dealt * 2);
  const el = $('enemy');
  el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit');
  floatNum(el, dealt > 0 ? `-${dealt}` : 'Blocked', dealt > 0 ? '#ffb59a' : '#b9d4c7');
  sfx.hit(dealt >= 14);
  if (e.boss && !e.enraged && e.hp > 0 && e.hp <= e.maxHp / 2) {
    e.enraged = true; e.str += 3;
    toast('👑 The Queen enrages: +3 Strength!');
    log('<b>The Queen enrages!</b> +3 Strength.');
  }
  return dealt;
}

function hurtPlayer(raw, ignoreBlock) {
  const p = G.player;
  let amount = raw;
  if (p.vuln > 0 && !ignoreBlock) amount = Math.floor(amount * 1.5);
  if (!ignoreBlock) {
    const blocked = Math.min(p.block, amount);
    p.block -= blocked;
    amount -= blocked;
    if (blocked > 0) sfx.block();
  }
  p.hp -= amount;
  if (amount > 0) {
    floatNum($('phpFill'), `-${amount}`, '#ff8a7a');
    sfx.hurt();
  }
  return amount;
}

function playCard(handIdx, cardEl) {
  if (G.screen !== 'battle' || G.busy) return;
  const id = G.hand[handIdx];
  if (!id) return;
  const card = CARDS[id];
  if (card.cost > G.energy) { toast('Not enough Energy ⚡'); return; }
  ensureAudio();
  G.energy -= card.cost;
  G.hand.splice(handIdx, 1);
  G.discardPile.push(id);

  // combo bookkeeping: same suit in a row grows, four suits = Rainbow
  if (G.comboSuit === card.suit) G.comboCount++;
  else { G.comboSuit = card.suit; G.comboCount = 1; }
  G.suitsThisTurn.add(card.suit);
  const comboBonus = G.comboCount >= 2
    ? (G.comboCount - 1) * 3 + (hasRelic('lens') ? 2 : 0) : 0;

  flyToCenter(card, cardEl);
  sfx.play();
  const fx = card.fx;
  let dealt = 0;
  if (fx.dmg) {
    const hits = fx.hits || 1;
    for (let h = 0; h < hits; h++) dealt += damageEnemy(fx.dmg + (h === 0 ? comboBonus : 0));
    if (comboBonus > 0) { sfx.combo(G.comboCount); log(`<b>${SUITS[card.suit].glyph} Combo ×${G.comboCount}</b> — +${comboBonus} damage!`); }
  } else if (comboBonus > 0) {
    dealt += damageEnemy(comboBonus);
    sfx.combo(G.comboCount);
    log(`<b>${SUITS[card.suit].glyph} Combo ×${G.comboCount}</b> — the chain itself strikes for ${comboBonus}!`);
  }
  if (fx.block) { G.player.block += fx.block; sfx.block(); }
  if (fx.heal) {
    const healed = Math.min(fx.heal, G.player.maxHp - G.player.hp);
    G.player.hp += healed; sfx.heal();
    if (healed > 0) floatNum($('phpFill'), `+${healed}`, '#8fe08a');
  }
  if (fx.drain) G.player.hp = Math.min(G.player.maxHp, G.player.hp + fx.drain);
  if (fx.poison) { G.enemy.poison += fx.poison; sfx.poison(); }
  if (fx.poisonX2) { G.enemy.poison *= 2; sfx.poison(); toast(`☠️ Poison doubled to ${G.enemy.poison}!`); }
  if (fx.weak) G.enemy.weak += fx.weak;
  if (fx.vuln) G.enemy.vuln += fx.vuln;
  if (fx.str) G.player.str += fx.str;
  if (fx.energy) G.energy += fx.energy;
  if (fx.gold) addScore(fx.gold);
  if (fx.draw) { drawCards(fx.draw); sfx.draw(); }
  log(`You play <b>${esc(card.name)}</b>${dealt ? ` — ${dealt} damage.` : '.'}`);

  if (!G.rainbowDone && G.suitsThisTurn.size === 4) {
    G.rainbowDone = true;
    G.energy += 1;
    drawCards(1);
    addScore(30);
    toast('🌈 RAINBOW! +1 Energy, draw 1, +30 Score');
    log('<b>🌈 Rainbow!</b> All four suits in one turn.');
    sfx.draft();
  }
  addScore(5);
  render();
  if (G.enemy.hp <= 0) winDuel();
}

function flyToCenter(card, fromEl) {
  const mini = document.createElement('div');
  mini.className = 'playedMini';
  mini.innerHTML = `<span class="suit-${card.suit}">${SUITS[card.suit].glyph}</span>`;
  mini.title = card.name;
  $('playedRow').appendChild(mini);
  if (!fromEl) return;
  const r = fromEl.getBoundingClientRect();
  const ghost = fromEl.cloneNode(true);
  ghost.className = 'card flyCard';
  ghost.style.left = r.left + 'px'; ghost.style.top = r.top + 'px';
  ghost.style.margin = '0'; ghost.style.transform = 'scale(1)';
  document.body.appendChild(ghost);
  const target = $('enemy').getBoundingClientRect();
  requestAnimationFrame(() => {
    ghost.style.left = (target.left + target.width / 2 - 40) + 'px';
    ghost.style.top = (target.top + target.height / 2 - 56) + 'px';
    ghost.style.transform = 'scale(.45) rotate(9deg)';
    ghost.style.opacity = '0.25';
  });
  setTimeout(() => ghost.remove(), 460);
}

function endTurn() {
  if (G.screen !== 'battle' || G.busy) return;
  ensureAudio();
  G.busy = true;
  sfx.click();
  // statuses tick down at end of your turn
  if (G.enemy.weak > 0) G.enemy.weak--;
  if (G.enemy.vuln > 0) G.enemy.vuln--;
  G.discardPile.push(...G.hand);
  G.hand = [];
  render();
  setTimeout(enemyTurn, 520);
}

function enemyTurn() {
  const e = G.enemy;
  if (e.poison > 0) {
    const tick = e.poison + (hasRelic('vial') ? 2 : 0);
    e.hp -= tick;
    addScore(tick * 2);
    floatNum($('enemy'), `☠ -${tick}`, '#a5e08a');
    log(`Poison eats <b>${esc(e.name)}</b> for ${tick}.`);
    e.poison = Math.max(0, e.poison - 1);
    sfx.poison();
    render();
    if (e.hp <= 0) { G.busy = false; winDuel(); return; }
  }
  e.block = 0;
  const intent = e.intent;
  const p = G.player;
  if (intent.kind === 'attack' || intent.kind === 'heavy') {
    let dmg = intent.value + e.str;
    if (e.weak > 0) dmg = Math.floor(dmg * 0.75);
    const taken = hurtPlayer(dmg, false);
    log(`<b>${esc(e.name)}</b> hits you for ${taken}${taken < dmg ? ` (${dmg - taken} blocked)` : ''}.`);
    if (hasRelic('mirror') && taken > 0) { e.hp -= 3; log('🪞 Pocket Mirror reflects 3.'); }
  } else if (intent.kind === 'block') {
    e.block += intent.value; sfx.block();
    log(`<b>${esc(e.name)}</b> gains ${intent.value} Block.`);
  } else if (intent.kind === 'buff') {
    e.str += intent.value;
    log(`<b>${esc(e.name)}</b> gains ${intent.value} Strength.`);
  } else if (intent.kind === 'heal') {
    e.hp = Math.min(e.maxHp, e.hp + intent.value); sfx.heal();
    floatNum($('enemy'), `+${intent.value}`, '#8fe08a');
    log(`<b>${esc(e.name)}</b> heals ${intent.value}.`);
  } else if (intent.kind === 'weaken') {
    p.weak += intent.value;
    log(`<b>${esc(e.name)}</b> weakens you.`);
  } else if (intent.kind === 'poison') {
    p.poison += intent.value; sfx.poison();
    log(`<b>${esc(e.name)}</b> poisons you (${intent.value}).`);
  }
  e.handSize = randInt(4, 6);
  if (p.weak > 0) p.weak--;
  if (p.vuln > 0) p.vuln--;
  G.turn++;
  G.busy = false;
  if (e.hp <= 0) { winDuel(); return; }
  if (checkDefeat()) { render(); return; }
  beginPlayerTurn(false);
}

function checkDefeat() {
  if (G.player.hp > 0) return false;
  G.player.hp = 0;
  G.screen = 'defeat';
  sfx.lose();
  saveBest(false);
  showDefeat();
  return true;
}

function winDuel() {
  const e = G.enemy;
  e.hp = 0;
  G.screen = 'draft';
  addScore(120 + G.table * 80 + Math.max(0, 14 - G.turn) * 10);
  log(`<b>${esc(e.name)}</b> folds. The table is yours!`);
  sfx.win();
  render();
  saveBest(G.table === OPPONENTS.length - 1);
  setTimeout(() => {
    if (G.table === OPPONENTS.length - 1) showVictory();
    else showDraft();
  }, 850);
}

function saveBest(wonRun) {
  G.best.table = Math.max(G.best.table, G.table + (G.screen === 'draft' ? 1 : 0));
  G.best.score = Math.max(G.best.score, G.score);
  if (wonRun) G.best.wins++;
  localStorage.setItem('gilded-best', JSON.stringify(G.best));
  localStorage.setItem('gilded-progress', JSON.stringify({
    table: G.table, score: G.score, deck: G.deck.length, relics: G.relics.map((r) => r.name),
  }));
}

// ---------------------------------------------------------------- rendering
function statusChips(who) {
  const chips = [];
  if (who.block > 0) chips.push(`<span class="chip">🛡 ${who.block} Block</span>`);
  if (who.poison > 0) chips.push(`<span class="chip poison">☠ ${who.poison} Poison</span>`);
  if (who.weak > 0) chips.push(`<span class="chip weak">🌀 ${who.weak} Weak</span>`);
  if (who.vuln > 0) chips.push(`<span class="chip vuln">◎ ${who.vuln} Vulnerable</span>`);
  if (who.str > 0) chips.push(`<span class="chip str">⚔ +${who.str} Strength</span>`);
  return chips.join('');
}

function cardHtml(id, idx, playable) {
  const c = CARDS[id];
  const suit = SUITS[c.suit];
  const rot = G.hand.length > 1 ? (idx - (G.hand.length - 1) / 2) * 3.2 : 0;
  const lift = Math.abs(idx - (G.hand.length - 1) / 2) * 5;
  return `<div class="card ${c.rarity}${playable ? '' : ' unplayable'}" data-idx="${idx}"
      style="transform:rotate(${rot}deg) translateY(${lift}px);animation-delay:${idx * 55}ms"
      title="${esc(c.name)} — ${suit.name}">
    <div class="cost">${c.cost}</div>
    <div class="cname">${esc(c.name)}</div>
    <div class="art art-${c.suit}"><div class="ring"></div><div class="big">${suit.glyph}</div></div>
    <div class="type">${suit.glyph} ${suit.school} · ${c.rarity}</div>
    <div class="text">${c.text}</div>
    <div class="key">${idx + 1}</div>
    <div class="corner suit-${c.suit}">${suit.glyph}</div>
  </div>`;
}

function render() {
  const p = G.player, e = G.enemy;
  if (!p || !e) return;
  $('tablePill').innerHTML = `Table <b>${G.table + 1} / 5</b>`;
  $('turnPill').innerHTML = `Turn <b>${G.turn}</b>`;
  $('scorePill').innerHTML = `Score <b>${G.score}</b>`;
  $('seedPill').innerHTML = `Seed <b>${esc(G.seed)}</b>`;
  $('ladder').innerHTML = OPPONENTS.map((o, i) => {
    const cls = i < G.table || (G.screen === 'draft' && i === G.table) ? 'done'
      : i === G.table ? 'now' : '';
    return `<div class="rung ${cls}${o.boss ? ' boss' : ''}" title="${esc(o.name)}">${i < G.table ? '✓' : SUITS[o.suit].glyph}</div>`;
  }).join('');
  $('phpFill').style.width = clamp(p.hp / p.maxHp * 100, 0, 100) + '%';
  $('phpText').textContent = `❤ ${p.hp} / ${p.maxHp}`;
  $('pBlock').textContent = p.block;
  $('pStr').textContent = p.str;
  $('pStatus').innerHTML = statusChips({ ...p, block: 0, str: 0 });
  $('relics').innerHTML = G.relics.length
    ? G.relics.map((r) => `<div class="relic" title="${esc(r.name)} — ${esc(r.text)}">${r.icon}</div>`).join('')
    : '<span style="color:#8fb3a4;font-size:13.5px">Win tables to earn relics.</span>';
  $('drawCount').textContent = G.drawPile.length;
  $('discardCount').textContent = G.discardPile.length;
  $('deckCount').textContent = G.deck.length;

  $('oppHand').innerHTML = Array.from({ length: e.handSize }, (_, i) => {
    const rot = (i - (e.handSize - 1) / 2) * 7;
    return `<div class="back" style="transform:rotate(${rot}deg) translateY(${Math.abs(i - (e.handSize - 1) / 2) * 3}px)">${SUITS[e.suit].glyph}</div>`;
  }).join('');
  const enemyEl = $('enemy');
  enemyEl.classList.toggle('dead', e.hp <= 0);
  $('enemyFace').textContent = e.face;
  $('enemySuit').textContent = SUITS[e.suit].glyph;
  $('enemyName').textContent = e.name;
  $('enemyTitle').textContent = e.title;
  $('ehpFill').style.width = clamp(e.hp / e.maxHp * 100, 0, 100) + '%';
  $('ehpText').textContent = `❤ ${Math.max(0, e.hp)} / ${e.maxHp}`;
  $('eStatus').innerHTML = statusChips(e);
  if (e.intent) {
    $('intentIcon').textContent = e.intent.icon;
    $('intentText').textContent = `Intends: ${e.intent.label}`;
    $('intentSub').textContent = e.intent.sub;
  }

  // combo meter
  const pips = SUIT_KEYS.map((k) =>
    `<span class="suit-${k}${G.suitsThisTurn.has(k) ? ' on' : ''}" style="color:${{ spades: '#8fa8e8', hearts: '#ff8a7a', diamonds: '#f2cd72', clubs: '#7ad99a' }[k]}">${SUITS[k].glyph}</span>`).join('');
  $('comboPips').innerHTML = pips;
  $('combo').innerHTML = G.comboCount >= 2
    ? `<span class="suit-${G.comboSuit}">${SUITS[G.comboSuit].glyph}</span> <b>Combo ×${G.comboCount}</b> — next ${SUITS[G.comboSuit].name} card strikes +${G.comboCount * 3 + (hasRelic('lens') ? 2 : 0)}`
    : G.suitsThisTurn.size === 3
      ? 'One more suit makes a <b>🌈 Rainbow</b> (+1 Energy, draw 1)'
      : 'Chain one suit for combo damage — or play all four suits for a <b>Rainbow</b>';

  $('energy').innerHTML = Array.from({ length: Math.max(G.maxEnergy, G.energy) }, (_, i) =>
    `<div class="orb${i < G.energy ? '' : ' off'}">⚡</div>`).join('')
    + `<span>Energy <b style="color:var(--gold)">${G.energy}</b></span>`;
  $('endTurn').disabled = G.screen !== 'battle' || G.busy;
  $('hand').innerHTML = G.hand.map((id, i) => cardHtml(id, i, CARDS[id].cost <= G.energy)).join('');
  document.querySelectorAll('#hand .card').forEach((el) => {
    el.addEventListener('click', () => playCard(Number(el.dataset.idx), el));
  });
  // machine-readable state for smoke tests and accessibility tooling
  document.body.dataset.state = JSON.stringify({
    screen: G.screen, table: G.table, turn: G.turn, score: G.score,
    playerHp: p.hp, enemyHp: Math.max(0, e.hp), hand: G.hand.length, energy: G.energy,
  });
}

// ---------------------------------------------------------------- overlays
function showOverlay(html) {
  const o = $('overlay');
  o.innerHTML = html;
  o.hidden = false;
}
function hideOverlay() { $('overlay').hidden = true; $('overlay').innerHTML = ''; }

let titleDifficulty = 'standard';
function showTitle() {
  G.screen = 'title';
  const best = G.best;
  showOverlay(`<div class="sheet">
    <div class="bigSuits"><span style="color:#8fa8e8">♠</span><span style="color:#ff8a7a">♥</span><span style="color:#f2cd72">♦</span><span style="color:#7ad99a">♣</span></div>
    <h1>Gilded Suits</h1>
    <p class="sub">Five tables. Five card sharks. One deck you build as you climb.<br>
    Chain suits for combo damage, read every intent, and dethrone the Queen of the Fifth Table.</p>
    <div class="ladderList">${OPPONENTS.map((o) => `<div class="ladderCard">
      <div class="lf">${o.face}</div><h5>${esc(o.name)}</h5>
      <p>${SUITS[o.suit].glyph} ${o.hp} HP${o.boss ? ' · BOSS' : ''}</p></div>`).join('')}</div>
    <div class="diffRow">${Object.entries(DIFFICULTIES).map(([k, d]) =>
      `<button class="diff${k === titleDifficulty ? ' sel' : ''}" data-diff="${k}">${d.label}<small>${d.note}</small></button>`).join('')}</div>
    <div class="seedRow">Seed <input id="seedInput" value="${esc(params.get('seed') || 'gilded-1')}" maxlength="24">
      <span style="color:#8fb3a4">— same seed, same shuffles &amp; drafts</span></div>
    <div class="btnRow">
      <button class="bigbtn" id="startBtn">▶ Take Your Seat</button>
      <button class="ghostbtn" id="howBtn">How to Play</button>
    </div>
    <p class="sub" style="margin-top:14px;font-size:14.5px">${best.table > 0
      ? `Best run: reached Table ${best.table} · ${best.wins} crown${best.wins === 1 ? '' : 's'} won · best score ${best.score}`
      : 'Mouse or keys 1–9 to play cards · E ends turn · H for help'}</p>
  </div>`);
  document.querySelectorAll('[data-diff]').forEach((b) => b.addEventListener('click', () => {
    titleDifficulty = b.dataset.diff; ensureAudio(); sfx.click(); showTitle();
  }));
  $('startBtn').addEventListener('click', () => {
    ensureAudio(); sfx.draft();
    newRun(titleDifficulty, $('seedInput').value.trim() || 'gilded-1');
  });
  $('howBtn').addEventListener('click', () => { ensureAudio(); showHelp(true); });
}

function showHelp(fromTitle) {
  const prev = G.screen;
  showOverlay(`<div class="sheet">
    <h2>How to Play</h2>
    <div class="howGrid">
      <div><b>⚡ Energy.</b> You get 3 each turn. Cards cost 0–3 (gold gem, top-left). Unplayed cards are discarded.</div>
      <div><b>👁 Intent.</b> The banner under your opponent shows exactly what they will do next. Block the big hits.</div>
      <div><b>♠♥♦♣ Suits.</b> Spades strike, Hearts mend, Diamonds guard, Clubs poison &amp; draw.</div>
      <div><b>🔗 Combo.</b> Play the same suit back-to-back: the 2nd card strikes +3 extra, the 3rd +6, and so on.</div>
      <div><b>🌈 Rainbow.</b> Play all four suits in one turn for +1 Energy, a free draw and bonus score.</div>
      <div><b>☠ Poison</b> ticks at the start of the victim's turn, then fades by 1. <b>🌀 Weak</b> cuts attacks by 25%. <b>◎ Vulnerable</b> makes hits land 50% harder.</div>
      <div><b>🂠 Draft.</b> Win a table, add 1 of 3 new cards to your deck. Every second table also grants a relic.</div>
      <div><b>⌨ Keys.</b> 1–9 play cards, E / Space ends turn, H help, M mute. Your best run is saved on this device.</div>
    </div>
    <div class="btnRow"><button class="bigbtn" id="helpBack">${fromTitle ? 'Back' : 'Back to the Duel'}</button></div>
  </div>`);
  $('helpBack').addEventListener('click', () => {
    ensureAudio(); sfx.click();
    if (fromTitle || prev === 'title') showTitle();
    else { G.screen = prev; hideOverlay(); render(); }
  });
}

function draftChoices() {
  const pool = shuffle(DRAFT_POOL.slice());
  const byRarity = { common: 55, rare: 32, epic: 10, legendary: 3 };
  const chosen = [];
  while (chosen.length < 3 && pool.length) {
    const roll = rng() * 100;
    let want = 'common', acc = 0;
    for (const [r, w] of Object.entries(byRarity)) { acc += w; if (roll <= acc) { want = r; break; } }
    let idx = pool.findIndex((id) => CARDS[id].rarity === want);
    if (idx < 0) idx = 0;
    chosen.push(pool.splice(idx, 1)[0]);
  }
  return chosen;
}

function showDraft() {
  G.screen = 'draft';
  const choices = draftChoices();
  const next = OPPONENTS[G.table + 1];
  showOverlay(`<div class="sheet">
    <h2>🏆 ${esc(G.enemy.name)} Folds!</h2>
    <p class="sub">Table ${G.table + 1} is yours · ❤ ${G.player.hp}/${G.player.maxHp} · Score ${G.score}<br>
    Draft one card into your deck before facing <b style="color:var(--gold)">${esc(next.name)}</b> (${next.hp} HP).</p>
    <div class="draftRow">${choices.map((id, i) => cardHtml(id, i, true)).join('')}</div>
    <div class="btnRow"><button class="ghostbtn" id="skipDraft">Skip — heal 8 instead</button></div>
  </div>`);
  document.querySelectorAll('.draftRow .card').forEach((el, i) => {
    el.style.transform = '';
    el.addEventListener('click', () => {
      ensureAudio(); sfx.draft();
      G.deck.push(choices[i]);
      toast(`🂠 ${CARDS[choices[i]].name} added to your deck (${G.deck.length} cards)`);
      afterDraft();
    });
  });
  $('skipDraft').addEventListener('click', () => {
    ensureAudio(); sfx.heal();
    G.player.hp = Math.min(G.player.maxHp, G.player.hp + 8);
    afterDraft();
  });
}

function afterDraft() {
  if (hasRelic('heart')) G.player.hp = Math.min(G.player.maxHp, G.player.hp + 10);
  // a relic after tables 2 and 4
  if (G.table === 1 || G.table === 3) showRelicPick();
  else startDuel(G.table + 1);
}

function showRelicPick() {
  G.screen = 'relic';
  const pool = shuffle(RELICS.filter((r) => !hasRelic(r.id)).slice());
  const choices = pool.slice(0, 3);
  showOverlay(`<div class="sheet">
    <h2>✦ Choose a Relic ✦</h2>
    <p class="sub">The house pays its respects. Pick one — it serves you for the rest of the climb.</p>
    <div class="relicPick">${choices.map((r, i) => `<button class="relicCard" data-i="${i}">
      <div class="ric">${r.icon}</div><h4>${esc(r.name)}</h4><p>${esc(r.text)}</p></button>`).join('')}</div>
  </div>`);
  document.querySelectorAll('.relicCard').forEach((el) => el.addEventListener('click', () => {
    ensureAudio(); sfx.draft();
    const relic = choices[Number(el.dataset.i)];
    G.relics.push(relic);
    toast(`${relic.icon} ${relic.name} claimed!`);
    startDuel(G.table + 1);
  }));
}

function showVictory() {
  G.screen = 'victory';
  showOverlay(`<div class="sheet">
    <div class="bigSuits">👑</div>
    <h1 style="font-size:46px">Champion of the Fifth Table!</h1>
    <p class="sub">The Queen lays down her hand. Five tables, five sharks, one gilded deck — yours.<br>
    Final score <b style="color:var(--gold)">${G.score}</b> · ❤ ${G.player.hp}/${G.player.maxHp} ·
    ${G.deck.length}-card deck · ${G.relics.length} relics · ${DIFFICULTIES[G.difficulty].label} · seed ${esc(G.seed)}</p>
    <div class="ladderList">${OPPONENTS.map((o) => `<div class="ladderCard beaten">
      <div class="lf">${o.face}</div><h5>${esc(o.name)}</h5><p>✓ Defeated</p></div>`).join('')}</div>
    <div class="btnRow">
      <button class="bigbtn" id="againBtn">▶ Climb Again</button>
      <button class="ghostbtn" id="titleBtn">Title Screen</button>
    </div>
  </div>`);
  $('againBtn').addEventListener('click', () => { ensureAudio(); newRun(G.difficulty, G.seed + '-2'); });
  $('titleBtn').addEventListener('click', () => { ensureAudio(); showTitle(); });
}

function showDefeat() {
  showOverlay(`<div class="sheet">
    <div class="bigSuits">🂡</div>
    <h2>The House Wins This Time</h2>
    <p class="sub"><b style="color:var(--gold)">${esc(G.enemy.name)}</b> takes Table ${G.table + 1}.<br>
    You reached Table ${G.table + 1} of 5 · Score ${G.score} · ${G.deck.length}-card deck · seed ${esc(G.seed)}<br>
    Tip: chain one suit for combo damage, and always read the intent banner before spending Energy.</p>
    <div class="ladderList">${OPPONENTS.map((o, i) => `<div class="ladderCard${i < G.table ? ' beaten' : ''}">
      <div class="lf">${o.face}</div><h5>${esc(o.name)}</h5>
      <p>${i < G.table ? '✓ Defeated' : i === G.table ? '✗ Fell here' : '—'}</p></div>`).join('')}</div>
    <div class="btnRow">
      <button class="bigbtn" id="retryBtn">▶ Shuffle Up &amp; Retry</button>
      <button class="ghostbtn" id="titleBtn2">Title Screen</button>
    </div>
  </div>`);
  $('retryBtn').addEventListener('click', () => { ensureAudio(); newRun(G.difficulty, G.seed); });
  $('titleBtn2').addEventListener('click', () => { ensureAudio(); showTitle(); });
}

// ---------------------------------------------------------------- input
$('endTurn').addEventListener('click', endTurn);
$('helpBtn').addEventListener('click', () => { ensureAudio(); showHelp(G.screen === 'title'); });
function refreshMute() { $('muteBtn').textContent = muted ? '♪ Off' : '♪ On'; }
$('muteBtn').addEventListener('click', () => {
  muted = !muted;
  localStorage.setItem('gilded-muted', muted ? '1' : '0');
  refreshMute();
  if (!muted) { ensureAudio(); sfx.click(); }
});
document.addEventListener('keydown', (ev) => {
  const k = ev.key.toLowerCase();
  if (k >= '1' && k <= '9' && G.screen === 'battle') {
    const idx = Number(k) - 1;
    playCard(idx, document.querySelectorAll('#hand .card')[idx]);
  } else if ((k === 'e' || k === ' ') && G.screen === 'battle') {
    ev.preventDefault(); endTurn();
  } else if (k === 'h') { ensureAudio(); showHelp(G.screen === 'title'); }
  else if (k === 'm') $('muteBtn').click();
  else if (k === 'enter' && G.screen === 'title') {
    const b = $('startBtn'); if (b) b.click();
  }
});

// ---------------------------------------------------------------- shot staging
// ?shot=play|title|draft|victory|defeat stages a real, playable state for screenshots.
function stageShot(kind) {
  if (kind === 'title') { showTitle(); return; }
  newRun('standard', params.get('seed') || 'gilded-1');
  if (kind === 'play') {
    // jump to a rich mid-duel at Table Three with a combo already cooking
    G.deck.push('lunge', 'venom', 'aegis', 'drain');
    G.relics.push(RELICS[0], RELICS[4]);
    G.score = 640;
    G.player.hp = 52;
    startDuel(2);
    G.turn = 4;
    G.enemy.hp = 47; G.enemy.poison = 5; G.enemy.vuln = 1;
    G.player.block = 8; G.player.str = 2;
    G.hand = ['lunge', 'cut', 'aegis', 'drain', 'venom'];
    G.energy = 3;
    G.comboSuit = 'spades'; G.comboCount = 2;
    G.suitsThisTurn = new Set(['spades', 'hearts']);
    $('playedRow').innerHTML =
      '<div class="playedMini"><span class="suit-hearts">♥</span></div>' +
      '<div class="playedMini"><span class="suit-spades">♠</span></div>' +
      '<div class="playedMini"><span class="suit-spades">♠</span></div>';
    log('You play <b>Keen Cut</b> — 12 damage.');
    log('<b>♠ Combo ×2</b> — +3 damage!');
    log('<b>Madame Vesper</b> intends a heavy blow. Guard up!');
    render();
  } else if (kind === 'draft') {
    G.score = 480; G.player.hp = 58;
    startDuel(1);
    G.enemy.hp = 0;
    showDraft();
    render();
  } else if (kind === 'victory') {
    G.deck.push('lunge', 'execution', 'aegis', 'allin', 'catalyst');
    G.relics.push(RELICS[0], RELICS[4], RELICS[6]);
    G.score = 2380; G.player.hp = 34; G.table = 4;
    startDuel(4);
    G.enemy.hp = 0; G.player.hp = 34; G.score = 2380;
    render();
    showVictory();
  } else if (kind === 'defeat') {
    G.score = 910;
    startDuel(3);
    G.player.hp = 0;
    render();
    showDefeat();
  }
}

// ---------------------------------------------------------------- boot
refreshMute();
// a quiet backdrop duel behind the title so the table is never blank
newRun('standard', params.get('seed') || 'gilded-1');
const shot = params.get('shot');
if (shot) stageShot(shot);
else showTitle();

// exposed for smoke tests / logic self-checks
window.__gilded = { G, CARDS, OPPONENTS, newRun, playCard, endTurn, startDuel, showDraft };
