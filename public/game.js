// Needledrop game logic: pure functions, no DOM, no network. Shared by the browser and the tests.

export const DECADES = [1960, 1970, 1980, 1990, 2000, 2010, 2020];

export const GENRES = [
  { id: 'all', label: 'Everything' },
  { id: 'rock', label: 'Rock' },
  { id: 'hardrock', label: 'Hard rock' },
  { id: 'metal', label: 'Metal' },
  { id: 'punk', label: 'Punk' },
  { id: 'alt', label: 'Alternative' },
  { id: 'indie', label: 'Indie' },
  { id: 'pop', label: 'Pop' },
  { id: 'dance', label: 'Dance & disco' },
  { id: 'soul', label: 'Soul, funk & R&B' },
  { id: 'hiphop', label: 'Hip-hop' },
  { id: 'country', label: 'Country' },
  { id: 'reggae', label: 'Reggae' },
  { id: 'swedish', label: 'Swedish' },
];

export const DEFAULT_SETTINGS = {
  target: 10, // cards on your timeline to win
  startTokens: 2,
  maxTokens: 5,
  challenges: true,
  nameBonus: true,
  equalTurns: true, // when someone reaches the target, the rest of the round still plays so everyone gets as many turns
  ownTaste: false, // each player's songs come from their own packs (plus "everyone" packs)
  exclude: ['extreme'], // library tags never dealt
  startAt: 'start', // start | 30 | random
  mode: 'classic', // classic | auction (everyone guesses a year) | sprint (buzz in on growing clips)
  war: false, // generation war: two teams split by birth year, each gets songs from the other team's youth
  pushLuck: false, // classic: after a right card, stop (bank this turn's cards) or keep drawing and risk them all
};

export const MODES = ['classic', 'auction', 'sprint'];

// Year auction and Intro sprint: every player plays every song (no turns of their own).
export const allPlay = (g) => g.settings.mode === 'auction' || g.settings.mode === 'sprint';

// Intro sprint: clip lengths in seconds (after the last one the song keeps playing) and the token bonus per clip.
export const SPRINT_CLIPS = [2, 4, 7, 12, 20];
export function sprintBonus(level) {
  return level <= 1 ? 2 : level <= 3 ? 1 : 0;
}

export const TEAM_COLORS = ['#f5c044', '#58a6ff'];

export const COLORS = ['#ff6b4a', '#4ad6c2', '#f5c044', '#8f7bff', '#ff5fa2', '#7fd46a', '#58a6ff', '#ff9f43'];

// ---------- text helpers ----------

export function norm(s) {
  return String(s || '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\s+-\s+.*$/, '') // "Song - Remastered 2011"
    .replace(/\((feat|with|ft)\.?[^)]*\)/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Title without bracketed extras, for comparing a library title with a Spotify track name.
export function coreTitle(s) {
  return norm(String(s || '').replace(/\s*[[(][^\])]*[\])]/g, ' ')) || norm(s);
}

export function songKey(artist, title) {
  return norm(artist).split(' feat ')[0] + '|' + coreTitle(title);
}

const VERSION_RE = /\b(live|remix|re-?mix|mix|edit|version|demo|acoustic|karaoke|instrumental|remaster(ed)?|mono|stereo|re-?recorded|cover|tribute|sped up|slowed|nightcore)\b/i;

// True when a Spotify track name looks like a live take, remix, remaster or similar.
export function isAltVersion(name) {
  const extras = [];
  String(name).replace(/[[(]([^\])]*)[\])]/g, (_, x) => extras.push(x));
  const dash = String(name).split(/\s+-\s+/).slice(1).join(' ');
  return [...extras, dash].some((x) => VERSION_RE.test(x));
}

// ---------- library ----------

// songs.txt: "year | artist | title | tags", # comments.
export function parseLibrary(text) {
  const out = [];
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split('|').map((p) => p.trim());
    if (parts.length < 3) continue;
    const y = parseInt(parts[0], 10);
    if (!(y > 1900 && y < 2100)) continue;
    const tags = (parts[3] || '').split(/\s+/).filter(Boolean);
    out.push({ k: songKey(parts[1], parts[2]), y, a: parts[1], t: parts[2], tags, src: 'lib' });
  }
  return out;
}

export function decadeLabel(d) {
  return d >= 2000 ? `${d}s` : `'${String(d).slice(2)}s`;
}

