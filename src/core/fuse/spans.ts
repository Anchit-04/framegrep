/**
 * [YOU] Relevance curve -> moments. Turns "frames similar to the query" into
 * "it happens from 0:42 to 0:51". After REZE (arXiv 2608.04480), which does this
 * with no learned parts and no hand-tuned threshold.
 *
 * Input: one score per second of a clip (curve[t] = relevance of second t),
 * built by the caller from precise run or sound-window similarities.
 *
 * gaussianSmooth(curve, sigma):
 *   - Convolve with a Gaussian of standard deviation sigma (in samples = seconds).
 *     Kernel radius 3 * sigma, weights normalised to sum to 1. At the edges,
 *     renormalise by the weights that fell inside the curve.
 *
 * otsuThreshold(values):
 *   - Otsu's method: try candidate thresholds (e.g. 64 evenly spaced between min
 *     and max); for each, split values into below / above and compute
 *     between-class variance = wBelow * wAbove * (meanBelow - meanAbove)^2.
 *     Return the threshold that maximises it. If all values are equal, return that value.
 *
 * curveToSpans(curve, opts):
 *   1. Smooth with smoothSigmaSec.
 *   2. threshold = otsuThreshold(smoothed).
 *   3. Find maximal runs of seconds where smoothed > threshold.
 *   4. Drop runs shorter than minSpanSec.
 *   5. score = sum over the run of (smoothed[t] - threshold)   ("excess above threshold").
 *   6. Return the best maxSpans, highest score first, as { start, end, score }
 *      with end exclusive (a run covering seconds 42..50 is { start: 42, end: 51 }).
 *
 * bestSpan(curve):
 *   - The single best moment: subtract the curve's mean, then Kadane's
 *     maximum-subarray scan. Return null for an empty curve. Ties: earliest wins.
 */
import type { Seconds } from '../types';
import { config, type SpanConfig } from '../config';
import { notImplemented } from '../notImplemented';

export interface Span {
  start: Seconds;
  end: Seconds;
  score: number;
}

export function gaussianSmooth(curve: Float32Array, sigma: number): Float32Array {
  notImplemented('gaussianSmooth');
}

export function otsuThreshold(values: Float32Array): number {
  notImplemented('otsuThreshold');
}

export function curveToSpans(curve: Float32Array, opts: SpanConfig = config.spans): Span[] {
  notImplemented('curveToSpans');
}

export function bestSpan(curve: Float32Array): Span | null {
  notImplemented('bestSpan');
}
