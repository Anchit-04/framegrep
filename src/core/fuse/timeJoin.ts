/**
 * [YOU] Combining hits by time: "said X while Y was on screen". Milestone M4.
 *
 * gap(x, y): 0 if the spans overlap, else the seconds between them.
 *
 * joinWithin():
 *   - Pair results from `a` and `b` on the same clip with gap <= windowSec.
 *   - Each pair becomes one FusedHit spanning both (min start, max end), carrying
 *     all the underlying Hits of both sides (a plain Hit counts as [itself]).
 *   - Pair score = 0.5 ** (gap / halfLifeSec): same moment = 1, one half-life apart = 0.5.
 *     (Exponential time decay, after arXiv 2512.12935.)
 *   - Merge results that overlap each other, keeping the highest score, so one
 *     moment isn't returned twice.
 *   - Group by clip, sort each side by start, and sweep, rather than comparing
 *     every pair: once b's start is past a's end + windowSec, stop looking.
 *   - Output sorted by score, highest first.
 *
 * excludeWithin():
 *   - Drop results that have any `b` hit on the same clip with gap <= windowSec (for NOT).
 */
import type { FusedHit, Hit, Seconds } from '../types';
import { config } from '../config';
import { notImplemented } from '../notImplemented';

export function joinWithin(
  a: Array<Hit | FusedHit>,
  b: Array<Hit | FusedHit>,
  windowSec: Seconds = config.search.joinWindowSec,
  halfLifeSec: Seconds = config.search.joinHalfLifeSec,
): FusedHit[] {
  notImplemented('joinWithin');
}

export function excludeWithin(results: FusedHit[], b: Hit[], windowSec: Seconds = config.search.joinWindowSec): FusedHit[] {
  notImplemented('excludeWithin');
}
