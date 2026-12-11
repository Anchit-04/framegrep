/**
 * What text appeared and disappeared between two screen states.
 *
 * Works on OCR lines. OCR reads the same line slightly differently from frame
 * to frame ("Export complete" vs "Export comp1ete"), so two lines count as the
 * same when their words overlap enough (Jaccard similarity >= 0.6), not only
 * when they are identical.
 */

export interface TextChange {
  appeared: string[];
  disappeared: string[];
}

const SAME_LINE = 0.6;

export function diffLines(before: string, after: string): TextChange {
  const a = lines(before);
  const b = lines(after);
  return {
    appeared: b.filter((line) => !a.some((other) => similar(line, other))),
    disappeared: a.filter((line) => !b.some((other) => similar(line, other))),
  };
}

/** Non-empty lines with letters or digits, whitespace collapsed. */
export function lines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => /[\p{L}\p{N}]/u.test(l));
}

function similar(x: string, y: string): boolean {
  if (x === y) return true;
  const wx = words(x);
  const wy = words(y);
  if (wx.size === 0 || wy.size === 0) return false;
  let shared = 0;
  for (const w of wx) if (wy.has(w)) shared++;
  return shared / (wx.size + wy.size - shared) >= SAME_LINE;
}

function words(line: string): Set<string> {
  return new Set(
    line
      .toLowerCase()
      .split(/\s+/)
      .map((w) => w.replace(/[^\p{L}\p{N}]+/gu, ''))
      .filter(Boolean),
  );
}
