import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../public/game.js';

const library = G.parseLibrary(readFileSync(new URL('../public/songs.txt', import.meta.url), 'utf8'));

test('library parses, has no duplicates and sane years and tags', () => {
  assert.ok(library.length > 500, `only ${library.length} songs`);
  const keys = new Set();
  const tags = new Set(G.GENRES.map((g) => g.id).concat(['extreme']));
  for (const s of library) {
    assert.ok(!keys.has(s.k), `duplicate ${s.a} - ${s.t}`);
    keys.add(s.k);
    assert.ok(s.y >= 1955 && s.y <= 2026, `${s.t} year ${s.y}`);
    for (const t of s.tags) assert.ok(tags.has(t), `${s.t}: unknown tag ${t}`);
  }
});

test('every genre has songs in several decades', () => {
  for (const g of G.GENRES) {
    const decs = new Set(library.filter((s) => g.id === 'all' || s.tags.includes(g.id)).map((s) => Math.floor(s.y / 10)));
    assert.ok(decs.size >= 2, `${g.id} only in ${decs.size} decades`);
  }
});

test('slotFits accepts ties and edges', () => {
  const tl = [{ y: 1970 }, { y: 1985 }, { y: 2001 }];
  assert.ok(G.slotFits(tl, 0, 1960));
  assert.ok(G.slotFits(tl, 0, 1970));
  assert.ok(!G.slotFits(tl, 0, 1971));
  assert.ok(G.slotFits(tl, 1, 1970));
  assert.ok(G.slotFits(tl, 1, 1985));
  assert.ok(G.slotFits(tl, 3, 2020));
  assert.ok(!G.slotFits(tl, 3, 1999));
  assert.ok(G.slotFits([], 0, 1999));
});

test('packs filter by genre, decade and exclusions', () => {
  const metal80 = G.packSongs({ src: 'lib', genre: 'metal', decades: [1980] }, library, G.DEFAULT_SETTINGS);
  assert.ok(metal80.length > 10);
  assert.ok(metal80.every((s) => s.y >= 1980 && s.y <= 1989 && s.tags.includes('metal') && !s.tags.includes('extreme')));
  const withExtreme = G.packSongs({ src: 'lib', genre: 'metal', decades: [1980] }, library, { exclude: [] });
  assert.ok(withExtreme.length > metal80.length);
});

test('multi-genre packs combine genres and label them', () => {
  const pack = { src: 'lib', genres: ['metal', 'swedish'], decades: [1980] };
  const songs = G.packSongs(pack, library, G.DEFAULT_SETTINGS);
  const metal = G.packSongs({ src: 'lib', genre: 'metal', decades: [1980] }, library, G.DEFAULT_SETTINGS);
  assert.ok(songs.length > metal.length);
  assert.ok(songs.every((s) => s.tags.includes('metal') || s.tags.includes('swedish')));
  assert.equal(G.packLabel(pack), "Metal + Swedish · '80s");
  assert.deepEqual(G.packGenreIds({ genres: ['rock', 'all'] }), ['all']);
});

test('own-taste pools only use the player packs plus shared ones', () => {
  const packs = [
    { id: 'a', src: 'lib', genre: 'metal', decades: [1980], owner: 'dad' },
    { id: 'b', src: 'lib', genre: 'pop', decades: [2010], owner: 'kid' },
    { id: 'c', src: 'lib', genre: 'swedish', decades: [1970], owner: 'all' },
  ];
  const settings = { ...G.DEFAULT_SETTINGS, ownTaste: true };
  const dad = G.buildPool(packs, library, settings, { owner: 'dad' });
  assert.ok(dad.every((s) => (s.tags.includes('metal') && s.y < 1990) || s.tags.includes('swedish')));
  const shared = G.buildPool(packs, library, { ...settings, ownTaste: false }, { owner: 'dad' });
  assert.ok(shared.length > dad.length);
});

