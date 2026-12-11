/**
 * Streams a video as small grey frames, straight from ffmpeg's stdout.
 *
 * ffmpeg resamples to a constant `fps` (so frame i is at i / fps even when the
 * recording has a variable frame rate), scales to the working size and
 * converts to 8-bit grey: one byte per pixel, width * height bytes per frame.
 */
import { spawn } from 'node:child_process';
import type { Seconds } from '../core/types';

export interface GreyFrame {
  data: Uint8Array;
  t: Seconds;
}

/** Working size for a video: `workWidth` wide, aspect kept, height rounded to an even number. */
export function workingSize(srcWidth: number, srcHeight: number, workWidth: number): { width: number; height: number } {
  const width = Math.min(workWidth, srcWidth) & ~1;
  const height = Math.max(2, Math.round((srcHeight * width) / srcWidth / 2) * 2);
  return { width, height };
}

export async function* greyFrames(path: string, width: number, height: number, fps: number): AsyncGenerator<GreyFrame> {
  const child = spawn(
    'ffmpeg',
    ['-v', 'error', '-i', path, '-an', '-vf', `fps=${fps},scale=${width}:${height}:flags=area,format=gray`, '-f', 'rawvideo', '-'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const stderr: Buffer[] = [];
  child.stderr.on('data', (c: Buffer) => stderr.push(c));
  const exited = new Promise<number | null>((resolve) => child.on('close', resolve));

  const frameBytes = width * height;
  let pending: Buffer = Buffer.alloc(0);
  let index = 0;
  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      while (pending.length >= frameBytes) {
        // Copy out one frame: the consumer may keep it, and `pending` gets reused.
        yield { data: new Uint8Array(pending.subarray(0, frameBytes)), t: index / fps };
        pending = pending.subarray(frameBytes);
        index++;
      }
    }
  } finally {
    if (child.exitCode === null) child.kill();
  }
  const code = await exited;
  if (code !== 0 && code !== null) {
    throw new Error(`ffmpeg frame decode failed (${code}): ${Buffer.concat(stderr).toString().trim().split('\n').slice(-2).join(' | ')}`);
  }
}
