/**
 * [YOU] Speech-aware MDL segmentation. Replaces the python-v1 threshold port.
 * Method: MDLSeg (Mahon & Lapata, arXiv 2503.01201), plus our sentence-end discount.
 *
 * Idea: choose the cuts that make the clip cheapest to describe. Each segment's
 * frame vectors are described by one Gaussian fitted to that segment (a mean and a
 * variance per dimension, i.e. "diagonal covariance"). Similar frames are cheap
 * under their own Gaussian; lumping two different scenes together is expensive;
 * many tiny segments are expensive because each one pays for its own parameters.
 * The number of segments falls out of the maths: no thresholds.
 *
 * Cost of segment [i, j) with n = j - i frames, dim D:
 *   dataBits  = (n / 2) * sum over dims d of log2(2*pi*e * var_d)
 *               where var_d = max(varianceFloor, E[x_d^2] - E[x_d]^2) over the segment
 *   paramBits = (2 * D / 2) * log2(n)      (two parameters per dim, each costing ½·log2 n)
 *   cost      = dataBits + paramBits
 *   If frame j (the cut at the END of the segment) is within matchWindowFrames of
 *   a sentence end, subtract sentenceDiscount * paramBits.
 *   The clip's last segment ends at the clip end and gets no discount.
 *
 * Search (dynamic programming over frame positions 0..N):
 *   best[0] = 0
 *   best[j] = min over i of best[i] + cost(i, j),
 *             for i with minFrames <= j - i <= maxFrames
 *   from[j] = the i that achieved it. Backtrack from[N] to read the cuts.
 *   minFrames = round(minSec * fps), maxFrames = round(maxSec * fps).
 *   If the clip is shorter than minSec, return no boundaries (one segment).
 *   If no valid split exists for some j, best[j] stays Infinity.
 *
 * Speed: keep prefix sums S[j][d] = sum of x_d over frames < j, and Q[j][d] for
 * x_d^2, as flat Float64Arrays of size (N + 1) * D. Then any segment's mean and
 * variance is two subtractions per dimension, and the whole search is
 * O(N * maxFrames * D): about 55M steps for 10 minutes at 2 fps. Fine.
 *
 * Output: one Boundary per internal cut (not 0, not the end), sorted by time:
 *   t          = time of the first frame of the new segment
 *   frameIndex = that frame's index
 *   source     = 'both'       if within matchWindowFrames of a sentence end AND the
 *                             cosine distance between the frames either side is
 *                             above the clip's median frame-to-frame distance
 *                'transcript' if only near a sentence end
 *                'visual'     otherwise
 *   confidence = 0..1, your choice (e.g. how much cutting here saved vs not cutting)
 *
 * Sentence ends: utterances whose text ends in . ! or ? ; use utterance.end.
 * Frames arrive for one clip, sorted by time, L2-normalised, at config.ingest.frameFps.
 */
import type { Boundary, FrameEmbedding, Utterance } from '../types';
import { config, type BoundaryConfig } from '../config';
import { notImplemented } from '../notImplemented';

export function detectBoundaries(
  frames: FrameEmbedding[],
  utterances: Utterance[],
  fps: number = config.ingest.frameFps,
  opts: BoundaryConfig = config.boundary,
): Boundary[] {
  notImplemented('detectBoundaries');
}

/** Bits to encode frames [i, j) under their own Gaussian, before any discount. Exported for testing. */
export function segmentCost(prefixSum: Float64Array, prefixSq: Float64Array, dim: number, i: number, j: number, varianceFloor: number): number {
  notImplemented('segmentCost');
}