function game(names = ['A', 'B', 'C'], settings = {}) {
  const g = G.newGame({ players: names.map((n) => ({ id: n, name: n })), settings });
  names.forEach((_, i) => G.dealStarter(g, i, { k: `s${i}`, y: 1980 + i * 10, a: 'x', t: `s${i}` }));
  return g;
}

test('a correct placement keeps the card, a wrong one goes to a correct challenger', () => {
  const g = game();
  G.startTurn(g, { k: 'c1', y: 1975 });
  G.chooseSlot(g, 0);
  G.lockIn(g);
  assert.equal(g.phase, 'challenge');
  G.reveal(g);
  assert.equal(g.turn.result.correct, true);
  assert.equal(g.players[0].timeline.length, 2);
  G.nextTurn(g);
  assert.equal(g.current, 1);

  G.startTurn(g, { k: 'c2', y: 2005 });
  G.chooseSlot(g, 0); // before 1990: wrong
  G.lockIn(g);
  assert.ok(G.addChallenge(g, 'C', 1));
  assert.ok(!G.addChallenge(g, 'A', 1), 'slot already taken');
  assert.ok(!G.addChallenge(g, 'B', 1), 'active player cannot challenge');
  assert.equal(g.players[2].tokens, 1);
  G.reveal(g);
  assert.deepEqual(g.turn.result, { correct: false, winner: 'C', stolen: true });
  assert.equal(g.players[2].timeline.length, 2);
  assert.equal(g.players[1].timeline.length, 1);
});

test('naming bonus respects the cap and can be undone', () => {
  const g = game(['A', 'B'], { maxTokens: 3 });
  G.startTurn(g, { k: 'c', y: 1950 });
  G.chooseSlot(g, 0);
  G.lockIn(g);
  G.reveal(g);
  G.setNamed(g, true);
  assert.equal(g.players[0].tokens, 3);
  G.setNamed(g, false);
  assert.equal(g.players[0].tokens, 2);
  g.players[0].tokens = 3;
  G.setNamed(g, true);
  assert.equal(g.players[0].tokens, 3, 'capped');
  G.setNamed(g, false);
  assert.equal(g.players[0].tokens, 3, 'no refund of a bonus that was never paid');
});

test('skip and buy cost tokens; reaching the target ends the game', () => {
  const g = game(['A', 'B'], { target: 2, challenges: false, equalTurns: false });
  G.startTurn(g, { k: 'c', y: 1950 });
  assert.ok(G.skip(g, { k: 'd', y: 1960 }));
  assert.equal(g.players[0].tokens, 1);
  assert.ok(!G.buy(g));
  g.players[0].tokens = 3;
  assert.ok(G.buy(g));
  assert.equal(g.players[0].tokens, 0);
  assert.equal(g.winner, 'A');
  G.nextTurn(g);
  assert.equal(g.phase, 'over');
});

test('without challengers lockIn reveals straight away', () => {
  const g = game(['A', 'B'], { challenges: false });
  G.startTurn(g, { k: 'c', y: 2020 });
  G.chooseSlot(g, 1);
  G.lockIn(g);
  assert.equal(g.phase, 'reveal');
  assert.equal(g.turn.result.correct, true);
});

test('Spotify helpers: version filter, best match, earliest year', () => {
  assert.ok(G.isAltVersion('Paranoid - 2012 Remaster'));
  assert.ok(G.isAltVersion('Enter Sandman (Live)'));
  assert.ok(!G.isAltVersion('Livin\' on a Prayer'));
  assert.ok(!G.isAltVersion('Live Forever'));
  const song = { a: 'Black Sabbath', t: 'Paranoid', y: 1970 };
  const tr = (name, artist, year, type = 'album') => ({ uri: `spotify:track:${name}${year}`, name, artists: [{ name: artist }], album: { release_date: `${year}-01-01`, album_type: type } });
  const tracks = [tr('Paranoid - Live', 'Black Sabbath', 1980), tr('Paranoid', 'Black Sabbath', 2009, 'compilation'), tr('Paranoid', 'Black Sabbath', 1970), tr('Paranoid', 'Someone Else', 1970)];
  assert.equal(G.bestMatch(song, tracks).uri, 'spotify:track:Paranoid1970');
  assert.equal(G.earliestYear({ a: 'Black Sabbath', t: 'Paranoid', y: 2009 }, tracks), 1970);
  const songs = G.songsFromTracks(tracks, { decades: [1970] });
  assert.equal(songs.length, 2, 'live + compilation dropped, other artist kept');
  assert.equal(songs[0].y, 1970);
});

