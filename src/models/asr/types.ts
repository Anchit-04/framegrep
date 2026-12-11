import type { Seconds, Utterance, Word } from '../../core/types';

/** Where a model runs. Today the CLI uses 'cpu' (onnxruntime-node); GPU devices come with the hardware check. */
export type InferenceDevice = 'webgpu' | 'wasm' | 'cpu';

/** Progress reported back to the caller while a clip is being transcribed. */
export type SpeechProgress =
  | { stage: 'loading-model'; model: string; loaded: number; total: number }
  | { stage: 'transcribing'; model: string; device: InferenceDevice };

/** Raw output of a speech model: timed words, before grouping into utterances. */
export interface WordTranscript {
  words: Word[];
  model: string;
  device: InferenceDevice;
}

/** Speech result for one clip. */
export interface SpeechResult {
  utterances: Utterance[];
  model: string;
  device: InferenceDevice;
  audioSec: Seconds;
  /** Wall-clock time spent transcribing, excluding the first model download. */
  elapsedSec: Seconds;
}