// Library packs can hold several genres (pack.genres); older packs have a single pack.genre.
export function packGenreIds(pack) {
  const ids = (pack.genres && pack.genres.length ? pack.genres : [pack.genre]).filter(Boolean);
  return !ids.length || ids.includes('all') ? ['all'] : ids;
}

// tr/dec translate the words and decade names (the UI passes its language; default English).
export function packLabel(pack, tr = (s, v) => (v ? s.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m) : s), dec = decadeLabel) {
  const g = pack.src === 'lib'
    ? packGenreIds(pack).map((id) => { const g = GENRES.find((x) => x.id === id); return g ? tr(g.label) : id; }).join(' + ')
    : pack.genre;
  if (pack.src === 'playlist') return tr('Playlist: {name}', { name: pack.name || pack.genre });
  const decs = [...(pack.decades || [])].sort((a, b) => a - b);
  let range = tr('all years');
  if (decs.length === DECADES.length) range = tr('all years');
  else if (decs.length && decs.every((d, i) => i === 0 || d - decs[i - 1] === 10)) {
    range = decs.length === 1 ? dec(decs[0]) : `${dec(decs[0])}–${dec(decs[decs.length - 1])}`;
  } else if (decs.length) range = decs.map(dec).join(', ');
  return `${g} · ${range}`;
}

function inDecades(y, decades) {
  if (!decades || !decades.length) return true;
  return decades.some((d) => y >= d && y <= d + 9);
}

// Songs a pack contributes. Library packs filter the curated list; search/playlist packs carry their own songs.
export function packSongs(pack, library, settings = DEFAULT_SETTINGS) {
  const exclude = settings.exclude || [];
  if (pack.src === 'lib') {
    const ids = packGenreIds(pack);
    return library.filter((s) =>
      (ids[0] === 'all' || s.tags.some((t) => ids.includes(t))) &&
      inDecades(s.y, pack.decades) &&
      !s.tags.some((t) => exclude.includes(t)));
  }
  return (pack.songs || []).filter((s) => inDecades(s.y, pack.decades));
}

// The deck for one draw: every song from the packs that apply, minus used ones, deduplicated.
export function buildPool(packs, library, settings, { owner = null, used = [] } = {}) {
  const usedSet = new Set(used);
  const seen = new Set();
  const pool = [];
  for (const pack of packs) {
    if (pack.off) continue;
    if (owner && settings.ownTaste && pack.owner && pack.owner !== 'all' && pack.owner !== owner) continue;
    for (const s of packSongs(pack, library, settings)) {
      if (usedSet.has(s.k) || seen.has(s.k)) continue;
      seen.add(s.k);
      pool.push(s);
    }
  }
  return pool;
}

export function pick(pool, rng = Math.random) {
  if (!pool.length) return null;
  return pool[Math.floor(rng() * pool.length)];
}

// ---------- timeline ----------

// slot i = before timeline[i]; slot timeline.length = after the last card. Equal years fit either side.
export function slotFits(timeline, slot, year) {
  const prev = timeline[slot - 1];
  const next = timeline[slot];
  return (!prev || prev.y <= year) && (!next || year <= next.y);
}

export function insertSorted(timeline, card) {
  const out = timeline.slice();
  let i = 0;
  while (i < out.length && out[i].y <= card.y) i++;
  out.splice(i, 0, card);
  return out;
}

// ---------- game state ----------

export function newGame(setup) {
  const settings = { ...DEFAULT_SETTINGS, ...(setup.settings || {}) };
  if (!MODES.includes(settings.mode)) settings.mode = 'classic';
  const teams = settings.war ? generationTeams(setup.players) : null;
  if (!teams) settings.war = false;
  const teamOf = (id) => teams?.find((tm) => tm.members.includes(id))?.id;
  return {
    v: 1,
    teams,
    songNo: 0,
    phase: 'deal',
    settings,
    players: setup.players.map((p, i) => ({
      id: p.id, name: p.name, color: p.color || COLORS[i % COLORS.length],
      tokens: settings.startTokens, timeline: [],
      ...(teams ? { team: teamOf(p.id) } : {}),
      ...(p.remote ? { remote: p.remote } : {}), // seat of a player on their own phone (room games)
    })),
    current: 0,
    round: 1,
    used: [],
    turn: null,
    log: [],
    winner: null,
  };
}

