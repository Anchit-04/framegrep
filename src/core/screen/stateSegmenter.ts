/**
 * foxeye-lite: splits a screen recording into screen states.
 *
 * A state is a stretch where the screen holds still and looks the same, e.g.
 * "editor open", "export dialog showing", "export complete". Changes between
 * states are the events worth searching for.
 *
 * How it decides, frame by frame (grey frames at config.screen.fps):
 *
 *   1. Tile diff. The frame is cut into 16 px tiles. A tile "changed" if its
 *      mean pixel difference is high, OR enough of its pixels changed
 *      sharply. The second test catches one new character, which a
 *      whole-frame percentage would never notice.
 *
 *   2. Two comparisons per frame:
 *        d_prev: against the previous frame  -> is something moving right now?
 *        d_ref:  against the state's reference frame -> does the screen now
 *                look different from the state we're in?
 *
 *   3. Still = at most `cursorTiles` tiles moved since the previous frame
 *      (a mouse pointer or blinking caret doesn't count as motion).
 *      Settled = still for `settleSec`.
 *
 *   4. When settled and d_ref says "different" -> a new state begins. Its
 *      start is the first frame where the difference appeared (t_change),
 *      not when it settled, so a cut lands on the moment of change.
 *      If the difference disappears again before settling (hover, tooltip),
 *      nothing happens.
 *
 *   5. States shorter than `minStateSec` are absorbed (typing produces a
 *      change every keystroke; we want the typed result, not each letter).
 *
 * Streaming: push() one frame at a time, then finish(). Memory stays
 * constant: only the previous frame, the reference frame and the latest
 * keyframe are kept.
 */
import type { Seconds } from '../types';
import { config, type ScreenConfig } from '../config';

export interface SegmentedState {
  id: string;
  start: Seconds;
  end: Seconds;
  /** Last stable frame of the state: the most complete one, after any build-up animation. */
  keyframeT: Seconds;
  /** Fraction of tiles that differed from the previous state when this one began (0 for the first). */
  changedFraction: number;
  /** 256-bit dHash of the keyframe, 64 hex chars. */
  dhash: string;
}

interface OpenState {
  start: Seconds;
  keyframeT: Seconds;
  changedFraction: number;
}

export class StateSegmenter {
  readonly gridW: number;
  readonly gridH: number;
  private readonly settleFrames: number;
  private readonly states: SegmentedState[] = [];

  private prev: Uint8Array | undefined;
  private ref: Uint8Array | undefined;
  /** Copy of the current state's latest stable frame, for its fingerprint. */
  private keyframe: Uint8Array | undefined;
  private current: OpenState | undefined;
  private stillRun = 0;
  /** First time the screen differed from the reference, or undefined while it still matches. */
  private divergeT: Seconds | undefined;
  private lastT: Seconds = 0;

  constructor(
    readonly width: number,
    readonly height: number,
    private readonly opts: ScreenConfig = config.screen,
  ) {
    this.gridW = Math.ceil(width / opts.tile);
    this.gridH = Math.ceil(height / opts.tile);
    this.settleFrames = Math.max(1, Math.ceil(opts.settleSec * opts.fps));
  }

  /** Feeds one grey frame (width * height bytes, one byte per pixel) taken at time t. */
  push(frame: Uint8Array, t: Seconds): void {
    if (frame.length !== this.width * this.height) {
      throw new Error(`frame has ${frame.length} bytes, expected ${this.width * this.height}`);
    }
    this.lastT = t;

    if (!this.prev || !this.ref || !this.current) {
      this.prev = frame.slice();
      this.ref = frame.slice();
      this.keyframe = frame.slice();
      this.current = { start: t, keyframeT: t, changedFraction: 0 };
      return;
    }

    const moving = countChangedTiles(frame, this.prev, this.width, this.height, this.opts);
    this.stillRun = moving <= this.opts.cursorTiles ? this.stillRun + 1 : 0;

    const differs = countChangedTiles(frame, this.ref, this.width, this.height, this.opts);
    if (differs >= this.opts.minStateTiles) this.divergeT ??= t;
    else this.divergeT = undefined; // the change went away again (hover, tooltip): not a new state

    if (this.stillRun >= this.settleFrames) {
      if (this.divergeT !== undefined) {
        this.beginState(frame, this.divergeT, differs / (this.gridW * this.gridH));
      } else {
        this.current.keyframeT = t;
        this.keyframe!.set(frame);
      }
    }
    this.prev.set(frame);
  }

  /** Closes the last state at `endT` (the video's duration) and returns all states. */
  finish(endT: Seconds = this.lastT): SegmentedState[] {
    if (this.current) this.closeState(Math.max(endT, this.current.start));
    this.current = undefined;
    return this.states;
  }

