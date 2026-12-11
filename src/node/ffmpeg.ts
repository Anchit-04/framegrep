/**
 * Thin wrappers over the ffmpeg / ffprobe binaries on PATH.
 *
 * Everything streams through stdout pipes, so no temp files are written for
 * audio or frames.
 */
import { spawn } from 'node:child_process';
import type { Seconds } from '../core/types';

export interface ProbeResult {
  durationSec: Seconds;
  width?: number;
  height?: number;
  hasAudio: boolean;
}

/** Runs a binary and collects stdout as one Buffer. Rejects with stderr on a non-zero exit. */
export function run(bin: string, args: string[]): Promise<Buffer> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', (e) =>
      reject((e as NodeJS.ErrnoException).code === 'ENOENT' ? new Error(`${bin} not found on PATH`) : e),
    );
    child.on('close', (code) => {
      if (code === 0) resolvePromise(Buffer.concat(out));
      else reject(new Error(`${bin} exited with ${code}: ${Buffer.concat(err).toString().trim().split('\n').slice(-3).join(' | ')}`));
    });
  });
}

export async function probe(path: string): Promise<ProbeResult> {
  const raw = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', path]);
  const info = JSON.parse(raw.toString()) as {
    format?: { duration?: string };
    streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
  };
  const streams = info.streams ?? [];
  const video = streams.find((s) => s.codec_type === 'video');
  return {
    durationSec: Number(info.format?.duration ?? 0),
    width: video?.width,
    height: video?.height,
    hasAudio: streams.some((s) => s.codec_type === 'audio'),
  };
}

/** Decodes the audio track to mono float32 PCM at `sampleRate` (16 kHz for speech models). */
export async function extractAudio(path: string, sampleRate: number): Promise<Float32Array> {
  const pcm = await run('ffmpeg', ['-v', 'error', '-i', path, '-vn', '-ac', '1', '-ar', String(sampleRate), '-f', 'f32le', '-']);
  // Copy into a fresh, aligned buffer: Node's Buffer may sit at an odd offset in a shared pool.
  const samples = new Float32Array(pcm.length / 4);
  new Uint8Array(samples.buffer).set(pcm.subarray(0, samples.length * 4));
  return samples;
}

/**
 * Cuts [start, end) into a new file. Re-encodes so the cut lands on the exact
 * frame rather than the nearest keyframe; that precision is the point of framegrep.
 */
export async function cut(input: string, start: Seconds, end: Seconds, output: string): Promise<void> {
  if (!(end > start)) throw new Error(`cut needs end > start (got ${start} to ${end})`);
  await run('ffmpeg', [
    '-v', 'error', '-y',
    '-ss', start.toFixed(3), '-i', input, '-t', (end - start).toFixed(3),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac',
    '-movflags', '+faststart', output,
  ]);
}
