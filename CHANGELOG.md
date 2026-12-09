# Changelog

All notable changes to this project are listed here ([Keep a Changelog](https://keepachangelog.com), [SemVer](https://semver.org)).

## [Unreleased]

- Fixed: a request with a malformed URL (`//`, a broken `%` escape) stopped the server and dropped every room; it gets a 400 now.
- Fixed: restoring a room after a restart skipped the room limits (anyone could fill the server with rooms); a restore that makes a room counts like a new one.
- Fixed: an event stream that stopped reading is dropped instead of buffered without limit, and nothing is written to a stream that already ended.
- `scripts/linux/deploy.sh` for hosts that run it as a systemd user unit.
- Share the sound: the host can share the tab's sound with the room, so everyone hears full songs. Needs Chrome or Edge on the host; listeners need nothing.
- Clips on every screen: 30-second previews (Deezer, iTunes fallback) play on every phone and computer in a room at once, synced to the server clock. No Spotify needed. Each screen has its own sound switch.
- Push your luck (optional rule): after a right card, stop and keep this turn's cards, or keep drawing and risk them all.
- Clearer reveals: the card turns over before the verdict, a steal gets a "Stolen!" banner, a stamp, a flash and the thief's timeline, score chips show +1 / −n, and a "last song" recap sits on the next screen. Room games pause on "Up next" until the next player starts their song.
- Calmer turn screen: shorter text, skip/buy in a smaller second row, wider gaps while placing.
- A player who leaves the room mid-game is taken out of the running game (before, the host had to play their turns).
- End game button; a finished game is cleared when you leave it, so people joining later land in the lobby, not the old game.

- Game modes: Year auction (everyone guesses a year, closest gets the card), Intro sprint (buzz in on growing clips, faster = more tokens, wrong = out for that song) and a Generation war switch (teams by birth year, each gets the other generation's songs).
- Rooms: play with everyone on their own phone. The host opens a room (QR code + four-letter code), players join from their phones and play their own turns and challenges; the host device runs the game, the music and the settings.
- Swedish/English switch, house rule "right spot + named = go again", player order, about 440 more non-rock songs.

## [0.1.0] - 2026-11-22

- First release.