test('setup links round-trip, including non-ASCII names', () => {
  const setup = { players: [{ id: 'p', name: 'Måns', color: '#fff', born: 1969, timeline: [] }], packs: [{ id: 'x', src: 'spotify', genre: 'eurodance', decades: [1990], songs: [{}] }], settings: { target: 8 } };
  const back = G.decodeSetup(G.encodeSetup(setup));
  assert.equal(back.players[0].name, 'Måns');
  assert.equal(back.packs[0].songs, undefined);
  assert.equal(back.settings.target, 8);
});

test('formative decades from a birth year', () => {
  assert.deepEqual(G.formativeDecades(1969), [1970, 1980, 1990]);
  assert.deepEqual(G.formativeDecades(2006), [2010, 2020]);
});

test('right spot + named artist and title: same player goes again', () => {
  const g = G.newGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], settings: { challenges: false } });
  G.dealStarter(g, 0, { k: 's1', y: 1990, a: 'x', t: 'x' });
  G.dealStarter(g, 1, { k: 's2', y: 1990, a: 'y', t: 'y' });
  g.phase = 'draw';
  G.startTurn(g, { k: 'c1', y: 2000, a: 'z', t: 'z' });
  G.chooseSlot(g, 1);
  G.lockIn(g);
  assert.equal(g.turn.result.correct, true);
  G.setNamed(g, true);
  assert.equal(G.goesAgain(g), true);
  G.nextTurn(g);
  assert.equal(g.current, 0);
  // right spot without naming passes the turn on
  G.startTurn(g, { k: 'c2', y: 2010, a: 'w', t: 'w' });
  G.chooseSlot(g, 2);
  G.lockIn(g);
  assert.equal(G.goesAgain(g), false);
  G.nextTurn(g);
  assert.equal(g.current, 1);
});

test('challenge decisions: everyone with a token must say yes or no', () => {
  const g = G.newGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }], settings: { startTokens: 2 } });
  for (let i = 0; i < 3; i++) G.dealStarter(g, i, { k: 's' + i, y: 1990, a: 'x', t: 'x' });
  g.phase = 'draw';
  G.startTurn(g, { k: 'c1', y: 2000, a: 'z', t: 'z' });
  g.players[2].tokens = 0; // C can't afford a challenge, so isn't asked
  G.chooseSlot(g, 0);
  G.lockIn(g);
  assert.equal(g.phase, 'challenge');
  assert.deepEqual(G.pendingChallengers(g).map((p) => p.id), ['b']);
  assert.equal(G.passChallenge(g, 'a'), false); // the active player never challenges
  assert.equal(G.passChallenge(g, 'b'), true);
  assert.deepEqual(G.pendingChallengers(g), []);
  // a challenger who takes it back has to decide again
  g.turn.passed = [];
  assert.equal(G.addChallenge(g, 'b', 1), true);
  assert.deepEqual(G.pendingChallengers(g), []);
  G.removeChallenge(g, 'b');
  assert.deepEqual(G.pendingChallengers(g).map((p) => p.id), ['b']);
  // no free gap left: nobody is asked
  G.addChallenge(g, 'b', 1);
  g.players[2].tokens = 1;
  assert.deepEqual(G.pendingChallengers(g), []);
});

