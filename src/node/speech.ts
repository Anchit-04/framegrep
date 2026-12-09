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

  let lastPct = -1;
  const result = await transcribeWithWhisper(audio, modelId, 'cpu', (p) => {
    if (p.stage === 'loading-model' && p.total > 0) {
      const pct = Math.floor((100 * p.loaded) / p.total / 10) * 10;
      if (pct !== lastPct) log(`downloading ${p.model}: ${(lastPct = pct)}%`);
    } else if (p.stage === 'transcribing') {
      log(`transcribing with ${p.model} on ${p.device}...`);
    }
  });

  const utterances = groupIntoUtterances(clipId, result.words);
  const elapsedSec = (performance.now() - t0) / 1000;
  log(`${result.words.length} words, ${utterances.length} utterances in ${elapsedSec.toFixed(1)} s (${(audioSec / elapsedSec).toFixed(1)}x real time)`);
  return { utterances, model: result.model, audioSec, elapsedSec };
}