export function activePlayer(g) {
  return g.players[g.current];
}

// ---------- push your luck ----------
// g.run = { player, cards: [keys] }: the cards the active player won this turn and hasn't banked yet. They sit on the
// timeline but don't count until the player stops; a wrong card throws them all out again.

const pushOn = (g) => !!g.settings.pushLuck && !allPlay(g);

export function atRisk(g, p) {
  return pushOn(g) && g.run && p && g.run.player === p.id ? g.run.cards.length : 0;
}

// Cards that count (the ones at risk this turn don't).
export const banked = (g, p) => p.timeline.length - atRisk(g, p);

function runWon(g, p, card) {
  if (!pushOn(g)) return;
  if (!g.run || g.run.player !== p.id) g.run = { player: p.id, cards: [] };
  g.run.cards.push(card.k);
}

// A wrong card while pushing: every unbanked card of this turn goes off the timeline. Returns the lost cards.
function runLost(g, p) {
  if (!pushOn(g) || !g.run || g.run.player !== p.id || !g.run.cards.length) { g.run = null; return []; }
  // `at` = where it sat, so the reveal can still show it in place until the year is out
  const lost = p.timeline.map((c, at) => ({ ...c, at })).filter((c) => g.run.cards.includes(c.k));
  p.timeline = p.timeline.filter((c) => !g.run.cards.includes(c.k));
  g.run = null;
  return lost;
}

// This turn's cards (banked + at risk) already reach the target: nothing left to push for, the player just stops.
export function atTarget(g) {
  const p = activePlayer(g);
  const side = p && sideOf(g, p);
  return !!side && side.cards + atRisk(g, p) >= side.target;
}

// Right card (not stolen): the player may keep going on the same turn, unless they already have enough to win.
export function canPush(g) {
  const r = g.turn?.result;
  return pushOn(g) && g.phase === 'reveal' && !!r && r.correct && r.winner === activePlayer(g).id && !atTarget(g);
}

// Keep going: draw another card on the same turn, everything won so far stays at risk.
export function pushLuck(g) {
  if (!canPush(g)) return false;
  g.recap = recapOf(g);
  g.log.push({ type: 'push', player: activePlayer(g).id, risk: g.run?.cards.length || 0 });
  g.songNo = (g.songNo || 0) + 1;
  g.turn = null;
  g.phase = 'draw';
  g.pushing = true; // the next card is part of the same turn (no "up next" screen)
  return true;
}

// Stop: this turn's cards are safe for good.
function bank(g) {
  if (g.run) { g.run = null; checkWinner(g, true); }
}

export function dealStarter(g, playerIndex, card) {
  const p = g.players[playerIndex];
  p.timeline = insertSorted(p.timeline, { ...card, starter: true });
  g.used.push(card.k);
}

function newTurn(card) {
  return {
    card, slot: null, challengers: [], passed: [], named: false, result: null, bought: false,
    guesses: {}, // auction: player id -> year
    level: 0, out: [], buzz: null, // sprint: clip index, players locked out, who buzzed
  };
}

const START_PHASE = { classic: 'listen', auction: 'guess', sprint: 'sprint' };

export function startTurn(g, card) {
  g.phase = START_PHASE[g.settings.mode] || 'listen';
  g.used.push(card.k);
  g.turn = newTurn(card);
}

export function chooseSlot(g, slot) {
  if (g.phase !== 'listen' && g.phase !== 'challenge' && g.phase !== 'buzzed') return;
  g.turn.slot = slot;
}

// Classic: spend a token to throw the current song away and draw another. Auction/sprint: free (it's everyone's song).
export function canSkip(g) {
  if (allPlay(g)) return g.phase === 'guess' || g.phase === 'sprint';
  return g.phase === 'listen' && activePlayer(g).tokens >= 1;
}

export function skip(g, card) {
  const p = activePlayer(g);
  if (!canSkip(g)) return false;
  if (!allPlay(g)) p.tokens -= 1;
  g.used.push(card.k);
  g.turn = newTurn(card);
  g.log.push({ type: 'skip', player: p.id });
  return true;
}

export function canBuy(g) {
  return g.phase === 'listen' && activePlayer(g).tokens >= 3;
}

