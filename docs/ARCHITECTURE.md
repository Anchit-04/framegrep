# Architecture

framegrep answers one question fast and precisely: *where in this footage does
X happen?* It splits that into signals that can each be indexed cheaply on the
user's own machine, then recombines them by time.

## Overview

```
video file
    │  ffprobe, ffmpeg (decode once, small grey frames / 16 kHz audio)
    ▼
┌──────────────── index (once per video) ─────────────────┐
│ screen layer                     speech layer             │
│  tile diff -> screen states       Whisper -> timed words   │
│  OCR per state                    -> utterances            │
│  text diff -> appeared /                                  │
│  disappeared events, revisits                             │
└──────────────┬───────────────────────────┬──────────────┘
               ▼                           ▼
   .framegrep/clips/<id>/screen.json   speech.json        (plain JSON)
               │
               ▼  (every search: indexes rebuilt in memory, milliseconds)
 query → parser → text indexes (speech, screen, appeared) → time join → results
               │
               ▼
        CLI  /  MCP tools  →  cut (ffmpeg, frame-accurate)
```

## The pieces

**Screen layer** (`core/screen/stateSegmenter.ts`, `core/screen/textDiff.ts`,
`node/screen.ts`). Frames are sampled at 4 fps, 640 px wide, in grey, and cut
into 16 px tiles. A tile changed if its mean difference is high or enough of
its pixels changed sharply, so one new character counts. Up to two moving
tiles still count as "still" (cursor, caret). A new screen state begins when
the screen differs from the current state and has held still for 0.3 s; its
start is backdated to the first frame of the change, so cuts land on the moment
it happened. States under 0.75 s are absorbed (typing). Each state's last stable
frame is OCR'd at full resolution with Tesseract. Consecutive states' OCR lines
are diffed (lines count as the same at 60% word overlap, since OCR misreads) to
give appeared / disappeared events. A 256-bit dHash per state spots revisits of
an earlier screen, confirmed by matching text.

**Speech layer** (`node/speech.ts`, `models/asr/`). ffmpeg decodes 16 kHz mono;
silent tracks are skipped. Whisper base gives words with their own times, which
are grouped into utterances; repeated or quiet-audio utterances are dropped as
likely hallucinations.

**Store** (`node/store.ts`). A `.framegrep/` folder of plain JSON:
`manifest.json` lists the clips, and each clip has `screen.json` and
`speech.json`. Writes go to a temp file and are renamed, so a crash never
leaves half a file.

**Search** (`core/query/`, `core/index/textIndex.ts`, `core/fuse/timeJoin.ts`).
The parser turns a query into a tree (OR, AND, NEAR, NOT, terms) and never
throws. Each field searches its own inverted index with BM25 ranking and phrase
matching; speech hits narrow to the exact words. The time join combines hits
by when they happen: pairs within a window score `0.5 ** (gap / halfLife)`
times their combined score, and NOT drops results with a nearby hit.

**API** (`node/api.ts`). Every operation as a plain async function. The CLI
(`cli/main.ts`) and the MCP server (`mcp/server.ts`) are thin layers over it, so
a person and an agent always get the same answers. Agent replies are kept small:
`states` returns times and text events (at most 150 per call); full OCR text
comes from `screen_text` for a range.

**Indexes, not a vector database.** Each signal gets the structure that suits
it: words go into inverted indexes, and only things that can't be spelled
(pictures, sounds, meaning) will become vectors, stored as flat binary files
next to the JSON. One rule ties them together: every index returns `Hit`s with
a clip id and a time span. That shared shape is what lets results from
different signals be joined.

**No learned gate.** python-v1 mixed appearance and motion into one vector with
an untrained gate, and one blended vector can't say which signal matched or
answer "said X while Y was on screen". framegrep fuses late: each index answers
on its own, and the query decides how they combine.

## Code boundaries

| Layer | Rule |
|---|---|
| `src/core` | Pure functions over the types in `core/types.ts`. No I/O, no models, no async. Tested with Vitest. |
| `src/node` | All I/O: ffmpeg, OCR, models, the store. |
| `src/models` | One interface per job; implementations swappable per hardware profile. |
| `src/cli`, `src/mcp` | Argument parsing and tool definitions only; behaviour lives in `node/api.ts`. |

## Next: camera footage

Screen states rely on a screen that holds still and on text; camera footage has
neither, so it gets its own route next to the screen layer:

1. **Footage type** from a keyframe skim, choosing the screen or shot route.
2. **Shots** from the same tile diff with a different rule (most tiles change
   between frames = cut; drift from the shot's reference frame = dissolve), plus
   per-second motion, shake, sharpness and brightness.
3. **Hardware profiles** in Node (`models/profiles.ts`: lite, standard, max)
   choosing model sizes and GPU use.
4. **Visual vectors** per shot (MobileCLIP2), searched by a 1-bit scan
   (`core/index/binaryIndex.ts`, `rotation.ts`) and re-ranked with full vectors,
   then smoothed into time spans (`core/fuse/spans.ts`) and merged with other
   signals by rank (`core/fuse/rrf.ts`).
5. **Captions** per shot (Florence-2) into the existing text index.
6. **Sounds** (CLAP) over overlapping 5 s windows.
7. **Agent workflow**: background `index`, `shots`, `look` (one contact sheet),
   `assemble` with timeline export; speech-aware chapters from
   `core/segment/boundaryDetector.ts`.

The stubs named above carry written specs and are filled in as each step lands.
