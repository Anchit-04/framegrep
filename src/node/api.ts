/**
 * Everything framegrep can do, as plain async functions. The CLI and the MCP
 * server are both thin layers over this file, so an agent gets exactly the
 * same results whichever way it calls in.
 */
import { basename, dirname, extname, join, resolve } from 'node:path';
import type { FusedHit, ScreenEvent, ScreenState, Seconds, Utterance } from '../core/types';
import { TextIndex } from '../core/index/textIndex';
import { parseQuery } from '../core/query/parser';
import { evaluate } from '../core/query/evaluate';
import * as ffmpeg from './ffmpeg';
import { clipIdFor, Store, type ClipRecord } from './store';

export type Log = (message: string) => void;

export interface IndexOptions {
  speech?: boolean;
  screen?: boolean;
  log?: Log;
}

export interface IndexReport {
  clip: ClipRecord;
  layers: { speech: LayerStatus; screen: LayerStatus };
  elapsedSec: Seconds;
}

export type LayerStatus = 'indexed' | 'skipped' | 'no-audio' | 'no-video';

/** Probes the video, registers it in the store and builds each requested layer. */
export async function indexVideo(store: Store, videoPath: string, opts: IndexOptions = {}): Promise<IndexReport> {
  const log = opts.log ?? (() => {});
  const t0 = performance.now();
  const path = resolve(videoPath);
  const info = await ffmpeg.probe(path);
  log(`probed ${basename(path)}: ${info.durationSec.toFixed(1)} s, ${info.width ?? '?'}x${info.height ?? '?'}`);

  const previous = (await store.clips()).find((c) => c.path === path);
  const clip: ClipRecord = {
    id: clipIdFor(path),
    path,
    name: basename(path),
    durationSec: info.durationSec,
    width: info.width,
    height: info.height,
    hasAudio: info.hasAudio,
    indexed: previous?.indexed ?? {},
  };
  await store.upsertClip(clip);

  const layers: IndexReport['layers'] = { speech: 'skipped', screen: 'skipped' };
  if (opts.speech !== false) {
    if (info.hasAudio) {
      const { transcribeFile } = await import('./speech'); // loads the model runtime only when needed
      const speech = await transcribeFile(clip.id, path, log);
      await store.saveSpeech(clip.id, speech.utterances);
      clip.indexed.speech = new Date().toISOString();
      await store.upsertClip(clip);
      layers.speech = 'indexed';
    } else {
      layers.speech = 'no-audio';
    }
  }
  if (opts.screen !== false) {
    if (info.width && info.height) {
      const { indexScreen } = await import('./screen');
      const screen = await indexScreen(clip.id, path, { width: info.width, height: info.height, durationSec: info.durationSec }, log);
      await store.saveScreen(clip.id, { states: screen.states, events: screen.events });
      clip.indexed.screen = new Date().toISOString();
      await store.upsertClip(clip);
      layers.screen = 'indexed';
    } else {
      layers.screen = 'no-video';
    }
  }

  return { clip, layers, elapsedSec: (performance.now() - t0) / 1000 };
}

export async function listClips(store: Store): Promise<ClipRecord[]> {
  return store.clips();
}

export interface SearchResult {
  clipId: string;
  clip: string;
  start: Seconds;
  end: Seconds;
  score: number;
  /** One line per supporting hit: signal, time and the text that matched. */
  evidence: Array<{ signal: string; start: Seconds; end: Seconds; matched?: string }>;
}

/** Parses and runs a query over every indexed clip. */
export async function search(store: Store, query: string, limit = 10): Promise<SearchResult[]> {
  const parsed = parseQuery(query);
  if (parsed.kind === 'and' && parsed.children.length === 0) return []; // nothing searchable typed
  const clips = await store.clips();
  const speech = new TextIndex('speech');
  const screen = new TextIndex('screen');
  const appeared = new TextIndex('screen');
  for (const clip of clips) {
    for (const [i, u] of (await store.speech(clip.id)).entries()) {
      speech.add({ id: `${clip.id}#s${i}`, clipId: clip.id, start: u.start, end: u.end, text: u.text, words: u.words });
    }
    const { states, events } = await store.screen(clip.id);
    const stateById = new Map(states.map((s) => [s.id, s]));
    for (const s of states) {
      if (s.text) screen.add({ id: s.id, clipId: clip.id, start: s.start, end: s.end, text: s.text });
    }
    // "appeared:" hits start at the moment the text appeared and last as long as that screen.
    for (const [i, e] of events.entries()) {
      if (e.kind !== 'appeared') continue;
      const end = stateById.get(e.stateId)?.end ?? e.t;
      appeared.add({ id: `${e.stateId}#a${i}`, clipId: clip.id, start: e.t, end, text: e.text });
    }
  }
  const names = new Map(clips.map((c) => [c.id, c.name]));
  return evaluate(parsed, { speech, screen, appeared }, limit).map((f) => toResult(f, names));
}