// Trade three tokens: the current song goes straight onto the timeline in the right place.
export function buy(g) {
  const p = activePlayer(g);
  if (p.tokens < 3) return false;
  p.tokens -= 3;
  g.turn.bought = true;
  p.timeline = insertSorted(p.timeline, g.turn.card);
  runWon(g, p, g.turn.card);
  g.turn.result = { correct: true, winner: p.id, bought: true };
  g.phase = 'reveal';
  checkWinner(g);
  return true;
}

export function lockIn(g) {
  if (g.phase !== 'listen' || g.turn.slot == null) return false;
  const others = g.players.filter((p, i) => i !== g.current && p.tokens >= 1);
  g.phase = g.settings.challenges && others.length ? 'challenge' : 'reveal';
  if (g.phase === 'reveal') resolve(g);
  return true;
}

// A challenger spends a token and claims a different slot on the active player's timeline.
export function addChallenge(g, playerId, slot) {
  if (g.phase !== 'challenge') return false;
  const p = g.players.find((x) => x.id === playerId);
  if (!p || p === activePlayer(g) || p.tokens < 1) return false;
  if (slot === g.turn.slot || g.turn.challengers.some((c) => c.slot === slot || c.player === playerId)) return false;
  p.tokens -= 1;
  g.turn.challengers.push({ player: playerId, slot });
  return true;
}

// A player who could challenge said no for this turn.
export function passChallenge(g, playerId) {
  if (g.phase !== 'challenge') return false;
  const t = g.turn;
  if (!t.passed) t.passed = [];
  if (playerId === activePlayer(g).id || t.passed.includes(playerId) || t.challengers.some((c) => c.player === playerId)) return false;
  t.passed.push(playerId);
  return true;
}

// Players who can still challenge this turn and haven't said yes or no yet (room games wait for all of them).
export function pendingChallengers(g) {
  if (g.phase !== 'challenge' || !g.turn) return [];
  const t = g.turn;
  const free = activePlayer(g).timeline.length + 1 - 1 - t.challengers.length; // gaps nobody has claimed
  if (free < 1) return [];
  return g.players.filter((p) => p !== activePlayer(g) && p.tokens >= 1
    && !(t.passed || []).includes(p.id) && !t.challengers.some((c) => c.player === p.id));
}

// Room games put a clock on the challenge question so nobody stalls the game by walking off. Times are server ms.
export const DECIDE_MS = 10000;

export function startDecide(g, now) {
  if (g.phase !== 'challenge' || !g.turn || g.turn.decideBy) return false;
  g.turn.decideBy = now + DECIDE_MS;
  return true;
}

// Pressing Challenge gives that player a fresh 10 s to pick their gap (once per player per turn).
export function extendDecide(g, playerId, now) {
  const t = g.turn;
  if (g.phase !== 'challenge' || !t?.decideBy || (t.picking || []).includes(playerId)) return false;
  if (!pendingChallengers(g).some((p) => p.id === playerId)) return false;
  t.picking = [...(t.picking || []), playerId];
  t.decideBy = Math.max(t.decideBy, now + DECIDE_MS);
  return true;
}

// Time's up: everyone who hasn't answered lets it ride.
export function timeoutChallenges(g, now) {
  if (g.phase !== 'challenge' || !g.turn?.decideBy || now < g.turn.decideBy) return false;
  const late = pendingChallengers(g);
  for (const p of late) passChallenge(g, p.id);
  return late.length > 0;
}

export function removeChallenge(g, playerId) {
  if (g.phase !== 'challenge') return;
  const i = g.turn.challengers.findIndex((c) => c.player === playerId);
  if (i < 0) return;
  g.turn.challengers.splice(i, 1);
  g.players.find((x) => x.id === playerId).tokens += 1;
}

export function reveal(g) {
  if (g.phase !== 'challenge') return;
  g.phase = 'reveal';
  resolve(g);
}

function resolve(g) {
  const p = activePlayer(g);
  const { card, slot, challengers } = g.turn;
  const correct = slotFits(p.timeline, slot, card.y);
  let winner = null;
  let lost = [];
  if (correct) {
    p.timeline = insertSorted(p.timeline, card);
    runWon(g, p, card);
    winner = p.id;
  } else {
    // challengers picked their gap on the timeline as it was, at-risk cards included: judge them on that one
    const c = challengers.find((x) => slotFits(p.timeline, x.slot, card.y));
    lost = runLost(g, p);
    if (c) {
      const cp = g.players.find((x) => x.id === c.player);
      cp.timeline = insertSorted(cp.timeline, card);
      winner = cp.id;
    }
  }
  g.turn.result = { correct, winner, stolen: !correct && !!winner, ...(lost.length ? { lost } : {}) };
  g.log.push({ type: 'turn', player: p.id, card: card.k, year: card.y, correct, winner, lost: lost.length });
  checkWinner(g);
}

