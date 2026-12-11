/**
 * Text index used for speech, on-screen text and captions.
 *
 * Think of the index at the back of a book: for every word, the "pages"
 * (documents) it appears on, and where on the page. add() writes entries,
 * search() looks words up.
 *
 *   - Case-insensitive; punctuation ignored ("Pricing," matches "pricing").
 *   - Ranked by BM25 (k1 = 1.2, b = 0.75).
 *   - Phrase search: words must appear consecutively and in order.
 *   - When a document has word timings, a hit's start/end narrow to the matched
 *     words, so a cut can start on the exact word. Otherwise the hit spans the
 *     whole document.
 *   - Every hit carries the index's signal, the document id, and the matched text.
 */
import type { ClipId, Hit, Seconds, Signal, Word } from '../types';

export interface TextDoc {
  id: string;
  clipId: ClipId;
  start: Seconds;
  end: Seconds;
  text: string;
  /** Word timings, when available (speech). One entry per token of `text`. */
  words?: Word[];
}

export interface TextSearchOptions {
  /** Maximum number of hits. Default 50. */
  limit?: number;
  /** Treat the query as an exact phrase. Default false (match any term, ranked). */
  phrase?: boolean;
}

/** BM25: how fast repeated words stop adding score. */
const K1 = 1.2;
/** BM25: how much long documents are penalised (0 = not at all, 1 = fully). */
const B = 0.75;

/** A document as stored: the original plus its tokens, in two forms at the same positions. */
interface StoredDoc {
  doc: TextDoc;
  /** Original words, for showing what matched ("Pricing,"). */
  raw: string[];
  /** Cleaned words, for matching ("pricing"). Empty string where nothing was left. */
  norm: string[];
}

/** term -> (document number -> positions of the term in that document) */
type Postings = Map<string, Map<number, number[]>>;

export class TextIndex {
  private readonly docs: StoredDoc[] = [];
  private readonly postings: Postings = new Map();
  private totalTokens = 0;

  constructor(readonly signal: Exclude<Signal, 'visual' | 'sound'>) {}

  add(doc: TextDoc): void {
    const { raw, norm } = tokenize(doc.text);
    const docNumber = this.docs.length;
    this.docs.push({ doc, raw, norm });
    this.totalTokens += norm.length;

    norm.forEach((term, position) => {
      if (!term) return; // a token that was only punctuation: keeps its slot, isn't indexed
      let perDoc = this.postings.get(term);
      if (!perDoc) {
        perDoc = new Map();
        this.postings.set(term, perDoc);
      }
      const positions = perDoc.get(docNumber);
      if (positions) positions.push(position);
      else perDoc.set(docNumber, [position]);
    });
  }

  get size(): number {
    return this.docs.length;
  }

  search(query: string, { limit = 50, phrase = false }: TextSearchOptions = {}): Hit[] {
    const queryTerms = tokenize(query).norm.filter(Boolean);
    if (queryTerms.length === 0 || this.docs.length === 0) return [];

    const matches = phrase ? this.matchPhrase(queryTerms) : this.matchAnyTerm(queryTerms);

    const hits: Hit[] = [];
    for (const [docNumber, match] of matches) {
      const stored = this.docs[docNumber];
      if (stored) hits.push(toHit(stored, match, this.signal));
    }
    hits.sort((a, b) => b.score - a.score || a.start - b.start);
    return hits.slice(0, limit);
  }

  /** Ranked search: every document containing at least one query term. */
  private matchAnyTerm(queryTerms: string[]): Map<number, Match> {
    const matches = new Map<number, Match>();
    for (const term of new Set(queryTerms)) {
      const perDoc = this.postings.get(term);
      if (!perDoc) continue; // word never appears anywhere
      for (const [docNumber, positions] of perDoc) {
        const match = matches.get(docNumber) ?? { score: 0, positions: [] };
        match.score += this.termScore(positions.length, perDoc.size, docNumber);
        match.positions.push(...positions);
        matches.set(docNumber, match);
      }
    }
    return matches;
  }

  /** Phrase search: the query terms must sit next to each other, in order. */
  private matchPhrase(queryTerms: string[]): Map<number, Match> {
    const matches = new Map<number, Match>();
    const lists = queryTerms.map((t) => this.postings.get(t));
    if (lists.some((l) => !l)) return matches; // some word appears nowhere: no phrase can match
    const perTerm = lists as Array<Map<number, number[]>>;

    // Start from the rarest word: fewest documents to check.
    const rarest = perTerm.reduce((a, b) => (b.size < a.size ? b : a));
    for (const docNumber of rarest.keys()) {
      const positionsOf = perTerm.map((l) => l.get(docNumber));
      if (positionsOf.some((p) => !p)) continue; // this doc lacks one of the words
      const sets = (positionsOf as number[][]).map((p) => new Set(p));

      // Try every place the first word occurs; the rest must follow one by one.
      const start = (positionsOf[0] as number[]).find((p) => sets.every((s, i) => s.has(p + i)));
      if (start === undefined) continue;

      let score = 0;
      for (const [i, term] of queryTerms.entries()) {
        if (queryTerms.indexOf(term) !== i) continue; // count a repeated word once
        score += this.termScore((positionsOf[i] as number[]).length, perTerm[i]!.size, docNumber);
      }
      matches.set(docNumber, { score, positions: queryTerms.map((_, i) => start + i) });
    }
    return matches;
  }

  /**
   * BM25 contribution of one term to one document.
   *   idf: rare words count more.
   *   tf saturation: the 5th mention adds less than the 2nd.
   *   length normalisation: a match in a short document counts more.
   */
  private termScore(tf: number, docsWithTerm: number, docNumber: number): number {
    const n = this.docs.length;
    const avgLen = this.totalTokens / n || 1;
    const len = this.docs[docNumber]?.norm.length ?? avgLen;
    const idf = Math.log(1 + (n - docsWithTerm + 0.5) / (docsWithTerm + 0.5));
    return (idf * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * len) / avgLen));
  }
}

/** Score of one document for one query, and which of its token positions matched. */
interface Match {
  score: number;
  positions: number[];
}

/**
 * Splits text at whitespace, then cleans each piece: lowercase, letters and
 * digits only. Position i in `norm` is position i in `raw` and, for speech,
 * word i in doc.words; that alignment is what makes word timing possible.
 */
function tokenize(text: string): { raw: string[]; norm: string[] } {
  const raw = text.split(/\s+/).filter(Boolean);
  const norm = raw.map((piece) => piece.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''));
  return { raw, norm };
}

function toHit(stored: StoredDoc, match: Match, signal: Signal): Hit {
  const { doc, raw } = stored;
  const positions = [...new Set(match.positions)].sort((a, b) => a - b);
  const first = positions[0] ?? 0;
  const last = positions.at(-1) ?? first;

  // Narrow to the matched words only if the timings line up one-to-one with the tokens.
  const words = doc.words?.length === raw.length ? doc.words : undefined;
  const startWord = words?.[first];
  const endWord = words?.[last];

  return {
    clipId: doc.clipId,
    start: startWord ? startWord.start : doc.start,
    end: endWord ? endWord.end : doc.end,
    score: match.score,
    signal,
    docId: doc.id,
    matched: positions.map((p) => raw[p]).join(' '),
  };
}