test('challenge clock: 10 s to answer, then everyone left lets it ride', () => {
  const g = G.newGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }], settings: { startTokens: 2 } });
  for (let i = 0; i < 3; i++) G.dealStarter(g, i, { k: 's' + i, y: 1990, a: 'x', t: 'x' });
  g.phase = 'draw';
  G.startTurn(g, { k: 'c1', y: 2000, a: 'z', t: 'z' });
  G.chooseSlot(g, 0);
  G.lockIn(g);
  assert.equal(G.startDecide(g, 1000), true);
  assert.equal(G.startDecide(g, 5000), false); // the clock starts once
  assert.equal(g.turn.decideBy, 1000 + G.DECIDE_MS);
  assert.equal(G.timeoutChallenges(g, 5000), false); // not yet
  // B presses Challenge late: a fresh 10 s to pick, once
  assert.equal(G.extendDecide(g, 'b', 9000), true);
  assert.equal(g.turn.decideBy, 9000 + G.DECIDE_MS);
  assert.equal(G.extendDecide(g, 'b', 15000), false);
  assert.equal(G.extendDecide(g, 'a', 9000), false); // the active player isn't asked
  assert.equal(G.timeoutChallenges(g, 11001), false);
  assert.equal(G.timeoutChallenges(g, 9000 + G.DECIDE_MS), true);
  assert.deepEqual(G.pendingChallengers(g), []);
  assert.deepEqual(g.turn.passed.sort(), ['b', 'c']);
});

test('equal turns: reaching the target lets the rest of the round play', () => {
  const g = game(['A', 'B', 'C'], { target: 2, challenges: false });
  g.players[0].timeline = [{ k: 'a0', y: 1980 }];
  g.players[1].timeline = [{ k: 'b0', y: 1980 }];
  G.startTurn(g, { k: 'c1', y: 1990 });
  G.chooseSlot(g, 1); G.lockIn(g);
  G.setNamed(g, true);
  assert.equal(g.winner, null, 'A reached the target but B and C still play');
  assert.ok(g.finalRound);
  assert.equal(G.finalRoundBy(g).id, 'A');
  assert.ok(!G.goesAgain(g), 'no extra turn once at the target');
  G.nextTurn(g);
  assert.equal(g.phase, 'draw');
  assert.equal(G.activePlayer(g).id, 'B');
  G.startTurn(g, { k: 'c2', y: 1990 });
  G.chooseSlot(g, 1); G.lockIn(g);
  assert.equal(g.winner, null);
  G.nextTurn(g);
  assert.equal(G.activePlayer(g).id, 'C');
  g.players[0].tokens = 2; g.players[1].tokens = 4; // A and B tie on cards: B has more tokens
  G.startTurn(g, { k: 'c3', y: 2005 });
  G.chooseSlot(g, 0); G.lockIn(g); // C misses
  assert.equal(g.turn.result.correct, false);
  assert.deepEqual(g.winners, ['B']);
  assert.equal(g.winner, 'B');
  G.nextTurn(g);
  assert.equal(g.phase, 'over');
});

test('equal turns: a catching-up last player who names it goes again; last seat reaching ends it', () => {
  const g = game(['A', 'B'], { target: 2, challenges: false });
  g.players[0].timeline = [{ k: 'a0', y: 1980 }, { k: 'a1', y: 1990 }];
  g.players[1].timeline = [];
  g.finalRound = true;
  g.current = 1;
  G.startTurn(g, { k: 'b1', y: 1990 });
  G.chooseSlot(g, 0); G.lockIn(g);
  G.setNamed(g, true);
  assert.equal(g.players[1].timeline.length, 1);
  assert.ok(G.goesAgain(g));
  assert.equal(g.winner, null);
  G.nextTurn(g);
  assert.equal(G.activePlayer(g).id, 'B');
  G.startTurn(g, { k: 'b2', y: 2000 });
  G.chooseSlot(g, 1); G.lockIn(g);
  G.setNamed(g, true);
  assert.equal(g.players[1].timeline.length, 2);
  assert.ok(!G.goesAgain(g));
  assert.equal(g.winners.length, g.players[0].tokens === g.players[1].tokens ? 2 : 1, 'same cards + same tokens = shared win');
  G.nextTurn(g);
  assert.equal(g.phase, 'over');
});

