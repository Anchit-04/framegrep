/**
 * [YOU] 1-bit vector index: the coarse first pass of visual and sound search. Milestone M2.
 *
 * Every stored vector is a *run* of similar frames (or one sound window), already
 * L2-normalised by the caller.
 *
 * quantize():
 *   - Keep only the sign of each dimension: bit = 1 if value > 0.
 *   - Pack 32 dimensions per Uint32 word, so 512 dims -> 16 words (64 bytes),
 *     32x smaller than float32. Dimension d goes to word d >>> 5, bit d & 31.
 *
 * hamming():
 *   - Count the bits that differ: popcount(a XOR b), summed over words.
 *   - JS has no popcount builtin; the classic bit-twiddling version is fast.
 *
 * BinaryIndex:
 *   - The constructor takes an optional Rotation (see rotation.ts). When present,
 *     rotate every vector BEFORE quantising it, in add() and in search() alike.
 *     Index and query must go through the same rotation or distances mean nothing.
 *   - Store all codes in one growing Uint32Array (double its capacity when full),
 *     not one array per vector: a linear scan over contiguous memory is what
 *     makes this fast. Ids go in a plain array at the same position.
 *   - search() returns the k smallest distances, nearest first. Distances are
 *     whole numbers from 0 to dim, so instead of sorting every distance you can
 *     count how many vectors have each distance (dim + 1 buckets), find the
 *     cut-off distance that gives k results, then collect. That's O(n), no sort.
 *   - Ties: lower insertion order first, so results are stable.
 *
 * Why it works: for normalised vectors, the fraction of differing sign bits
 * estimates the angle between them, so close codes are close vectors. The
 * rotation makes that estimate tighter. The best candidates are then re-scored
 * with precise vectors by the caller (the "fine pass").
 */
import type { Rotation } from './rotation';
import { notImplemented } from '../notImplemented';

export function quantize(vector: Float32Array): Uint32Array {
  notImplemented('quantize');
}

export function hamming(a: Uint32Array, b: Uint32Array): number {
  notImplemented('hamming');
}

export interface BinaryMatch {
  id: string;
  distance: number;
}

export class BinaryIndex {
  constructor(
    readonly dim: number,
    readonly rotation: Rotation | null = null,
  ) {}

  add(id: string, vector: Float32Array): void {
    notImplemented('BinaryIndex.add');
  }

  get size(): number {
    return notImplemented('BinaryIndex.size');
  }

  search(query: Float32Array, k: number): BinaryMatch[] {
    notImplemented('BinaryIndex.search');
  }
}