// The active player said the artist and title out loud and the table agrees: one token (up to the cap).
export function setNamed(g, named) {
  if (g.phase !== 'reveal' || !g.settings.nameBonus || allPlay(g)) return;
  const p = activePlayer(g);
  if (named && !g.turn.named) {
    if (p.tokens < g.settings.maxTokens) { p.tokens += 1; g.turn.namedPaid = true; }
    g.turn.named = true;
  } else if (!named && g.turn.named) {
    if (g.turn.namedPaid) p.tokens -= 1;
    g.turn.named = false;
    g.turn.namedPaid = false;
  }
  checkWinner(g); // naming can earn another turn, which keeps a finished last round going
}

// What counts for winning: each player, or in a generation war each team (target = cards to win x team size).
export function scoreSides(g) {
  if (g.teams) {
    return g.teams.map((tm) => {
      const players = g.players.filter((p) => p.team === tm.id);
      return {
        id: tm.id, team: tm, players, target: g.settings.target * players.length,
        cards: players.reduce((n, p) => n + banked(g, p), 0), tokens: players.reduce((n, p) => n + p.tokens, 0),
      };
    });
  }
  return g.players.map((p) => ({ id: p.id, team: null, players: [p], target: g.settings.target, cards: banked(g, p), tokens: p.tokens }));
}

const sideOf = (g, p) => scoreSides(g).find((s) => s.players.some((x) => x.id === p.id));

// Most of the target wins (teams of different sizes compare fairly); tie: most tokens per player; still tied = shared.
function pickWinners(g, list) {
  const ratio = (s) => s.cards / s.target;
  const best = Math.max(...list.map(ratio));
  let top = list.filter((s) => ratio(s) === best);
  const rich = Math.max(...top.map((s) => s.tokens / s.players.length));
  top = top.filter((s) => s.tokens / s.players.length === rich);
  g.winSides = top.map((s) => s.id);
  g.winners = top.flatMap((s) => s.players.map((p) => p.id));
  g.winner = g.winners[0];
}

// stopping: the active player just ended their turn (push your luck can't keep it open any more).
function checkWinner(g, stopping = false) {
  const open = !stopping && canPush(g);
  const all = scoreSides(g);
  const reached = all.filter((s) => s.cards >= s.target);
  g.winner = null;
  g.winners = null;
  g.winSides = null;
  if (!reached.length) { g.finalRound = false; return; }
  if (allPlay(g) || !g.settings.equalTurns) { if (!open) pickWinners(g, reached); return; } // all-play: everyone heard every song
  // Last round: the players after the active one (in turn order) still get their turn,
  // so the game ends once the last seat has played.
  g.finalRound = true;
  if (g.current === g.players.length - 1 && !goesAgain(g) && !open) pickWinners(g, all);
}

// The player (or team) who reached the target first and started the last round (equal-turns games).
export function finalRoundBy(g) {
  if (!g.finalRound) return null;
  return scoreSides(g).find((s) => s.cards >= s.target) || null;
}

// Right spot AND named artist + title (not bought): the same player goes again.
// In the last round nobody already at the target gets an extra turn.
// Push your luck: a right card already lets the player keep going, so Stop always ends the turn (naming still pays the token).
export function goesAgain(g) {
  const t = g.turn;
  if (allPlay(g) || pushOn(g)) return false;
  const side = sideOf(g, activePlayer(g));
  if (g.finalRound && side && side.cards >= side.target) return false;
  return !!(g.settings.nameBonus && t && t.result && t.result.correct && !t.result.bought && t.named);
}

