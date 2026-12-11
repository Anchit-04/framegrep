/**
 * [YOU] Boundaries -> segments, runs and chapters.
 *
 * Segment lengths are already enforced by the MDL search in boundaryDetector.ts,
 * so this file only builds the objects the indexes need.
 *
 * buildSegments():
 *   - Cut points are 0, every boundary t, and durationSec. Each neighbouring pair
 *     is one micro Segment, id `${clipId}#s${n}`.
 *   - keyframeT = time of the frame closest to the segment's mean vector (the
 *     most typical frame; better than the midpoint for OCR and thumbnails).
 *     If a segment has no frames, use its midpoint.
 *   - transcript = text of every utterance that overlaps the segment, joined by spaces.
 *
 * buildRuns()   (after DAGC, arXiv 2608.23011)
 *   - Walk each segment's frames in order; never let a run cross a segment cut.
 *   - A frame joins the current run if its cosine with the run's FIRST frame is
 *     >= runMergeCosine and the run stays <= runMaxSec long. Otherwise it starts a new run.
 *   - A run's vector is the mean of its frames, re-normalised to length 1.
 *   - A run spans from its first frame's t to its last frame's t + 1/fps.
 *
 * groupMeso():
 *   - Every mesoGroupSize consecutive micro segments become one meso segment
 *     ("chapter") spanning them, with their transcripts joined.
 */
import type { Boundary, ClipId, FrameEmbedding, Seconds, Segment, Utterance } from '../types';
import { config, type SegmentConfig } from '../config';
import { notImplemented } from '../notImplemented';

/** A stretch of near-identical frames stored as one vector. */
export interface Run {
  id: string;
  clipId: ClipId;
  start: Seconds;
  end: Seconds;
  vector: Float32Array;
}

export function buildSegments(
  clipId: ClipId,
  durationSec: Seconds,
  boundaries: Boundary[],
  frames: FrameEmbedding[],
  utterances: Utterance[],
): Segment[] {
  notImplemented('buildSegments');
}

export function buildRuns(
  segments: Segment[],
  frames: FrameEmbedding[],
  fps: number = config.ingest.frameFps,
  opts: SegmentConfig = config.segment,
): Run[] {
  notImplemented('buildRuns');
}

export function groupMeso(micro: Segment[], groupSize: number = config.segment.mesoGroupSize): Segment[] {
  notImplemented('groupMeso');
}
