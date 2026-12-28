# Hypjam Lite

A video editor that Claude can use. It cuts your footage on your own computer while you watch the timeline, and you can grab anything and change it yourself.

There's no account. Your footage stays on your computer, and Claude only gets the frames and words it asks for.

## Try it

You need [Node](https://nodejs.org) 22.18 or newer, [ffmpeg](https://ffmpeg.org/download.html) and Chrome.

```sh
git clone https://github.com/jawadjalal/hypjam-lite
cd hypjam-lite
npm install
npm start
```

That opens an example film, cut from NASA footage. To open your own, give it a folder of clips:

```sh
npm start -- ~/Movies/my-trip
```

## Let Claude edit

Connect it once. Run this inside the hypjam-lite folder:

```sh
claude mcp add --scope user hypjam -- node "$PWD/server/cli.ts" mcp
```

Then open Claude Code anywhere and say what you want:

> Edit the Hypjam project in ~/Movies/my-trip. Pick the best ten shots, cut them to the song, and render it.

What Claude changes shows up in the window as it works. You can keep each change or undo it. You can also drop a note on the picture, and Claude reads it the next time it looks.

Any other agent that speaks MCP works too. The command to give it is `node /path/to/hypjam-lite/server/cli.ts mcp`.

### What Claude can do

| Tool | What it does |
| --- | --- |
| `look` | Reads the project: shots, titles, sounds, your notes, what you changed |
| `see` | Looks at frames of the footage or of the finished film |
| `listen` | Every word with its time, or the beats of a song |
| `cut` | Splits, trims, ripples, rolls, slips and slides |
| `change` | Anything else: titles, keyframes, colour, sounds, transitions, music |
| `tighten` | Takes out pauses and ums |
| `captions` | Writes captions from what is said |
| `undo` | Takes a change back |
| `render` | Makes the MP4 |
| `open` | Opens the window for you |
| `guide` | How to edit well here. It lives in [GUIDE.md](GUIDE.md), so you can teach it your own taste |

## Many videos at once

Every tool takes a folder, so several agents can each edit their own video. To make the MP4s of many folders in one go:

```sh
npm run render -- videos/* --at-once 4
```

Start with a low number. How many fit depends on your graphics card and memory.

## How it works

A project is a folder with your footage in it. `edit.json` says everything the film is, in plain JSON you can read and put in git. `.hypjam/` holds the history and small previews, and you can delete it.

- `core/` has the edit format and all the cutting. It's pure functions and knows nothing about files or screens.
- `src/` is the window, in React and WebGL. The same code draws the preview and the finished film, so they match.
- `server/` runs on your computer: files, listening, rendering and Claude's tools.

```sh
npm test        # the tests
npm run check   # the types
npm run dev     # the window by itself, with changes showing as you save
```

## Good to know

- The first time it listens, it downloads a speech model of about 77 MB. After that it works offline.
- Footage a browser can't play, and anything above 1920 pixels, is copied to a smaller file first. The finished film is at most 1920 pixels on its long side.
- The export runs one frame at a time. On a computer without a graphics card it's slow: our 29 second example took over two minutes.
- `npm install` takes about 500 MB, most of it for the speech model's engine.
- If Chrome isn't found, set `HYPJAM_CHROME` to its path.
- It has been tried on Linux with Chromium. If something breaks on a Mac or on Windows, please open an issue.

## Licence

MIT for the code. The fonts, sounds, example footage and song have their own licences, listed in [THIRD_PARTY.md](THIRD_PARTY.md). The Hypjam name and logo aren't included.

Made by [Hypjam](https://hypjam.com). If you'd rather have your videos made for you, that's what we do.
