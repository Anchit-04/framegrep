/**
 * Speech layer in Node: ffmpeg audio -> Whisper (onnxruntime-node, CPU) ->
 * timed words -> utterances. Same model and grouping as the browser worker,
 * so both paths produce identical transcripts.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { env } from '@huggingface/transformers';
import type { ClipId, Seconds, Utterance } from '../core/types';
import { config } from '../core/config';
import { transcribeWithWhisper, WHISPER_BASE } from '../models/asr/whisper';
import { groupIntoUtterances } from '../models/asr/utterances';
import { extractAudio } from './ffmpeg';

// Keep downloaded models in the user's cache, not inside node_modules, so a
// reinstall doesn't download them again.
env.cacheDir = join(homedir(), '.cache', 'framegrep', 'models');

export interface SpeechIndexResult {
  utterances: Utterance[];
  model: string;
  audioSec: Seconds;
  /** Wall-clock time for decoding plus transcription. */
  elapsedSec: Seconds;
}

export async function transcribeFile(
  clipId: ClipId,
  path: string,
  log: (message: string) => void,
  modelId: string = WHISPER_BASE,
): Promise<SpeechIndexResult> {
  const t0 = performance.now();
  const audio = await extractAudio(path, config.ingest.audioSampleRate);
  const audioSec = audio.length / config.ingest.audioSampleRate;
  log(`decoded ${audioSec.toFixed(1)} s of audio`);

  // Whisper invents speech in silence, so don't run it on a silent track at all.
  const rate = config.ingest.audioSampleRate;
  if (peakDb(audio) < SILENT_TRACK_DB) {
    log(`audio is silent (peak below ${SILENT_TRACK_DB} dBFS): no speech to index`);
    return { utterances: [], model: modelId, audioSec, elapsedSec: (performance.now() - t0) / 1000 };
  }

  let lastPct = -1;
  const result = await transcribeWithWhisper(audio, modelId, 'cpu', (p) => {
    if (p.stage === 'loading-model' && p.total > 0) {
      const pct = Math.floor((100 * p.loaded) / p.total / 10) * 10;
      if (pct !== lastPct) log(`downloading ${p.model}: ${(lastPct = pct)}%`);
    } else if (p.stage === 'transcribing') {
      log(`transcribing with ${p.model} on ${p.device}...`);
    }
  });

  const all = groupIntoUtterances(clipId, result.words);
  const utterances = dropHallucinations(all, audio, rate);
  if (utterances.length < all.length) log(`dropped ${all.length - utterances.length} of ${all.length} utterances as likely hallucinations (quiet audio or repeated text)`);
  const elapsedSec = (performance.now() - t0) / 1000;
  log(`${result.words.length} words, ${utterances.length} utterances in ${elapsedSec.toFixed(1)} s (${(audioSec / elapsedSec).toFixed(1)}x real time)`);
  return { utterances, model: result.model, audioSec, elapsedSec };
}

/** A track whose loudest sample is below this is treated as silent (-60 dBFS is about 0.1% of full scale). */
const SILENT_TRACK_DB = -60;
/** An utterance whose audio is quieter than this on average (RMS) is not speech. Speech sits around -35 to -15 dBFS. */
const QUIET_UTTERANCE_DB = -45;

/**
 * Whisper's typical failures on silence and noise:
 *   - text over audio that is too quiet to contain speech;
 *   - loops inside one utterance ("a little bit of a little bit of ...");
 *   - the same sentence over and over across the video.
 */
function dropHallucinations(utterances: Utterance[], audio: Float32Array, rate: number): Utterance[] {
  const counts = new Map<string, number>();
  for (const u of utterances) counts.set(key(u.text), (counts.get(key(u.text)) ?? 0) + 1);

  return utterances.filter((u) => {
    if (rmsDb(audio, Math.floor(u.start * rate), Math.ceil(u.end * rate)) < QUIET_UTTERANCE_DB) return false;
    const words = key(u.text).split(' ').filter(Boolean);
    if (words.length >= 8 && new Set(words).size / words.length < 0.5) return false;
    if (words.length >= 3 && (counts.get(key(u.text)) ?? 0) >= 3) return false;
    return true;
  });
}

function key(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, '').replace(/\s+/g, ' ').trim();
}

function peakDb(samples: Float32Array): number {
  let peak = 0;
  for (const x of samples) peak = Math.max(peak, Math.abs(x));
  return 20 * Math.log10(peak + 1e-12);
}

function rmsDb(samples: Float32Array, from: number, to: number): number {
  const a = Math.max(0, from);
  const b = Math.min(samples.length, Math.max(to, a + 1));
  let sum = 0;
  for (let i = a; i < b; i++) sum += samples[i]! * samples[i]!;
  return 10 * Math.log10(sum / Math.max(1, b - a) + 1e-12);
}
