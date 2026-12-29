<p align="center"><img src="assets/icon.png" width="128" alt="Ghostwire icon: a ghost drawn from a single cable"></p>
<h1 align="center">Ghostwire</h1>
<p align="center">Peer-to-peer file sharing and torrents, in a cyberdeck.<br>No central server. No accounts. For macOS, Windows and Linux.</p>
<p align="center"><a href="https://timmatheson.github.io/GhostWire/"><b>Website</b></a> &nbsp;·&nbsp; <a href="https://github.com/timmatheson/GhostWire/releases/latest"><b>Download</b></a></p>

![Ghostwire's home screen: a wireframe ghost on a CRT, set in a smoked-plastic case](docs/screenshots/home.webp)

Remember when finding music meant meeting the people who had it? Ghostwire brings that back: search what others share, browse their shelves, talk to them, and keep the files. They're yours, and they play on a tape deck.

## Features

- **Search people directly.** Queries go straight to other users, and you can browse anyone's shared folders.
- **Fast, verified downloads.** Files come from several people at once, resume after interruptions, and every chunk is checked against the file's hash.
- **Torrents.** Magnet links and `.torrent` files, per-file selection, seeding, and creating your own.
- **Free music from day one.** Search netlabel releases and live shows from the [Internet Archive](https://archive.org), even when nobody else is online.
- **A tape deck.** Plays your library on a cassette whose reels wind with the song, beside a live spectrum display.
- **Chat.** Public rooms, private rooms with a key, and direct messages.
- **Sounds.** Key clicks, a boot sequence and more, all synthesized live. No samples.

| | |
|---|---|
| ![Library with a cassette playing](docs/screenshots/library.webp) | ![People view with a live 3D map of connections](docs/screenshots/people.webp) |
| **Library** and the tape deck | **People**, with a live map of your connections |
| ![Atomic Purple shell](docs/screenshots/atomic-purple.webp) | ![Beige Box shell](docs/screenshots/beige-box.webp) |
| The **Atomic Purple** shell | The **Beige Box** shell |

Click the logo for the cracktro.

![Cracktro with copper bars and a sine-wave scroller](docs/screenshots/cracktro.webp)

## Install

Get an installer from the [website](https://timmatheson.github.io/GhostWire/) or the [latest release](https://github.com/timmatheson/GhostWire/releases/latest). The builds aren't signed with a paid certificate, so your system warns you the first time:

- **Mac:** try to open it once, then choose **Open Anyway** in System Settings > Privacy & Security.
- **Windows:** choose **More info**, then **Run anyway**.
- **Linux AppImage:** run `chmod +x Ghostwire-linux.AppImage` first.

## Run from source

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
git clone https://github.com/timmatheson/GhostWire.git
cd GhostWire
npm install
npm start
```

To build an installer for your system, run `npm run dist`. It lands in `release/`.

**Status:** this is v1. It has been tested by hand on an Intel Mac. Reports from Windows, Linux and Apple Silicon are very welcome.

### Shortcuts

| Keys | Action |
|---|---|
| <kbd>Cmd/Ctrl</kbd> + <kbd>1</kbd> to <kbd>6</kbd> | Switch views |
| <kbd>/</kbd> or <kbd>Cmd/Ctrl</kbd> + <kbd>K</kbd> | Search |
| <kbd>Space</kbd> | Play or pause |

You can also drop a `.torrent` file on the window to download it, or a folder to share it.

## Privacy and fair use

- **Encrypted, not anonymous.** Connections between people are encrypted, but anyone you connect to, and anyone in a torrent swarm, can see your IP address.
- **You choose what's shared.** Nothing connects until you finish setup. Hidden files, shortcuts, whole drives and your home folder can't be shared, and others never see where files live on your disk. Sharing your downloads is on by default, and you can turn it off during setup or in Settings.
- **Share what you have the right to share.** Ghostwire is a tool for your own work, freely licensed music, public domain media and anything else you're allowed to pass on. Support the artists you love.

## How it works

| Part | What it does |
|---|---|
| `src/main` | The Electron shell. The interface is sandboxed and reaches the engine only through a fixed set of calls. |
| `src/engine/p2p.js` | Finds people on the public [Hyperswarm](https://github.com/holepunchto/hyperswarm) DHT. Each user is an ed25519 key. Searches reach connected peers and one hop beyond. Room messages are signed and passed along by members. |
| `src/engine/hash.js`, `transfers.js` | A file's address is a hash of its size and its 256 KB chunk hashes, so the same file from different people is one download. Sources that send bad data are dropped. |
| `src/engine/library.js` | Indexes your folders and answers searches. |
| `src/engine/torrents.js` | [WebTorrent](https://webtorrent.io) over TCP, uTP and web seeds. |
| `src/ui` | Preact, CSS, canvas and three.js. `audio.js` synthesizes every sound. |

Finding people relies on Hyperswarm's public bootstrap nodes. For a fully independent network, run your own and pass them to the engine as `bootstrap`.

## Contributing

Issues and pull requests are welcome.

```sh
npm test           # engine tests on a private local network
npm run test:ui    # drives the real app (needs ffmpeg)
```

To run a second copy on the same machine:

```sh
GHOSTWIRE_DATA=/tmp/second GHOSTWIRE_DOWNLOADS=/tmp/second-dl npm start
```

## License

[MIT](LICENSE)