// What happened to the last song, for the "last song" line on the next screen.
function recapOf(g) {
  const t = g.turn;
  if (!t || !t.result || !t.card) return null;
  const r = t.result;
  const p = allPlay(g) ? null : activePlayer(g);
  return {
    card: { y: t.card.y, a: t.card.a, t: t.card.t }, player: p?.id || null,
    winners: r.winners || (r.winner ? [r.winner] : []), correct: !!r.correct, stolen: !!r.stolen, bought: !!r.bought,
    lost: (r.lost || []).length, kept: p && g.run?.player === p.id ? g.run.cards.length : 0,
  };
}

export function nextTurn(g) {
  g.recap = recapOf(g);
  g.pushing = false;
  bank(g); // push your luck: stopping makes this turn's cards count (and may win the game)
  if (g.winner) { g.phase = 'over'; g.turn = null; return; }
  if (g.finalRound && g.current === g.players.length - 1 && !goesAgain(g)) { checkWinner(g, true); g.phase = 'over'; g.turn = null; return; }
  if (goesAgain(g)) {
    g.log.push({ type: 'again', player: activePlayer(g).id });
  } else {
    g.current = (g.current + 1) % g.players.length;
    if (g.current === 0) g.round += 1;
  }
  g.songNo = (g.songNo || 0) + 1;
  g.turn = null;
  g.phase = 'draw';
}

// ---------- Year auction: everyone types a year, closest gets the card ----------

export function guessYear(g, playerId, year) {
  if (g.phase !== 'guess') return false;
  const y = parseInt(year, 10);
  if (!(y >= 1900 && y <= 2100) || !g.players.some((p) => p.id === playerId)) return false;
  g.turn.guesses[playerId] = y;
  return true;
}

export function pendingGuessers(g) {
  if (g.phase !== 'guess' || !g.turn) return [];
  return g.players.filter((p) => !(p.id in g.turn.guesses));
}

// Closest guess wins the card (ties: everyone tied gets it); an exact year also earns a token.
export function revealAuction(g) {
  if (g.phase !== 'guess') return false;
  const { card, guesses } = g.turn;
  const rows = Object.entries(guesses).map(([id, y]) => ({ id, y, off: Math.abs(y - card.y) }));
  const best = rows.length ? Math.min(...rows.map((r) => r.off)) : null;
  const winners = rows.filter((r) => r.off === best).map((r) => r.id);
  const exact = best === 0 ? winners : [];
  for (const id of winners) {
    const p = g.players.find((x) => x.id === id);
    p.timeline = insertSorted(p.timeline, card);
    if (exact.includes(id) && p.tokens < g.settings.maxTokens) p.tokens += 1;
  }
  g.turn.result = { correct: winners.length > 0, winner: winners[0] || null, winners, exact, best };
  g.phase = 'reveal';
  g.log.push({ type: 'auction', card: card.k, year: card.y, winners });
  checkWinner(g);
  return true;
}

// ---------- Intro sprint: buzz in, place the song on your own timeline ----------

export function setSprintLevel(g, level) {
  if (g.phase !== 'sprint') return;
  g.turn.level = Math.max(0, Math.min(SPRINT_CLIPS.length, level));
}

export function canBuzz(g, playerId) {
  return g.phase === 'sprint' && g.players.some((p) => p.id === playerId) && !g.turn.out.includes(playerId);
}

export function buzz(g, playerId) {
  if (!canBuzz(g, playerId)) return false;
  Object.assign(g.turn, { buzz: playerId, slot: null, buzzLevel: g.turn.level });
  g.phase = 'buzzed';
  return true;
}

// Right gap: the card and a speed bonus. Wrong gap: out for this song, the clips go on for everyone else.
export function sprintLock(g) {
  if (g.phase !== 'buzzed' || g.turn.slot == null) return false;
  const t = g.turn;
  const p = g.players.find((x) => x.id === t.buzz);
  if (slotFits(p.timeline, t.slot, t.card.y)) {
    p.timeline = insertSorted(p.timeline, t.card);
    const bonus = Math.max(0, Math.min(sprintBonus(t.buzzLevel), g.settings.maxTokens - p.tokens));
    p.tokens += bonus;
    t.result = { correct: true, winner: p.id, bonus, level: t.buzzLevel };
    g.phase = 'reveal';
    g.log.push({ type: 'sprint', player: p.id, card: t.card.k, year: t.card.y, level: t.buzzLevel });
    checkWinner(g);
    return true;
  }
  t.out.push(p.id);
  Object.assign(t, { buzz: null, slot: null, lastWrong: p.id });
  if (g.players.every((x) => t.out.includes(x.id))) sprintGiveUp(g);
  else g.phase = 'sprint';
  return true;
}

