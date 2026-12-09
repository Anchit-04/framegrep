/**
 * Fixed random rotation for 1-bit quantisation (the RaBitQ idea, arXiv 2405.12497).
 *
 * Rotating every vector by the same orthogonal matrix leaves every dot product
 * unchanged, but spreads information evenly across dimensions, so the sign bits
 * that BinaryIndex keeps carry more of it. The matrix is generated from a seed,
 * so the same seed always gives the same rotation: index and query must match.
 */

export interface Rotation {
  dim: number;
  /** Row-major dim x dim orthogonal matrix. */
  matrix: Float32Array;
}

/** Small deterministic PRNG (mulberry32): same seed, same numbers, on every machine. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random orthogonal matrix: Gaussian entries, then Gram-Schmidt on the rows. */
export function randomRotation(dim: number, seed: number): Rotation {
  const rand = mulberry32(seed);
  const gaussian = () => {
    // Box-Muller; 1 - rand() avoids log(0).
    const u = 1 - rand();
    const v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  const m = new Float64Array(dim * dim);
  for (let i = 0; i < m.length; i++) m[i] = gaussian();

  for (let r = 0; r < dim; r++) {
    const row = r * dim;
    for (let p = 0; p < r; p++) {
      const prev = p * dim;
      let dot = 0;
      for (let c = 0; c < dim; c++) dot += m[row + c]! * m[prev + c]!;
      for (let c = 0; c < dim; c++) m[row + c]! -= dot * m[prev + c]!;
    }
    let norm = 0;
    for (let c = 0; c < dim; c++) norm += m[row + c]! ** 2;
    norm = Math.sqrt(norm);
    for (let c = 0; c < dim; c++) m[row + c]! /= norm;
  }
  return { dim, matrix: Float32Array.from(m) };
}

/** out = R · v. Allocates a new array unless `out` is given. */
export function rotate(rotation: Rotation, v: Float32Array, out = new Float32Array(rotation.dim)): Float32Array {
  const { dim, matrix } = rotation;
  if (v.length !== dim) throw new Error(`rotate: expected ${dim} dims, got ${v.length}`);
  for (let r = 0; r < dim; r++) {
    let sum = 0;
    const row = r * dim;
    for (let c = 0; c < dim; c++) sum += matrix[row + c]! * v[c]!;
    out[r] = sum;
  }
  return out;
}
