/**
 * Tunables. Values marked "python-v1" are carried over from config.py and
 * boundary_detector.py in the original Python version (git tag python-v1).
 */
export const config = {
  ingest: {
    /** Frames sampled per second for visual vectors and cut detection (python-v1: 2). */
    frameFps: 2,
    /** Speech models expect 16 kHz mono (python-v1). */
    audioSampleRate: 16_000,
  },

  sound: {
    /** CLAP expects 48 kHz mono, so sound gets its own decode next to speech's 16 kHz. */
    sampleRate: 48_000,
    /** Length of each embedded window. CLAP was trained on 10 s; shorter windows time results more tightly. */
    windowSec: 5,
    /** Step between windows. Half the window, so every moment sits in two windows. */
    hopSec: 2.5,
  },

  /** Speech-aware MDL segmentation (after MDLSeg, arXiv 2503.01201). */
  boundary: {
    /** Segment length limits, enforced inside the DP search (python-v1 values). */
    minSec: 3.0,
    maxSec: 45.0,
    /** A cut within this many frames of a sentence end counts as "at" it (python-v1). */
    matchWindowFrames: 5,
    /** Fraction of a segment's parameter cost refunded when its cut lands at a sentence end. */
    sentenceDiscount: 0.5,
    /** Smallest variance per dimension, so a perfectly still shot doesn't cost -infinity bits. */
    varianceFloor: 1e-4,
  },

  segment: {
    /** Micro segments per meso segment ("chapters") (python-v1). */
    mesoGroupSize: 6,
    /** Consecutive frames this similar (cosine) merge into one run (after DAGC, arXiv 2608.23011). */
    runMergeCosine: 0.95,
    /** Longest run, so one vector never stands for too much footage. */
    runMaxSec: 10,
  },

  /** Relevance curve -> moments (after REZE, arXiv 2608.04480). */
  spans: {
    /** Gaussian smoothing width (sigma), in seconds. */
    smoothSigmaSec: 3,
    /** Shortest moment kept. */
    minSpanSec: 2,
    /** Most moments returned per clip. */
    maxSpans: 10,
  },

  search: {
    /** Candidates taken from the 1-bit vector scan before precise re-ranking. */
    binaryCandidates: 200,
    /** How many results get re-ranked with the precise model. */
    rerankTopK: 20,
    /** Standard reciprocal rank fusion constant. */
    rrfK: 60,
    /** Default window for "A and B at the same moment". */
    joinWindowSec: 3,
    /** Gap at which a joined pair's score halves: score = 0.5 ** (gap / halfLife). */
    joinHalfLifeSec: 3,
    /** Clips that get the precise "fine pass" after the 1-bit scan. */
    fineClips: 20,
    /** Seed for the fixed random rotation applied before 1-bit quantisation. Never change it
     *  once indexes are saved: old codes would no longer match new queries. */
    rotationSeed: 1234,
  },
} as const;

export type Config = typeof config;
export type BoundaryConfig = Config['boundary'];
export type SegmentConfig = Config['segment'];
export type SpanConfig = Config['spans'];
