<p align="center"><img src="assets/icon.png" width="128" alt="Ghostwire icon: a ghost drawn from a single cable"></p>
<h1 align="center">Ghostwire</h1>
<p align="center">Peer-to-peer file sharing and torrent search, run by a ghost with a wire.<br>No central server. No accounts. For macOS, Windows and Linux.</p>
<p align="center"><a href="https://timmatheson.github.io/GhostWire/"><b>Website</b></a> &nbsp;·&nbsp; <a href="https://github.com/timmatheson/GhostWire/releases/latest"><b>Download</b></a></p>

![Ghostwire's home screen: a hologram ghost in headphones, wired into the people online](docs/screenshots/home.webp)

Remember when finding music meant meeting the people who had it? Ghostwire brings that back: search what others share, browse their shelves, talk to them, and keep the files. They're yours, and they play on a tape deck.

## Features

- **Search people directly.** Queries go straight to other users, and you can browse anyone's shared folders.
- **Fast, verified downloads.** Files come from several people at once, resume after interruptions, and every chunk is checked against the file's hash.
- **Torrent search with your own sources.** Add any [Torznab](https://torznab.github.io/spec-1.3-draft/) feed, such as [Jackett](https://github.com/Jackett/Jackett) or [Prowlarr](https://github.com/Prowlarr/Prowlarr), and every search checks them all. None are built in.
- **A full torrent client.** Magnet links and `.torrent` files, per-file selection, seeding, and creating your own.
- **Free things from day one.** Search music, films, books, images and software in free collections on the [Internet Archive](https://archive.org), even when nobody else is online.
- **You decide what's shared.** Share a folder, hold back any single file in it, and choose whether torrents keep uploading when they finish.
- **SoundCloud search.** Find tracks with your own API key and open them on SoundCloud. Its rules don't let other apps save tracks, so Ghostwire doesn't.
- **A tape deck.** Plays your library on a cassette whose reels wind with the song, beside a live spectrum display.
- **Likes and playlists.** Like any file, from the library or the deck, and put songs and videos in the order you want them. Both stay on your computer.
- **Album art and lyrics.** Covers show beside your songs. Lyrics scroll with the music, from an `.lrc` file beside a song or from inside it. If there are none, one click asks [LRCLIB](https://lrclib.net).
- **Videos.** Press play on someone's song or video to watch it straight from them, without downloading it first. It keeps playing in a corner while you do other things. MP4, WebM, MKV and MOV open; how they're encoded decides whether the picture plays. Until a picture arrives, you get the Indian-head test card.
- **Listening parties.** Open a room, press **Start a listening party** on the deck, and everyone who tunes in hears your tape at the same moment. Play a video and it's a watch party, with the chat underneath. It plays on while you use the rest of the app.
- **Chat.** Public rooms, private rooms with a key, and direct messages, with replies, @mentions, emoji, links and pictures. Location and camera details are removed from photos you send, and pictures from people who aren't your friends stay hidden until you click.
- **A ghost with moods.** His wire plugs into whatever is moving, he wears headphones when music plays, and he has opinions about a free internet.
- **Sounds.** Button clicks, a boot sequence and more, all synthesized live. No samples.

| | |
|---|---|
| ![Torrent search results from a source the user added](docs/screenshots/torrents.webp) | ![Transfers, with the ghost's wire plugged into a torrent](docs/screenshots/transfers.webp) |
| **Torrent search** across your sources | **Transfers**, wired to the ghost |
| ![Library with a cassette playing](docs/screenshots/library.webp) | ![People view with a live 3D map of connections](docs/screenshots/people.webp) |
| **Library** and the tape deck | **People**, with a live map of your connections |
| ![Atomic Purple shell](docs/screenshots/atomic-purple.webp) | ![Beige Box shell](docs/screenshots/beige-box.webp) |
| The **Atomic Purple** shell | The **Beige Box** shell |
| ![A listening party in a chat room, with two tape decks in sync](docs/screenshots/party.webp) | |
| **Listening party**, tuned in to someone's deck | |

The hologram is the default look. There are eight more shells in Settings: the original **Black Ice**, **Atomic Purple**, **Beige Box**, **Pea Soup**, **Splashproof**, **Dead Mall**, **Eyestrain** and **Zine**.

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

**Status:** young. Every release is opened automatically on Windows, Linux and both kinds of Mac, but it has been used by hand only on an Intel Mac. Torrent and SoundCloud search have automated tests against stand-in servers, but little use with real ones yet. Reports from Windows, Linux and Apple Silicon are very welcome.

### Shortcuts

| Keys | Action |
|---|---|
| <kbd>Cmd/Ctrl</kbd> + <kbd>1</kbd> to <kbd>6</kbd> | Switch views |
| <kbd>/</kbd> or <kbd>Cmd/Ctrl</kbd> + <kbd>K</kbd> | Search |
| <kbd>Space</kbd> | Play or pause |

You can also drop a `.torrent` file on the window to download it, or a folder to share it.

### Add a torrent source

1. Install [Jackett](https://github.com/Jackett/Jackett) or [Prowlarr](https://github.com/Prowlarr/Prowlarr) and pick your sites there, or use a site that offers its own Torznab feed.
2. In Ghostwire, open **Search > Torrents** and choose **Add a torrent source**.
3. Paste the Torznab address and API key. The key stays on your computer.

## Privacy and fair use

- **Encrypted, not anonymous.** Connections between people are encrypted, but anyone you connect to, and anyone in a torrent swarm, can see your IP address.
- **You choose what's shared.** Nothing connects until you finish setup. Hidden files, shortcuts, whole drives and your home folder can't be shared, and others never see where files live on your disk. Sharing your downloads is on by default, and you can turn it off during setup or in Settings. You can also stop sharing any single file from your library.
- **Where searches go.** To the people you're connected to, archive.org, and any torrent sources or SoundCloud key you add.
- **Lyrics.** Looking up lyrics online tells lrclib.net the song's name, artist, album and length, and shows it your IP address. It only happens when you click, unless you turn on automatic lookups in Settings.
- **Update checks.** Twice a day the app asks GitHub whether there's a new version, which shows GitHub your IP address. You can turn that off on the Updates page. Nothing installs until you press the button.
- **Share what you have the right to share.** Ghostwire is a tool for your own work, freely licensed music, public domain media and anything else you're allowed to pass on. Support the artists you love.

## How it works

| Part | What it does |
|---|---|
| `src/shell` | Picks which version runs: the installed one, or a newer one from the update button. Updates are signed, and one that doesn't open is undone. Changes here, to Electron or to a dependency need a new installer. |
| `src/main` | The Electron shell. The interface is sandboxed and reaches the engine only through a fixed set of calls. |
| `src/engine/p2p.js` | Finds people on the public [Hyperswarm](https://github.com/holepunchto/hyperswarm) DHT. Each user is an ed25519 key. Searches reach connected peers and one hop beyond. Room messages are signed and passed along by members. |
| `src/engine/hash.js`, `transfers.js` | A file's address is a hash of its size and its 256 KB chunk hashes, so the same file from different people is one download. Sources that send bad data are dropped. |
| `src/engine/party.js` | Listening parties. The host signs what their deck is doing; listeners fetch the song, measure the gap between the two clocks, and nudge playback to match. Party songs are kept out of your downloads and aren't shared on. |
| `src/engine/streams.js` | Plays a file while it arrives. The part being played is fetched first, and checked like any download. Streams go in a folder that is emptied at the next start. |
| `src/engine/shelf.js`, `lyrics.js` | Likes, playlists and lyrics. |
| `src/engine/pictures.js` | Pictures in chat. Only the sender hands one out, and only to the person or room it was sent to. |
| `src/engine/library.js` | Indexes your folders and answers searches. |
| `src/engine/torrents.js` | [WebTorrent](https://webtorrent.io) over TCP, uTP and web seeds. |
| `src/engine/torznab.js`, `soundcloud.js`, `archive.js` | Search beyond the network. API keys stay in the engine and never reach the interface. |
| `src/ui` | Preact, CSS, canvas and three.js. `holo.js` draws the ghost, here and on the website. `audio.js` synthesizes every sound. |

Finding people relies on Hyperswarm's public bootstrap nodes. For a fully independent network, run your own and pass them to the engine as `bootstrap`.

## Contributing

Issues and pull requests are welcome.

```sh
npm test           # engine tests on a private local network
npm run test:ui    # drives the real app (needs ffmpeg). Add -- --walk --part=chat, media or looks for one part
```

### Releasing

Installers for every system are built on a Mac, not on GitHub:

1. Raise the version in `package.json`, commit, and push to `main`.
2. Run `npm run release`. It tests, builds all five installers, opens the Mac one, and uploads a draft release. It needs the [GitHub CLI](https://cli.github.com). Add `-- --build-only` to stop before uploading.
3. GitHub then opens the installers on Windows, Linux and both kinds of Mac (`check-release`). When you're happy, publish the draft.

To run a second copy on the same machine:

```sh
GHOSTWIRE_DATA=/tmp/second GHOSTWIRE_DOWNLOADS=/tmp/second-dl npm start
```

## License

[MIT](LICENSE)
