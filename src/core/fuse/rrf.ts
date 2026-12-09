/**
 * [YOU] Weighted reciprocal rank fusion: merging rankings from different indexes. Milestone M4.
 *
 * Scores from BM25, Hamming distance and cosine similarity aren't comparable,
 * so fuse by rank instead (Cormack et al. 2009), weighted per clip and signal
 * (after MMMORRF, arXiv 2503.20698):
 *
 *   score(result) = sum over lists L that contain it of  w(clipId, signal) / (k + rank_L)
 *
 *   - rank starts at 1 within each list (lists arrive sorted best first).
 *   - w comes from the `weight` callback; default is 1 for everything, which is plain RRF.
 *     The caller supplies per-clip weights computed at import (how much speech,
 *     screen text, visual change and sound each clip has).
 *   - Hits from different lists that cover the same moment (same clip, gap <=
 *     mergeWindowSec) count as the same result: one FusedHit spanning them,
 *     with every contributing Hit collected on it.
 *   - Output sorted by fused score, highest first.
 */
import type { ClipId, FusedHit, Hit, Seconds, Signal } from '../types';
import { config } from '../config';
import { notImplemented } from '../notImplemented';

export type SignalWeight = (clipId: ClipId, signal: Signal) => number;

export function reciprocalRankFusion(
  lists: Hit[][],
  k: number = config.search.rrfK,
  mergeWindowSec: Seconds = 1,
  weight: SignalWeight = () => 1,
): FusedHit[] {
  notImplemented('reciprocalRankFusion');
}