// ---------- game modes ----------

const card = (y, k = 'c' + y) => ({ k, y, a: 'A', t: 'T' + y });
const three = [{ id: 'pa', name: 'Pappa', born: '1969' }, { id: 'ma', name: 'Mamma', born: '1973' }, { id: 'ol', name: 'Oliver', born: '2006' }];

test('generation war splits at the biggest birth-year gap', () => {
  const teams = G.generationTeams(three);
  assert.deepEqual(teams.map((tm) => tm.members), [['pa', 'ma'], ['ol']]);
  assert.deepEqual(teams[0].decades, [1970, 1980, 1990, 2000]);
  assert.deepEqual(teams[1].decades, [2010, 2020]);
  assert.equal(G.generationTeams([{ id: 'a', born: '1990' }, { id: 'b', born: '1994' }]), null, 'no second generation');
  assert.equal(G.generationTeams([{ id: 'a', born: '1990' }, { id: 'b', born: '' }]), null, 'missing birth year');
});

test('generation war: songs from the other team, team target scales with size', () => {
  const g = G.newGame({ players: three, settings: { war: true, target: 2, equalTurns: false, challenges: false } });
  assert.equal(g.players[0].team, 'a');
  assert.equal(g.players[2].team, 'b');
  assert.deepEqual(G.warDecades(g, 0), [2010, 2020]);
  assert.deepEqual(G.warDecades(g, 2), [1970, 1980, 1990, 2000]);
  const ap = G.newGame({ players: three, settings: { war: true, mode: 'auction' } });
  assert.deepEqual(G.warDecades(ap, 0), [2010, 2020], 'starting cards: the other team\'s era');
  ap.phase = 'draw';
  assert.deepEqual(G.warDecades(ap, 0), G.warDecades(ap, 2), 'all-play songs: one era for everyone');
  const sides = G.scoreSides(g);
  assert.deepEqual(sides.map((s) => s.target), [4, 2]);
  // Oliver alone reaches 2 cards: his team wins
  G.dealStarter(g, 2, card(2015));
  g.current = 2;
  G.startTurn(g, card(2018));
  G.chooseSlot(g, 1);
  G.lockIn(g);
  assert.deepEqual(g.winners, ['ol']);
  assert.deepEqual(g.winSides, ['b']);
  // war off without birth years
  const off = G.newGame({ players: [{ id: 'x', born: '' }, { id: 'y', born: '' }], settings: { war: true } });
  assert.equal(off.settings.war, false);
  assert.equal(off.teams, null);
});

test('year auction: closest guess gets the card, exact year a token, ties share', () => {
  const g = G.newGame({ players: three, settings: { mode: 'auction', target: 3, startTokens: 0 } });
  G.startTurn(g, card(1987));
  assert.equal(g.phase, 'guess');
  assert.ok(!G.guessYear(g, 'pa', 'abc'));
  G.guessYear(g, 'pa', 1987);
  G.guessYear(g, 'ma', 1990);
  assert.deepEqual(G.pendingGuessers(g).map((p) => p.id), ['ol']);
  G.guessYear(g, 'ol', 1980);
  G.revealAuction(g);
  assert.deepEqual(g.turn.result.winners, ['pa']);
  assert.equal(g.players[0].tokens, 1);
  assert.equal(g.players[0].timeline.length, 1);
  G.nextTurn(g);
  G.startTurn(g, card(2000));
  G.guessYear(g, 'ma', 1998);
  G.guessYear(g, 'ol', 2002);
  G.revealAuction(g);
  assert.deepEqual(g.turn.result.winners.sort(), ['ma', 'ol']);
  assert.equal(g.turn.result.exact.length, 0);
  assert.equal(g.players[1].timeline.length, 1);
  assert.equal(g.players[2].timeline.length, 1);
  assert.ok(!G.goesAgain(g));
});