export function canSprintBuy(g, playerId) {
  const p = g.players.find((x) => x.id === playerId);
  return canBuzz(g, playerId) && p.tokens >= 3;
}

// Three tokens: the card goes straight onto your timeline, before anyone else buzzes.
export function sprintBuy(g, playerId) {
  if (!canSprintBuy(g, playerId)) return false;
  const p = g.players.find((x) => x.id === playerId);
  p.tokens -= 3;
  p.timeline = insertSorted(p.timeline, g.turn.card);
  g.turn.result = { correct: true, winner: p.id, bought: true, bonus: 0 };
  g.phase = 'reveal';
  g.log.push({ type: 'sprint', player: p.id, card: g.turn.card.k, year: g.turn.card.y, bought: true });
  checkWinner(g);
  return true;
}

// Nobody got it (or the table gave up): show the song, the card is out.
export function sprintGiveUp(g) {
  if (g.phase !== 'sprint' && g.phase !== 'buzzed') return false;
  Object.assign(g.turn, { buzz: null, slot: null });
  g.turn.result = { correct: false, winner: null };
  g.phase = 'reveal';
  g.log.push({ type: 'sprint', player: null, card: g.turn.card.k, year: g.turn.card.y });
  return true;
}

export function standings(g) {
  return g.players
    .map((p) => ({ id: p.id, name: p.name, color: p.color, cards: banked(g, p), tokens: p.tokens }))
    .sort((a, b) => b.cards - a.cards || b.tokens - a.tokens);
}

// Suggest the decades someone grew up with: roughly age 8 to 28.
export function formativeDecades(born) {
  const b = parseInt(born, 10);
  if (!(b > 1900)) return [];
  const from = Math.floor((b + 8) / 10) * 10;
  const to = Math.floor((b + 28) / 10) * 10;
  return DECADES.filter((d) => d >= from && d <= to);
}

// Generation war: split the players at the biggest gap between birth years. Null when someone has no birth year
// or nobody is 10+ years apart (then there are no two generations to pit against each other).
export function generationTeams(players) {
  const born = players.map((p) => ({ id: p.id, y: parseInt(p.born, 10) }));
  if (players.length < 2 || born.some((b) => !(b.y > 1900))) return null;
  const sorted = born.slice().sort((a, b) => a.y - b.y);
  let cut = 1;
  let gap = -1;
  for (let i = 1; i < sorted.length; i++) {
    const d = sorted[i].y - sorted[i - 1].y;
    if (d > gap) { gap = d; cut = i; }
  }
  if (gap < 10) return null;
  return [sorted.slice(0, cut), sorted.slice(cut)].map((grp, i) => {
    const ys = grp.map((b) => b.y);
    const decades = [...new Set(ys.flatMap((y) => formativeDecades(y)))].sort((a, b) => a - b);
    return { id: 'ab'[i], members: grp.map((b) => b.id), from: Math.min(...ys), to: Math.max(...ys), decades, color: TEAM_COLORS[i] };
  });
}

// The decades a new song should come from in a generation war (null = no limit). Classic turns: the other team's
// youth (starting cards too, in every mode). Year auction / Intro sprint (everyone hears the same song): the eras
// take turns, song by song.
export function warDecades(g, playerIndex) {
  if (!g.teams) return null;
  if (allPlay(g) && g.phase !== 'deal') return g.teams[(g.songNo || 0) % g.teams.length].decades;
  const p = g.players[playerIndex];
  return (g.teams.find((tm) => tm.id !== p.team) || g.teams[0]).decades;
}

// Spotify search results → playable songs. Drops live takes, remixes, remasters and compilations.
export function songsFromTracks(tracks, { decades = [], src = 'spotify' } = {}) {
  const out = [];
  const seen = new Set();
  for (const t of tracks) {
    if (!t || !t.uri || t.type === 'episode' || t.is_local) continue;
    const album = t.album || {};
    if (album.album_type === 'compilation') continue;
    if (isAltVersion(t.name) || isAltVersion(album.name || '')) continue;
    const y = parseInt(String(album.release_date || '').slice(0, 4), 10);
    if (!(y > 1900)) continue;
    if (decades.length && !inDecades(y, decades)) continue;
    const artist = (t.artists || []).map((a) => a.name).join(', ');
    const k = songKey((t.artists || [])[0]?.name || artist, t.name);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({
      k, y, a: artist, t: t.name.replace(/\s+-\s+.*$/, ''), uri: t.uri,
      img: (album.images || [])[0]?.url || '', artistId: (t.artists || [])[0]?.id || '', src,
    });
  }
  return out;
}

