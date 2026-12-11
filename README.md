# framegrep

**grep for your footage.** framegrep indexes a video once, on your own machine,
and turns it into text that you or an AI agent can search: what was said, what
was on screen, and the exact moment it changed. Then it cuts the moment you
found, frame-accurately.

It runs as a command-line tool and as an MCP server, so coding agents (Claude
Code, Codex, Cursor and others) can search footage instead of scrubbing through
screenshots.

```
appeared:"Export complete"            the moment that text appeared on screen
say:"launch" screen:pricing           said "launch" while the pricing page was on screen
appeared:deploy -say:deploy           a deploy happened on screen without being mentioned
say:"thank you" NEAR/10 screen:logo   within 10 seconds of each other
```

## Why

Text is searchable by default; video isn't. An agent that edits video without
help extracts screenshots, looks at them, guesses, and repeats, in every
revision round. framegrep does the looking once, locally, with no AI tokens,
and leaves behind a timeline the agent can query in milliseconds.

First measurement: the same agent (Claude Code, Opus 5.5) cutting one
permission prompt out of a 14-minute screen recording took 532 s and $0.64
without framegrep, and 53 s and $0.47 with it, both within 0.07 s of the
hand-marked answer. Indexing took 6:31, once. One run per side; see
[`eval/README.md`](eval/README.md).

## What it indexes today

- **Screen recordings** (foxeye-lite): the video is split into *screen states*
  wherever the screen changes and settles (a tile diff that ignores cursors and
  typing noise). Each state is read with OCR, and the text that appeared or
  disappeared at every change is recorded with its exact time.
- **Speech**: Whisper base, with a start and end time for every word. Silent
  tracks are skipped and likely hallucinations dropped.

Camera footage (shots, visual search with `shows:`, sound search with
`sounds:`, captions) is next; see the [roadmap](#roadmap).

## Getting started

Requires Node 22+ and `ffmpeg` / `ffprobe` on PATH.

```bash
npm install
npm run framegrep -- index demo.mp4                       # builds .framegrep/ next to you
npm run framegrep -- search 'appeared:"Export complete"'
npm run framegrep -- states demo --from 7:30 --to 8:00
npm run framegrep -- cut demo 7:42 7:51 -o export.mp4
```

All commands: `index`, `search`, `transcript`, `screen`, `states`, `cut`,
`clips`, `mcp`. Add `--json` for machine-readable output and `--store <dir>` to
pick where the index lives.

### As an agent tool (MCP)

```bash
claude mcp add framegrep -- node /path/to/framegrep/bin/framegrep.mjs mcp --store /path/to/footage
```

Tools: `list_clips`, `search`, `transcript`, `screen_text`, `states`, `cut`.
Replies are sized for an agent's context: `states` gives a timeline first, and
full screen text comes only for a range the agent asks for.

## Query language

| Write | Means |
|---|---|
| `word`, `"exact phrase"` | spoken or on screen |
| `say:word` | spoken |
| `screen:word` | visible on screen |
| `appeared:word` | the moment it appeared on screen |
| `a b` | both, at the same moment |
| `a OR b` | either |
| `-say:x` or `NOT say:x` | drop moments where x is near |
| `a NEAR/10 b` | within 10 seconds of each other |
| `( ... )` | grouping |

## Development

```bash
npm run typecheck
npm test
```

## Project layout

```
bin/         framegrep entry point (runs the TypeScript through tsx, no build step)
src/
  core/      pure TypeScript: screen segmenter, text diff, indexes, query parser, fusion
  node/      plumbing: ffmpeg, OCR, speech, the .framegrep/ store, the shared API
  cli/       the framegrep command
  mcp/       MCP server: the same operations as agent tools
  models/    speech model wrapper and the model plan per hardware profile
eval/        with / without framegrep comparison kit
tests/       shared fixtures
docs/        architecture
```

## Roadmap

| | Milestone | |
|---|---|---|
| ✅ | Speech search with word timings | `say:"launch"` lands on the word |
| ✅ | Screen recordings: states, OCR, text events | `appeared:"Export complete"` |
| ✅ | Query language and time join | `say:launch screen:pricing` |
| ✅ | CLI and MCP server | agents search and cut |
| | Shots and per-second quality (motion, shake, sharpness) | camera footage gets a table of contents |
| | Hardware profiles and GPU in Node | bigger models on stronger machines |
| | Visual search | `shows:"person holding a phone"` |
| | Captions per shot | search what's shown with plain words |
| | Sound search | `sounds:applause` |
| | Background indexing, `look`, `assemble` | agent starts while indexing runs; timeline export |

## History

framegrep started as a Python "video RAG" engine (VideoMAE + AST + CLIP,
Qdrant), preserved at the tag [`python-v1`](../../tree/python-v1). A browser
app (React, WebGPU, in-browser Whisper) is preserved at
[`browser-v1`](../../tree/browser-v1).