test('year auction ends as soon as someone reaches the target', () => {
  const g = G.newGame({ players: three.slice(0, 2), settings: { mode: 'auction', target: 1 } });
  G.startTurn(g, card(1975));
  G.guessYear(g, 'pa', 1976);
  G.revealAuction(g);
  assert.equal(g.winner, 'pa');
  G.nextTurn(g);
  assert.equal(g.phase, 'over');
});

test('intro sprint: buzz, wrong spot locks you out, right spot earns a speed bonus', () => {
  const g = G.newGame({ players: three, settings: { mode: 'sprint', startTokens: 0 } });
  G.dealStarter(g, 0, card(1980, 's0'));
  G.dealStarter(g, 1, card(1980, 's1'));
  G.dealStarter(g, 2, card(1980, 's2'));
  G.startTurn(g, card(1995));
  assert.equal(g.phase, 'sprint');
  assert.ok(G.buzz(g, 'pa'));
  assert.ok(!G.buzz(g, 'ma'), 'one buzz at a time');
  G.chooseSlot(g, 0); // before 1980: wrong
  G.sprintLock(g);
  assert.equal(g.phase, 'sprint');
  assert.deepEqual(g.turn.out, ['pa']);
  assert.ok(!G.canBuzz(g, 'pa'));
  G.setSprintLevel(g, 3);
  G.buzz(g, 'ma');
  G.chooseSlot(g, 1);
  G.sprintLock(g);
  assert.equal(g.phase, 'reveal');
  assert.equal(g.turn.result.winner, 'ma');
  assert.equal(g.players[1].tokens, G.sprintBonus(3));
  assert.equal(g.players[1].timeline.length, 2);
});

test('intro sprint: everyone wrong = card out; buying costs three tokens', () => {
  const g = G.newGame({ players: three.slice(0, 2), settings: { mode: 'sprint', startTokens: 3 } });
  G.dealStarter(g, 0, card(1980, 's0'));
  G.dealStarter(g, 1, card(1980, 's1'));
  G.startTurn(g, card(1995));
  for (const id of ['pa', 'ma']) { G.buzz(g, id); G.chooseSlot(g, 0); G.sprintLock(g); }
  assert.equal(g.phase, 'reveal');
  assert.equal(g.turn.result.winner, null);
  G.nextTurn(g);
  G.startTurn(g, card(2001));
  assert.ok(G.sprintBuy(g, 'ma'));
  assert.equal(g.players[1].tokens, 0);
  assert.equal(g.players[1].timeline.length, 2);
  assert.ok(G.canSkip(g) === false, 'no skipping after the reveal');
});

// ---------- push your luck ----------

const pcard = (y, k = 'k' + y) => ({ k, y, a: 'A', t: 'T' + y });
function pushGame(extra = {}) {
  const g = G.newGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], settings: { pushLuck: true, challenges: false, target: 4, ...extra } });
  G.dealStarter(g, 0, pcard(1980));
  G.dealStarter(g, 1, pcard(1990));
  g.phase = 'draw';
  return g;
}
const place = (g, c, slot) => { G.startTurn(g, c); G.chooseSlot(g, slot); G.lockIn(g); };

test('push your luck: keep going, then stop banks the cards', () => {
  const g = pushGame();
  place(g, pcard(1970), 0);
  assert.ok(g.turn.result.correct);
  assert.ok(G.canPush(g));
  assert.equal(G.atRisk(g, g.players[0]), 1);
  assert.equal(G.banked(g, g.players[0]), 1);
  assert.ok(G.pushLuck(g));
  assert.equal(g.phase, 'draw');
  assert.equal(g.current, 0, 'same player keeps the turn');
  place(g, pcard(2000), 2);
  assert.equal(G.atRisk(g, g.players[0]), 2);
  G.nextTurn(g); // stop
  assert.equal(G.atRisk(g, g.players[0]), 0);
  assert.equal(G.banked(g, g.players[0]), 3);
  assert.equal(g.current, 1);
});