// Pick the Spotify track that is the original recording of a library song.
export function bestMatch(song, tracks) {
  const want = coreTitle(song.t);
  const wantArtists = norm(song.a).split(/\s+(?:and|feat|x|with)\s+|,/).map((s) => s.trim()).filter(Boolean);
  let best = null;
  let bestScore = -Infinity;
  for (const t of tracks) {
    if (!t || !t.uri) continue;
    const name = coreTitle(t.name);
    const artists = (t.artists || []).map((a) => norm(a.name));
    const artistHit = artists.some((a) => wantArtists.some((w) => a === w || a.includes(w) || w.includes(a)));
    if (!artistHit) continue;
    if (!(name === want || name.startsWith(want) || want.startsWith(name))) continue;
    const album = t.album || {};
    const y = parseInt(String(album.release_date || '').slice(0, 4), 10) || 0;
    let score = name === want ? 4 : 1;
    if (isAltVersion(t.name)) score -= 5;
    if (album.album_type === 'compilation') score -= 2;
    if (y) score -= Math.min(6, Math.abs(y - song.y)) * 0.8;
    if (score > bestScore) { bestScore = score; best = t; }
  }
  return best;
}

// Earliest plausible release year among search results for the same song (fixes remaster/compilation years).
export function earliestYear(song, tracks) {
  const want = coreTitle(song.t);
  const first = norm(song.a.split(',')[0]);
  let min = song.y;
  for (const t of tracks) {
    if (!t) continue;
    if (coreTitle(t.name) !== want) continue;
    if (!(t.artists || []).some((a) => norm(a.name) === first)) continue;
    const y = parseInt(String(t.album?.release_date || '').slice(0, 4), 10);
    if (y > 1900 && y < min) min = y;
  }
  return min;
}

// Setup shared through a link: players, packs (search/playlist packs without their downloaded songs) and rules.
export function encodeSetup(setup) {
  const slim = {
    players: setup.players.map(({ id, name, color, born }) => ({ id, name, color, born })),
    packs: setup.packs.map(({ songs, ...rest }) => rest),
    settings: setup.settings,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(slim));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeSetup(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const data = JSON.parse(new TextDecoder().decode(bytes));
  if (!Array.isArray(data.players) || !Array.isArray(data.packs)) throw new Error('bad setup');
  return data;
}

// A player left the room mid-game: they're out of the game. Their song (if it was their turn) is dropped and the
// next player is up; a challenge they had placed is refunded to nobody (they're gone).
export function removePlayer(g, playerId) {
  const i = g.players.findIndex((p) => p.id === playerId);
  if (i < 0 || g.players.length < 2) return false;
  const wasActive = i === g.current && !allPlay(g);
  if (g.run?.player === playerId) g.run = null;
  g.players.splice(i, 1);
  if (g.teams) for (const tm of g.teams) tm.members = tm.members.filter((id) => id !== playerId);
  const t = g.turn;
  if (t) {
    t.challengers = (t.challengers || []).filter((c) => c.player !== playerId);
    t.passed = (t.passed || []).filter((id) => id !== playerId);
    t.out = (t.out || []).filter((id) => id !== playerId);
    if (t.guesses) delete t.guesses[playerId];
    if (t.buzz === playerId) {
      Object.assign(t, { buzz: null, slot: null });
      if (g.phase === 'buzzed') g.phase = 'sprint';
    }
  }
  if (wasActive) {
    // Their turn ends without a result; the player after them (now at index i) is up.
    g.pushing = false;
    if (g.phase !== 'over') { g.turn = null; g.phase = 'draw'; g.songNo = (g.songNo || 0) + 1; }
    if (i >= g.players.length) { g.current = 0; g.round += 1; } else g.current = i;
  } else if (i < g.current) g.current -= 1;
  g.log.push({ type: 'left', player: playerId });
  if (g.phase !== 'over') checkWinner(g, wasActive);
  return true;
}