function toResult(f: FusedHit, names: Map<string, string>): SearchResult {
  return {
    clipId: f.clipId,
    clip: names.get(f.clipId) ?? f.clipId,
    start: round(f.start),
    end: round(f.end),
    score: round(f.score, 4),
    evidence: f.hits.map((h) => ({ signal: h.signal, start: round(h.start), end: round(h.end), matched: h.matched })),
  };
}

/** Utterances overlapping [from, to], or the whole transcript. */
export async function transcript(store: Store, clipRef: string, from?: Seconds, to?: Seconds): Promise<Utterance[]> {
  const clip = await store.clip(clipRef);
  return inRange(await store.speech(clip.id), from, to);
}

/** Screen states overlapping [from, to] with their OCR text. */
export async function screenText(store: Store, clipRef: string, from?: Seconds, to?: Seconds): Promise<AgentState[]> {
  const clip = await store.clip(clipRef);
  return inRange((await store.screen(clip.id)).states, from, to).map(forAgent);
}

/** Every screen state and text event: the "table of contents" of a screen recording. */
/** Most text events returned by one states() call; agents narrow with from/to to see more. */
const MAX_EVENTS = 150;

export interface Timeline {
  /** Every screen state in the range: times only. Use screenText() for what was on screen. */
  states: Array<{ id: string; start: Seconds; end: Seconds; revisitOf?: string; changedFraction?: number }>;
  /** Text that appeared / disappeared in the range, oldest first, at most MAX_EVENTS. */
  events: Array<{ t: Seconds; kind: ScreenEvent['kind']; text: string }>;
  /** Set when events were cut off: how many there were in total. */
  totalEvents?: number;
  note?: string;
}

/**
 * The structure of a screen recording as a compact timeline. Full state text is
 * left out on purpose: on a 14-minute terminal recording it is ~150k tokens.
 */
export async function states(store: Store, clipRef: string, from?: Seconds, to?: Seconds): Promise<Timeline> {
  const clip = await store.clip(clipRef);
  const data = await store.screen(clip.id);
  const events = data.events.filter((e) => (from === undefined || e.t >= from) && (to === undefined || e.t <= to));
  const timeline: Timeline = {
    states: inRange(data.states, from, to).map((s) => ({
      id: s.id,
      start: round(s.start),
      end: round(s.end),
      ...(s.revisitOf ? { revisitOf: s.revisitOf } : {}),
      ...(s.changedFraction ? { changedFraction: s.changedFraction } : {}),
    })),
    events: events.slice(0, MAX_EVENTS).map((e) => ({ t: round(e.t), kind: e.kind, text: e.text })),
  };
  if (events.length > MAX_EVENTS) {
    timeline.totalEvents = events.length;
    timeline.note = `Showing the first ${MAX_EVENTS} of ${events.length} text events; pass from/to for a narrower range, or use search.`;
  }
  return timeline;
}

/** A screen state without the fingerprint (64 hex chars of noise to an agent, and tokens it pays for). */
export type AgentState = Omit<ScreenState, 'dhash'>;

function forAgent({ dhash: _dhash, ...rest }: ScreenState): AgentState {
  return rest;
}

/** Cuts a clip to a new file next to the original (or at `output`). Returns the output path. */
export async function cutClip(store: Store, clipRef: string, start: Seconds, end: Seconds, output?: string): Promise<string> {
  const clip = await store.clip(clipRef);
  const out = resolve(output ?? join(dirname(clip.path), `${basename(clip.path, extname(clip.path))}_${fmtName(start)}-${fmtName(end)}.mp4`));
  await ffmpeg.cut(clip.path, start, end, out);
  return out;
}

function inRange<T extends { start: Seconds; end: Seconds }>(items: T[], from?: Seconds, to?: Seconds): T[] {
  return items.filter((x) => (from === undefined || x.end >= from) && (to === undefined || x.start <= to));
}

function round(x: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}

function fmtName(t: Seconds): string {
  return t.toFixed(2).replace('.', '_');
}

/** "7:42", "1:02:03.5" or "462.5" -> seconds. */
export function parseTime(text: string): Seconds {
  const parts = text.trim().split(':').map(Number);
  if (parts.length === 0 || parts.length > 3 || parts.some((p) => !Number.isFinite(p))) {
    throw new Error(`Not a time: "${text}" (use seconds, m:ss or h:mm:ss)`);
  }
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/** Seconds -> "m:ss.s" for people (JSON output keeps raw seconds). */
export function formatTime(t: Seconds): string {
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = (t % 60).toFixed(1).padStart(4, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
