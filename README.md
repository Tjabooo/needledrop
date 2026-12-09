# Needledrop

[![CI](https://github.com/Tjabooo/needledrop/actions/workflows/ci.yml/badge.svg)](https://github.com/Tjabooo/needledrop/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/Tjabooo/needledrop?include_prereleases&sort=semver)](https://github.com/Tjabooo/needledrop/releases) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A music timeline party game for one laptop (or everyone's phones): a mystery song plays (Spotify, or 30-second clips on every screen), the player whose turn it is slots it into their timeline by release year, and the first to build a timeline of 10 cards wins.

Made for mixed-age game nights: each player can get songs from the years they grew up with, so a metal fan born in 1969 and a pop kid born in 2006 both have a fair shot.

![A revealed song on the turntable screen](docs/reveal.png)

## Features

- **One device, whole table.** Pass-and-play on a laptop: big type, keyboard shortcuts, no phones or cards needed.
- **Music on every screen.** Pick *Clips on every screen* and a 30-second preview of each song plays on every phone and computer in the room at the same time, synced to the server clock. No Spotify account needed, made for game nights over Discord (no screen sharing). Or keep *Spotify on this screen* for full songs.
- **Share the sound.** With *Spotify on this screen* and a room open, the host (Chrome or Edge) can share the tab's sound: everyone in the room hears the full song about a second later. The server only passes it on and keeps nothing. Spotify's terms don't allow passing its music on; that risk is the host's account.
- **Or everyone on their own phone.** The host opens a room; the others scan the QR code (or type the four-letter code) and each gets their own screen: their timeline, their turn, their challenges. The host's device runs the game, plays the music and controls the settings. Players at the laptop and players on phones can mix.
- **Plays through Spotify.** In the browser itself (Web Playback SDK), or on any Spotify app on the network (Spotify Connect). Nothing on screen gives the song away until the reveal.
- **Song packs in two clicks.** Pick one or more genres and decades: *Metal + Hard rock · '70s–'90s*, *Swedish · 2010s*, *Everything · '80s–2000s*.
  - ~1000 hand-picked hits with their original release years (1961–2024) across rock, hard rock, metal, punk, alternative, indie, pop, dance & disco, soul/funk/R&B, hip-hop, country, reggae and Swedish music.
  - Any other genre ("eurodance", "grunge", "k-pop") pulls songs from Spotify search for the chosen decades.
  - Any playlist you made on Spotify.
- **Each player's era.** Enter birth years and press *Add everyone's era*: every player gets the songs from when they were roughly 8 to 28. Turn on *Everyone gets their own music* and each turn draws from that player's packs.
- **Rules you know:** starter card each, tokens for naming artist + title, spend a token to skip a song or challenge someone's placement and steal the card, trade three tokens for a free card. Toggle any of them.
- **Three game modes:** *Classic* (take turns), *Year auction* (everyone types a year, closest wins the card) and *Intro sprint* (buzz in on growing clips). Plus *Generation war*: teams by birth year, each playing the other generation's music.
- **Leave out extreme metal** (on by default): skips death/black metal tracks.
- **Undo** for misclicks, and the game survives a page reload.
- **Setup links:** copy a link that carries players, packs and rules to another device.

| Setup | Challenge |
| --- | --- |
| ![Setup screen](docs/setup.png) | ![Challenge](docs/challenge.png) |

### Playing on phones

1. On the host device, set up Spotify and the songs as usual, then press **Open a room** (left column).
2. Everyone else scans the QR code or opens the site and types the code, then enters a name (and a birth year if you use eras). They show up under *Players*; add anyone playing from the host screen there too.
3. Start the game on the host. Each phone shows whose turn it is; on your turn you pick the gap, lock it in, skip or buy, and reveal. Others challenge from their own phone. The song stays hidden on every phone until the reveal.
4. The host screen can still do every move for anyone (handy when a phone dies), and Undo stays on the host. A phone that reloads or loses Wi-Fi gets its seat back.

![Lobby, your turn and a challenge on a phone](docs/phones.png)

## How a turn works

1. The song starts playing. The active player clicks the gap on their timeline where it belongs (or uses ← →) and locks it in. Saying the artist and title out loud earns a token.
2. Anyone with a token can challenge: spend it and pick a different gap.
3. Reveal. The card turns over, then the verdict lands. A correct placement keeps the card; a wrong one goes to the first challenger who was right (a big **Stolen!** moment on every screen, with the card landing on the thief's timeline), otherwise it is discarded.
4. First to the target number of cards wins.

The next screen shows what happened to the last song, so nobody has to have caught the reveal. In room games the next player starts their own song.

**Push your luck** (optional rule): after a right card you choose to **stop**, which makes this turn's cards safe, or **keep going** and draw another card on the same turn. One wrong card (or a steal) and every card from that turn is gone; cards from earlier turns stay. Cards at risk don't count toward winning until you stop.

Keys: **space** play/pause · **← →** move between gaps · **enter** lock in / reveal / next · **U** undo.

## Game modes

Pick one under **Rules → Game mode**. Phones in a room play along in every mode.

- **Classic:** the turns described above.
- **Year auction:** everyone hears the same song and types a year (on their phone, or in a hidden box on the host screen). Once everyone is in, the closest guess gets the card on their timeline; ties all get it, an exact year earns a token too.
- **Intro sprint:** the song plays in growing clips (2, 4, 7, 12 and 20 seconds, then the whole song). Anyone can buzz in (phone button, or keys 1–9 on the host). The buzzer places the song on their own timeline: right gap = the card plus +2 tokens for the first two clips, +1 for the next two. Wrong gap = locked out for that song while the clips go on for the rest. Three tokens buy the card outright.
- **Generation war** (a switch, works with every mode): players split into two teams at the biggest gap between birth years (e.g. parents vs kids, at least 10 years apart). Each team's songs come from the years the *other* team grew up in; in auction and sprint, where everyone hears the same song, the two eras take turns. A team's score is its players' cards together, and its target is *cards to win × team size*, so a team of two can face a team of one.

| Year auction | Intro sprint |
| --- | --- |
| ![Year auction reveal](docs/auction.png) | ![Intro sprint](docs/sprint.png) |

## Requirements

Nothing, with *Clips on every screen*: the server finds each song's 30-second preview on Deezer (iTunes as a fallback), keeps it in memory and serves it under an opaque id, so phones never see which song it is.

For full songs with *Spotify on this screen*:

- **Spotify Premium** for the account that plays the music (Spotify only allows playback control for Premium).
- A Spotify app Client ID (free, two minutes):
  1. Go to [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) and **Create app**.
  2. Tick **Web API** and **Web Playback SDK**, and set the Redirect URI to your site's address with a trailing slash, e.g. `https://music.example.com/` (or `http://127.0.0.1:8150/` locally).
  3. Put the Client ID in `.env` as `SPOTIFY_CLIENT_ID`, or paste it on the setup page.

  New Spotify apps start in Development Mode: up to five Spotify accounts can log in, and they must be added under *User Management* in the dashboard. The app owner's account always works.
- Node.js 20 or newer. No npm dependencies.

## Install

```sh
git clone https://github.com/Tjabooo/needledrop.git
cd needledrop
cp .env.example .env   # set SPOTIFY_CLIENT_ID (optional) and PORT
npm start              # http://127.0.0.1:8150
```

Put it behind any HTTPS reverse proxy or tunnel for use on other devices: Spotify only accepts `https://` redirect URIs (plus `http://127.0.0.1`).

### Linux (systemd user unit)

Run it from a user unit (`WorkingDirectory=` the clone, `ExecStart=/usr/bin/node server.js`, `Restart=always`), then each run of `scripts/linux/deploy.sh` pulls, runs the tests, restarts the unit and checks `/api/health`. The unit name defaults to `app@needledrop`; set `NEEDLEDROP_UNIT` for another.

### Windows boot task

`scripts/windows/deploy.ps1 -SetupTask` registers a scheduled task that starts the server at boot, then each run of `deploy.ps1` pulls, runs the tests, restarts it and checks `/api/health`.

## Configuration

| Variable | Default | What |
| --- | --- | --- |
| `PORT` | `8150` | HTTP port |
| `HOST` | `127.0.0.1` | Listen address |
| `SPOTIFY_CLIENT_ID` | empty | Default Spotify app for every visitor (each browser can still use its own) |
| `PREVIEW_OFFLINE` | empty | `1` = no Deezer/iTunes lookups, every song gets a short test tone (used by the tests) |

## Adding songs

The built-in library is `public/songs.txt`, one song per line:

```
1986 | Europe | The Final Countdown | hardrock rock swedish
```

Use the **original** release year (not a remaster or compilation). Tags: `rock hardrock metal extreme punk alt indie pop dance soul hiphop country reggae swedish`. `npm test` checks the file for duplicates and unknown tags.

## How it works

- Static page (`public/`) plus a tiny Node server (`server.js`) that serves it and `/config.json`.
- Clips (`preview.js`): `POST /api/preview {a, t}` looks the song up (Deezer, then iTunes, matched with the same rules as Spotify), downloads the 30-second clip into memory (capped at 96 MB) and returns an id; `GET /api/preview/ID` serves it with Range support (iOS needs it). The host broadcasts `{id, playing, pos, at}` with `at` on the server clock (`/api/time`), and every screen seeks to the same spot.
- Rooms (`rooms.js`): an in-memory relay. The host device stays in charge of the game and pushes a trimmed copy (no hidden song, no deck) to the phones over server-sent events; phones post their moves back and the host checks each one against the rules. A host that reconnects after a server restart re-creates its room with the same code and seats. `public/qr.js` draws the join QR code (no dependencies).
- `public/game.js`: the rules as pure functions (placement, challenges, tokens, packs, deck building), shared with the tests.
- `public/spotify.js`: PKCE login (no client secret anywhere), the Web Playback SDK player, playback control and search.
- Library songs are matched to the original Spotify recording when drawn (live versions, remixes, remasters and compilations score lower) and cached in the browser. Songs from Spotify search get their year checked against the earliest release of the same song.
- Everything (players, packs, the running game) lives in the browser's localStorage.

## Tests

```sh
npm test                # rules, library and room relay checks
npm run test:e2e        # plays a silent demo game in headless Chromium (needs chromium)
npm run test:e2e-room   # a host page and a phone page play two turns through a room
```

Open `/?demo` to try the whole flow without Spotify (no sound).

## License

MIT
