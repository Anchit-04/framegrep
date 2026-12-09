/**
 * Runs a parsed query (QueryNode tree) against the indexes and returns
 * time spans. Glue between parser.ts, the indexes and fuse/timeJoin.ts:
 *
 *   term    -> the index for its field (say: speech, screen: screen text,
 *              appeared: text at the moment it appeared, no field: speech + screen)
 *   and     -> positive children joined by time (same moment, within joinWindowSec);
 *              negative children (NOT) drop results that have a match nearby
 *   near    -> like and, with the window the user typed (NEAR/10)
 *   or      -> union, best score first
 *
 * Scores from different indexes aren't comparable; rrf.ts will fix the
 * ordering of mixed lists once it exists.
 */
import type { FusedHit, Hit, QueryNode, Seconds } from '../types';
import { config } from '../config';
import { excludeWithin, joinWithin } from '../fuse/timeJoin';
import type { TextIndex } from '../index/textIndex';

export interface SearchIndexes {
  speech: TextIndex;
  screen: TextIndex;
  /** Text at the moment it appeared on screen (foxeye events). */
  appeared: TextIndex;
}

export function evaluate(node: QueryNode, indexes: SearchIndexes, limit = 50): FusedHit[] {
  // Every term fetches all its hits; only the final list is cut to `limit`. Cutting each
  // term early would drop matches that only become good once joined with another term,
  // and NOT would miss occurrences it should exclude. Text lookups are cheap enough.
  return byScore(run(node, indexes, Number.POSITIVE_INFINITY)).slice(0, limit);
}

function run(node: QueryNode, ix: SearchIndexes, limit: number): FusedHit[] {
  switch (node.kind) {
    case 'term':
      return termHits(node, ix, limit).map(toFused);
    case 'or':
      return node.children.flatMap((c) => run(c, ix, limit));
    case 'near':
      return joinAll(node.children, ix, limit, node.withinSec);
    case 'and':
      return joinAll(node.children, ix, limit, config.search.joinWindowSec);
    case 'not':
      throw new Error('A query needs at least one thing to find, not only things to exclude');
  }
}

function joinAll(children: QueryNode[], ix: SearchIndexes, limit: number, windowSec: Seconds): FusedHit[] {
  const include = children.filter((c) => c.kind !== 'not');
  const exclude = children.flatMap((c) => (c.kind === 'not' ? [c.child] : []));
  const [first, ...rest] = include;
  if (!first) throw new Error('A query needs at least one thing to find, not only things to exclude');

  let results = run(first, ix, limit);
  for (const child of rest) results = joinWithin(results, run(child, ix, limit), windowSec);
  for (const child of exclude) {
    const unwanted = run(child, ix, limit).flatMap((f) => f.hits);
    results = excludeWithin(results, unwanted, windowSec);
  }
  return results;
}

function termHits(node: Extract<QueryNode, { kind: 'term' }>, ix: SearchIndexes, limit: number): Hit[] {
  const opts = { limit, phrase: node.phrase };
  switch (node.field) {
    case 'say':
      return ix.speech.search(node.text, opts);
    case 'screen':
      return ix.screen.search(node.text, opts);
    case 'appeared':
      return ix.appeared.search(node.text, opts);
    case 'any':
      return [...ix.speech.search(node.text, opts), ...ix.screen.search(node.text, opts)];
    case 'shows':
    case 'sounds':
      throw new Error(`${node.field}: isn't indexed in this version (camera layer is on the roadmap)`);
  }
}

function toFused(hit: Hit): FusedHit {
  return { clipId: hit.clipId, start: hit.start, end: hit.end, score: hit.score, hits: [hit] };
}

function byScore(results: FusedHit[]): FusedHit[] {
  return [...results].sort((a, b) => b.score - a.score || a.start - b.start);
}