test('push your luck: a wrong card loses every card of the turn, earlier cards stay', () => {
  const g = pushGame();
  place(g, pcard(1970), 0);
  G.pushLuck(g);
  place(g, pcard(2000), 2);
  G.pushLuck(g);
  place(g, pcard(1975), 3); // wrong: 1975 after 2000
  assert.equal(g.turn.result.correct, false);
  assert.equal(g.turn.result.lost.length, 2);
  assert.deepEqual(g.players[0].timeline.map((c) => c.y), [1980]);
  assert.ok(!G.canPush(g));
  G.nextTurn(g);
  assert.equal(g.current, 1);
});

test('push your luck: a miss is judged on the timeline as it was (challenger gaps, lost card spots)', () => {
  const g = pushGame({ challenges: true });
  g.players[1].tokens = 2;
  place(g, pcard(1970), 0);
  G.reveal(g);
  G.pushLuck(g);
  place(g, pcard(2000), 2);
  G.reveal(g);
  G.pushLuck(g);
  place(g, pcard(1985), 0); // wrong: timeline on screen is 1970 1980 2000
  assert.ok(G.addChallenge(g, 'b', 2)); // between 1980 and 2000: right
  G.reveal(g);
  assert.equal(g.turn.result.correct, false);
  assert.equal(g.turn.result.winner, 'b', 'the challenger had the right gap');
  assert.deepEqual(g.turn.result.lost.map((c) => [c.y, c.at]), [[1970, 0], [2000, 2]]);
  assert.deepEqual(g.players[0].timeline.map((c) => c.y), [1980]);
  assert.deepEqual(g.players[1].timeline.map((c) => c.y), [1985, 1990]);
});

test('push your luck: reaching the target only wins once the player stops', () => {
  const g = pushGame({ target: 3, equalTurns: false });
  place(g, pcard(1970), 0);
  G.pushLuck(g);
  place(g, pcard(2000), 2);
  assert.equal(g.players[0].timeline.length, 3);
  assert.equal(g.winner, null, 'unbanked cards do not win');
  assert.ok(G.atTarget(g));
  assert.ok(!G.canPush(g), 'no keep going once the target is reached');
  assert.ok(!G.pushLuck(g));
  G.nextTurn(g);
  assert.equal(g.phase, 'over');
  assert.equal(g.winner, 'a');
});

test('push your luck: stopping after a named card ends the turn (no extra turn)', () => {
  const g = pushGame({ nameBonus: true });
  place(g, pcard(1970), 0);
  G.setNamed(g, true);
  assert.equal(g.players[0].tokens > 0, true, 'naming still pays a token');
  assert.ok(!G.goesAgain(g));
  G.nextTurn(g); // stop
  assert.equal(g.current, 1);
});

test('push your luck: off by default, nothing at risk', () => {
  const g = pushGame({ pushLuck: false });
  place(g, pcard(1970), 0);
  assert.ok(!G.canPush(g));
  assert.equal(G.atRisk(g, g.players[0]), 0);
});

test('removePlayer: the leaver is out, the next player is up', () => {
  const g = G.newGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }] });
  g.phase = 'draw';
  g.current = 1;
  G.startTurn(g, pcard(1970));
  assert.ok(G.removePlayer(g, 'b'));
  assert.deepEqual(g.players.map((p) => p.id), ['a', 'c']);
  assert.equal(G.activePlayer(g).id, 'c');
  assert.equal(g.phase, 'draw');
  // someone before the active player leaves: the turn stays with the same person
  G.startTurn(g, pcard(1971));
  assert.ok(G.removePlayer(g, 'a'));
  assert.equal(G.activePlayer(g).id, 'c');
  assert.equal(g.phase, 'listen');
});

test('removePlayer: a pending challenger leaving no longer blocks the reveal', () => {
  const g = G.newGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }] });
  G.dealStarter(g, 0, pcard(1980));
  g.phase = 'draw';
  place(g, pcard(1970), 0);
  assert.equal(g.phase, 'challenge');
  assert.equal(G.pendingChallengers(g).length, 2);
  G.passChallenge(g, 'c');
  G.removePlayer(g, 'b');
  assert.equal(G.pendingChallengers(g).length, 0);
});
