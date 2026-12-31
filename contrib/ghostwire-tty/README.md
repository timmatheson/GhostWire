# ghostwire-tty

A full-screen terminal client for Ghostwire: search, download, share, browse and chat. It works over SSH and inside `screen` or `tmux`, with no desktop, mouse or audio.

It is only a new interface. All the networking is the app's own `src/engine`, so to other people this looks like any other Ghostwire user.

## Install

Needs Node.js 22 or newer. Ubuntu 24.04's own `nodejs` package is too old. From the top of this repository:

```sh
npm ci --omit=dev --ignore-scripts
node contrib/ghostwire-tty/bin/ghostwire-tty.js
```

`--omit=dev` leaves out Electron and the build tools. To work on the desktop app from the same checkout, run a plain `npm install` afterwards.

The first run asks for a handle and folders to share. Nothing connects before that. Type `/help` for keys and commands, or start it with `--help` for the options.

## Using your desktop app's profile

```sh
node contrib/ghostwire-tty/bin/ghostwire-tty.js --gui-profile
```

This keeps the same ID, friends, rooms and shared folders. Quit the desktop app first, and don't open it until this is closed: two programs on one profile would damage it. This client refuses to start if the desktop app is running, but the desktop app doesn't know to check for this one.

## Sharing without a screen

```sh
node contrib/ghostwire-tty/bin/ghostwire-tty.js --headless --handle ghost --share ~/Music/albums
```

It stops cleanly on SIGTERM, so it works under systemd. After the first run, `--headless` alone is enough.

## Differences from the desktop app

- Doesn't ask your router to open ports unless you pass `--upnp`.
- Doesn't share your downloads unless you say yes.
- Searches go to archive.org only if you open that tab.
- Shows part of each person's ID beside their name, because anyone can use any name.
- Strips terminal control codes from everything other people send.
- Asks before downloading programs.
- Follows links before sharing a folder, so a link can't expose your home folder or a hidden one.
- Shows replies, mentions and pictures as text. It can't send them.
- Leaves out playback, listening parties, playlists, lyrics, Torznab and SoundCloud search, creating torrents, and update checks.

As with the desktop app, people you connect to can see your IP address.

## Tests

```sh
node --test --test-force-exit --test-timeout=45000 contrib/ghostwire-tty/test/*.test.js
```

They run on a private network inside your machine. `npm test` doesn't include them, so run them after changing `src/engine`.
