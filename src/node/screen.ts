/**
 * Screen layer in Node (foxeye-lite):
 *
 *   ffmpeg grey frames -> StateSegmenter -> screen states
 *   -> keyframe of each state at full resolution -> Tesseract OCR
 *   -> text diff between consecutive states -> appeared / disappeared events
 *   -> dHash revisit links
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { createScheduler, createWorker, type Line } from 'tesseract.js';
import type { ClipId, ScreenEvent, ScreenState, Seconds } from '../core/types';
import { config } from '../core/config';
import { findRevisits, StateSegmenter } from '../core/screen/stateSegmenter';
import { diffLines } from '../core/screen/textDiff';
import { greyFrames, workingSize } from './frames';
import { run } from './ffmpeg';
import type { ScreenData } from './store';

export interface ScreenIndexResult extends ScreenData {
  elapsedSec: Seconds;
  segmentSec: Seconds;
  ocrSec: Seconds;
}

export async function indexScreen(
  clipId: ClipId,
  path: string,
  video: { width: number; height: number; durationSec: Seconds },
  log: (message: string) => void,
): Promise<ScreenIndexResult> {
  const t0 = performance.now();
  const opts = config.screen;

  // 1. Segment into states.
  const { width, height } = workingSize(video.width, video.height, opts.workWidth);
  const segmenter = new StateSegmenter(width, height, opts);
  let frames = 0;
  for await (const f of greyFrames(path, width, height, opts.fps)) {
    segmenter.push(f.data, f.t);
    if (++frames % (opts.fps * 60) === 0) log(`segmenting: ${(f.t / 60).toFixed(0)} min`);
  }
  const segmented = segmenter.finish(video.durationSec);
  const revisits = findRevisits(segmented, opts.revisitBits);
  const segmentSec = (performance.now() - t0) / 1000;
  log(`${segmented.length} screen states from ${frames} frames in ${segmentSec.toFixed(1)} s`);

  // 2. OCR each state's keyframe.
  const t1 = performance.now();
  const texts = await ocrKeyframes(path, video.width, segmented.map((s) => s.keyframeT), log);
  const ocrSec = (performance.now() - t1) / 1000;

  const textOf = new Map(segmented.map((s, i) => [s.id, texts[i] ?? '']));
  const states: ScreenState[] = segmented.map((s) => {
    const text = textOf.get(s.id) ?? '';
    // The fingerprint is coarse: a dialog whose status line changed still "looks the same".
    // Only call it a revisit when the text on screen matches too.
    const earlier = revisits.get(s.id);
    const change = earlier === undefined ? undefined : diffLines(textOf.get(earlier) ?? '', text);
    const sameText = change !== undefined && change.appeared.length === 0 && change.disappeared.length === 0;
    return {
      id: s.id,
      clipId,
      start: s.start,
      end: s.end,
      keyframeT: s.keyframeT,
      text,
      changedFraction: s.changedFraction,
      dhash: s.dhash,
      revisitOf: sameText ? earlier : undefined,
    };
  });
  const revisitCount = states.filter((s) => s.revisitOf).length;

  // 3. Text that appeared / disappeared at each state change.
  const events: ScreenEvent[] = [];
  for (let i = 1; i < states.length; i++) {
    const before = states[i - 1]!;
    const after = states[i]!;
    const change = diffLines(before.text, after.text);
    for (const text of change.appeared) events.push({ clipId, t: after.start, kind: 'appeared', text, stateId: after.id });
    for (const text of change.disappeared) events.push({ clipId, t: after.start, kind: 'disappeared', text, stateId: after.id });
  }
  // Everything on the first screen "appeared" at its start.
  const first = states[0];
  if (first) {
    for (const text of diffLines('', first.text).appeared) events.unshift({ clipId, t: first.start, kind: 'appeared', text, stateId: first.id });
  }

  const elapsedSec = (performance.now() - t0) / 1000;
  log(`OCR of ${states.length} keyframes in ${ocrSec.toFixed(1)} s; ${events.length} text events; ${revisitCount} revisits`);
  return { states, events, elapsedSec, segmentSec, ocrSec };
}

/** Grabs each keyframe at full resolution (2x for small videos) and OCRs them in parallel. */
async function ocrKeyframes(path: string, srcWidth: number, times: Seconds[], log: (m: string) => void): Promise<string[]> {
  if (times.length === 0) return [];
  const cachePath = join(homedir(), '.cache', 'framegrep', 'tesseract');
  await mkdir(cachePath, { recursive: true });

  const scheduler = createScheduler();
  const workers = Math.min(config.screen.ocrWorkers, times.length);
  for (let i = 0; i < workers; i++) scheduler.addWorker(await createWorker('eng', 1, { cachePath }));

  // Small text OCRs badly; upscaling helps Tesseract on 720p-and-below recordings.
  const scale = srcWidth < 1600 ? ['-vf', 'scale=iw*2:ih*2:flags=lanczos'] : [];
  let done = 0;
  try {
    return await Promise.all(
      times.map(async (t) => {
        const png = await run('ffmpeg', ['-v', 'error', '-ss', t.toFixed(3), '-i', path, '-frames:v', '1', ...scale, '-f', 'image2pipe', '-c:v', 'png', '-']);
        const { data } = await scheduler.addJob('recognize', png, {}, { text: true, blocks: true });
        if (++done % 10 === 0 || done === times.length) log(`OCR ${done}/${times.length}`);
        return confidentText(data.blocks, data.text);
      }),
    );
  } finally {
    await scheduler.terminate();
  }
}

/** Joins OCR lines above the confidence cut-off; falls back to the plain text when there is no layout. */
function confidentText(blocks: Array<{ paragraphs: Array<{ lines: Line[] }> }> | null, text: string): string {
  if (!blocks) return text.trim();
  const keep: string[] = [];
  for (const block of blocks)
    for (const para of block.paragraphs)
      for (const line of para.lines) if (line.confidence >= config.screen.ocrMinConfidence) keep.push(line.text.trim());
  return keep.filter(Boolean).join('\n');
}
