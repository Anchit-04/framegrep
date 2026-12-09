/**
 * Combining hits by time: "said X while Y was on screen".
 *
 * gap(x, y): 0 if the spans overlap, else the seconds between them.
 *
 * joinWithin(a, b): moments where something from `a` and something from `b`
 * happen within windowSec of each other, on the same clip.
 *   - Each pair becomes one FusedHit spanning both, carrying every underlying Hit.
 *   - Pair score = decay * (score of a + score of b), with
 *     decay = 0.5 ** (gap / halfLifeSec): same moment = 1, one half-life apart = 0.5.
 *     (Exponential time decay, after arXiv 2512.12935.) Keeping the two scores
 *     in means that among equally close pairs the better text matches win.
 *   - Overlapping results are reduced to the best one, so one moment isn't
 *     returned twice.
 *   - Per clip, both sides are sorted by start and swept together, so the cost
 *     is close to linear instead of comparing every a with every b.
 *
 * excludeWithin(results, b): drops results that have any `b` hit nearby (for NOT).
 */
import type { ClipId, FusedHit, Hit, Seconds } from '../types';
import { config } from '../config';

type Span = Hit | FusedHit;

export function joinWithin(
  a: Span[],
  b: Span[],
  windowSec: Seconds = config.search.joinWindowSec,
  halfLifeSec: Seconds = config.search.joinHalfLifeSec,
): FusedHit[] {
  const pairs: FusedHit[] = [];
  const bByClip = byClip(b);

  for (const [clipId, as] of byClip(a)) {
    const bs = bByClip.get(clipId);
    if (!bs) continue;

    let lo = 0; // first b that could still be close enough to the current a
    for (const x of as) {
      // b's that ended long before x started can't pair with x or any later a: skip them for good.
      while (lo < bs.length && bs[lo]!.end < x.start - windowSec) lo++;

      // Walk forward until b starts too late to be within the window.
      for (let j = lo; j < bs.length && bs[j]!.start <= x.end + windowSec; j++) {
        const y = bs[j]!;
        const g = gap(x, y);
        if (g > windowSec) continue;
        pairs.push({
          clipId,
          start: Math.min(x.start, y.start),
          end: Math.max(x.end, y.end),
          score: 0.5 ** (g / halfLifeSec) * (x.score + y.score),
          hits: [...hitsOf(x), ...hitsOf(y)],
        });
      }
    }
  }
  return keepBestOfOverlaps(pairs);
}

export function excludeWithin(results: FusedHit[], b: Hit[], windowSec: Seconds = config.search.joinWindowSec): FusedHit[] {
  const bByClip = byClip(b);
  return results.filter((r) => !(bByClip.get(r.clipId) ?? []).some((y) => gap(r, y) <= windowSec));
}

/** Seconds between two spans; 0 if they overlap or touch. */
export function gap(x: { start: Seconds; end: Seconds }, y: { start: Seconds; end: Seconds }): Seconds {
  return Math.max(0, Math.max(x.start, y.start) - Math.min(x.end, y.end));
}

/** The underlying Hits of a span: a FusedHit carries several, a Hit is just itself. */
function hitsOf(s: Span): Hit[] {
  return 'hits' in s ? s.hits : [s];
}

/** Groups spans by clip, each group sorted by start time. */
function byClip<T extends Span>(spans: T[]): Map<ClipId, T[]> {
  const groups = new Map<ClipId, T[]>();
  for (const s of spans) {
    const g = groups.get(s.clipId);
    if (g) g.push(s);
    else groups.set(s.clipId, [s]);
  }
  for (const g of groups.values()) g.sort((p, q) => p.start - q.start);
  return groups;
}

/**
 * Best first; a result is kept only if it doesn't overlap one already kept on
 * the same clip (like non-maximum suppression in object detection).
 */
function keepBestOfOverlaps(results: FusedHit[]): FusedHit[] {
  const sorted = [...results].sort((p, q) => q.score - p.score || p.start - q.start);
  const kept: FusedHit[] = [];
  for (const r of sorted) {
    const clash = kept.some((k) => k.clipId === r.clipId && r.start < k.end && k.start < r.end);
    if (!clash) kept.push(r);
  }
  return kept;
}