  private beginState(frame: Uint8Array, changeT: Seconds, changedFraction: number): void {
    const current = this.current!;
    if (changeT - current.start >= this.opts.minStateSec) {
      this.closeState(changeT);
      this.current = { start: changeT, keyframeT: this.lastT, changedFraction };
    } else {
      // Too short to be a state of its own: the current state takes on the new look.
      current.keyframeT = this.lastT;
      current.changedFraction = Math.max(current.changedFraction, changedFraction);
    }
    this.ref!.set(frame);
    this.keyframe!.set(frame);
    this.divergeT = undefined;
  }

  private closeState(end: Seconds): void {
    const s = this.current!;
    this.states.push({
      id: `st${this.states.length}`,
      start: s.start,
      end,
      keyframeT: s.keyframeT,
      changedFraction: round3(s.changedFraction),
      dhash: dHash256(this.keyframe!, this.width, this.height),
    });
  }
}

/**
 * Number of tiles that differ between two frames. A tile differs when its
 * mean absolute difference > tileMean, or when more than tileFraction of its
 * pixels differ by more than pixelDelta.
 */
export function countChangedTiles(
  a: Uint8Array,
  b: Uint8Array,
  width: number,
  height: number,
  opts: Pick<ScreenConfig, 'tile' | 'pixelDelta' | 'tileMean' | 'tileFraction'> = config.screen,
): number {
  const { tile, pixelDelta } = opts;
  const gridW = Math.ceil(width / tile);
  const gridH = Math.ceil(height / tile);
  const sum = new Float64Array(gridW * gridH); // total difference per tile
  const sharp = new Uint32Array(gridW * gridH); // pixels per tile that changed by more than pixelDelta
  const area = new Uint32Array(gridW * gridH); // pixels per tile (edge tiles are smaller)

  for (let y = 0; y < height; y++) {
    const rowTile = ((y / tile) | 0) * gridW;
    const rowStart = y * width;
    for (let x = 0; x < width; x++) {
      const d = Math.abs(a[rowStart + x]! - b[rowStart + x]!);
      const k = rowTile + ((x / tile) | 0);
      sum[k]! += d;
      if (d > pixelDelta) sharp[k]!++;
      area[k]!++;
    }
  }

  let changed = 0;
  for (let k = 0; k < sum.length; k++) {
    const n = area[k]!;
    if (sum[k]! / n > opts.tileMean || sharp[k]! / n > opts.tileFraction) changed++;
  }
  return changed;
}

/**
 * Difference hash: shrink the frame to 17 x 16 (box average), then for each row
 * record whether each cell is brighter than its right neighbour: 16 x 16 = 256
 * bits. Similar-looking screens give hashes a few bits apart.
 */
export function dHash256(frame: Uint8Array, width: number, height: number): string {
  const cols = 17;
  const rows = 16;
  const cells = new Float64Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const y0 = Math.floor((r * height) / rows);
    const y1 = Math.max(y0 + 1, Math.floor(((r + 1) * height) / rows));
    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor((c * width) / cols);
      const x1 = Math.max(x0 + 1, Math.floor(((c + 1) * width) / cols));
      let total = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) total += frame[y * width + x]!;
      cells[r * cols + c] = total / ((y1 - y0) * (x1 - x0));
    }
  }

  let hex = '';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols - 1; c += 4) {
      let nibble = 0;
      for (let k = 0; k < 4; k++) {
        const i = r * cols + c + k;
        nibble = (nibble << 1) | (cells[i]! > cells[i + 1]! ? 1 : 0);
      }
      hex += nibble.toString(16);
    }
  }
  return hex;
}

/** Number of differing bits between two hex hashes of the same length. */
export function hammingHex(a: string, b: string): number {
  let bits = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i]!, 16) ^ parseInt(b[i] ?? '0', 16);
    while (x) {
      bits += x & 1;
      x >>= 1;
    }
  }
  return bits;
}

/**
 * Links each state to an earlier, non-adjacent state that looks the same
 * ("back to the editor", "slide 3 again"). Returns stateId -> earlier stateId.
 */
export function findRevisits(states: SegmentedState[], maxBits: number = config.screen.revisitBits): Map<string, string> {
  const links = new Map<string, string>();
  states.forEach((s, i) => {
    let best: { id: string; bits: number } | undefined;
    for (let j = 0; j < i - 1; j++) {
      const earlier = states[j]!;
      const bits = hammingHex(s.dhash, earlier.dhash);
      if (bits <= maxBits && (!best || bits < best.bits)) best = { id: earlier.id, bits };
    }
    if (best) links.set(s.id, best.id);
  });
  return links;
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}
