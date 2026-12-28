# Editing in Hypjam Lite

A project is a folder. The footage lies in it, and `edit.json` says what the video is. You change it with tools, never by writing the file yourself while the window is open.

## How to work

1. `look` at the project. Read the person's notes first.
2. Watch the footage: `see` with a source, and `listen` to whatever talks or plays music. Don't cut footage you haven't seen.
3. Decide what the video says and which shot opens it. The best picture goes first.
4. Lay the shots with `change`. Then cut with `cut`, which does the sums and keeps titles and sounds on their moments.
5. `see` the result. Look at every frame for words on faces, cut-off words, black frames and jumps. Mend it, and look again.
6. `render`, and give the person the file.

Small rounds are best. Every change is one step the person can take back, so give each an honest `why`.

## Time

Everything is in whole milliseconds. `in` and `out` of a shot count in its footage. `at` of a title, a sound or a shot on top counts in the finished video. Shots play in the order of the list and have no start time: `look` says where each one lands.

## Commands for `change`

```json
{"do":"add","list":"clips","item":{"id":"wave","source":"beach","in":1200,"out":3400}}
{"do":"add","list":"clips","item":{"id":"start","source":"sky","in":0,"out":900},"after":null}
{"do":"set","at":"clips/wave","values":{"speed":0.5}}
{"do":"set","at":"clips/wave","values":{"speed":null}}
{"do":"move","at":"clips/wave","after":"start"}
{"do":"remove","at":"titles/hello"}
{"do":"set","at":"music","values":{"source":"song","in":12000,"gain_db":-6}}
{"do":"set","at":"canvas","values":{"w":1080,"h":1920}}
```

The lists are `clips`, `over`, `titles`, `sounds` and `transitions`. The settings are `canvas`, `music` and `grade`. A field set to `null` goes away. `after: null` means first, and no `after` means last.

## What things can have

**A shot** (`clips`): `source`, `in`, `out`, `speed`, `keys`, `grade`, `gain_db`. Speed is a number from 0.1 to 8, or a ramp over the shot's footage such as `[[0,1],[0.4,0.3],[1,2]]`. `gain_db: -60` is silent.

**A shot on top** (`over`): the same without sound, plus `at`. It covers the others while they go on talking. Use it for cutaways.

**Keys** move a shot or a title: `{"scale":[[0,1],[2000,1.15,"in-out"]],"x":[[0,0],[600,0.1,"out"]]}`. A key is `[ms after it starts, value, how it gets there]`. There are `x`, `y`, `scale`, `rotate` and `opacity`. `x` and `y` are shares of the picture, so 0.5 is half a screen. Eases are `linear`, `hold`, `in`, `out`, `in-out`, `soft`, `overshoot`, `spring`, or four numbers of a bezier.

**A title** (`titles`): `at`, `ms`, `keys` and `params`:

```json
{"id":"name","at":500,"ms":2200,"params":{"text":"Day one","font":"Anton","size":150,"fill":"#FFFFFF","x":0,"y":0.3,"by":"word","enter":"rise","exit":"fade"}}
```

- Fonts: Bricolage Grotesque, Anton, Archivo, Caveat Brush, Geist, Inter, JetBrains Mono, Lilita One.
- `size` is in pixels of the finished video. `x` and `y` run from -0.5 to 0.5, with 0 in the middle. `width` is the widest a line gets, as a share of the picture. `fit: true` shrinks it to stay on its lines.
- `enter` and `exit` are `fade`, `rise`, `mask`, `pop`, `slam`, `type` or `drop`, or your own: `{"away":{"y":0.05,"opacity":0},"ms":400,"stagger":30,"ease":"out"}`. `by` says what moves together: `all`, `line`, `word`, `letter`.
- `box` puts a plate behind it: `{"fill":"#000000","opacity":0.8,"pad":[24,12],"radius":0.3}`.
- A number that runs: `"text":"{count} km","count":{"from":0,"to":384400,"ms":1500,"commas":true}`.

**A sound** (`sounds`): `sound` from the pack, `at`, `gain_db`. `at` is the moment it lands, not the moment the file starts, so a whoosh placed on a cut hits on the cut.

**A transition** (`transitions`): `transition` from the pack, `after` (the shot before the cut), `ms`.

**Music** (`music`): `source`, `in` (where in the song it starts), `gain_db`, `duck_db` (how far it drops while somebody talks, -9 if left out; it needs `listen` first).

**Colour** (`grade`, on a shot or the whole video): `exposure` -2 to 2, `contrast` 0.5 to 1.5, `highlights`, `shadows`, `temp` and `tint` -100 to 100, `saturation` 0 to 2, and the wheels `lift`, `gamma` and `gain` as one number or three for red, green and blue.

## What makes it good

- Cut on something: a beat, the end of a word, a movement. `listen` on a song gives you the beats.
- Match movement across a cut, and change the size of the shot, or it looks like a mistake.
- One idea at a time on screen. Few words, big, and up long enough to read twice.
- Keep titles off faces, and in the middle 80% of the picture. On upright video leave the bottom fifth free, since the apps put their buttons there.
- Most cuts need no transition. Use one where the place or the time changes.
- Sounds go under the music, usually at -8 to -14 dB.
- Even shot lengths feel like a slideshow. Let the good ones breathe and make the rest short.

## Traps

- A shot can't show footage that isn't there. When `out` is refused, the message says how long the file is.
- Words are heard by a small model. Read the captions and mend names with `change`.
- Undo takes a change back even if others came after it, unless they changed the very same field.
- The person may be editing too. If you're told something changed since you looked, look again.
