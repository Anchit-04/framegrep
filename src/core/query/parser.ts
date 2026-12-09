/**
 * Query language parser: the "grep" in framegrep.
 *
 *   launch                      any field, single word
 *   "we are launching"          any field, exact phrase
 *   say:launch                  spoken words only
 *   screen:"pricing page"       on-screen text only
 *   appeared:"Export complete"  the moment that text appeared on screen
 *   shows:"person with phone"   visual (vectors, plus captions)
 *   sounds:applause             non-speech audio (CLAP vectors)
 *   say:launch screen:pricing   both, at the same moment (implicit AND)
 *   a OR b                      either
 *   -screen:draft               exclude (also: NOT screen:draft)
 *   (a OR b) c                  grouping
 *   say:launch NEAR/10 shows:logo   within 10 seconds of each other
 *
 * Two stages:
 *   1. lex():   text -> flat list of tokens (words, phrases, operators, brackets)
 *   2. parse:   tokens -> QueryNode tree, by recursive descent. Each precedence
 *               level is one function, and each calls the next-tighter one:
 *                 or  >  and  >  near  >  not  >  primary
 *               so NOT binds tightest and OR loosest.
 *
 * The parser never throws: unknown fields become plain text, and stray
 * operators or brackets are skipped, so typing never "breaks" the search.
 */
import type { QueryField, QueryNode, Seconds } from '../types';

type Token =
  | { type: 'term'; field: QueryField; text: string; phrase: boolean }
  | { type: 'or' }
  | { type: 'not' }
  | { type: 'near'; withinSec: Seconds }
  | { type: '(' }
  | { type: ')' };

type Term = Extract<QueryNode, { kind: 'term' }>;

const FIELDS: ReadonlySet<string> = new Set<QueryField>(['say', 'screen', 'appeared', 'shows', 'sounds']);

export function parseQuery(input: string): QueryNode {
  const tokens = lex(input);
  let i = 0; // the parser's reading position in `tokens`
  const peek = (): Token | undefined => tokens[i];

  // or := and ('OR' and)*
  function parseOr(): QueryNode | undefined {
    const children = collect(parseAnd, () => {
      if (peek()?.type !== 'or') return false;
      i++;
      return true;
    });
    return group('or', children);
  }

  // and := near near*   (no keyword: words side by side mean AND)
  function parseAnd(): QueryNode | undefined {
    const children: QueryNode[] = [];
    while (i < tokens.length) {
      const t = peek();
      if (t?.type === 'or' || t?.type === ')') break;
      const child = parseNear();
      if (child) children.push(child);
      else i++; // a stray operator with nothing to apply to: skip it
    }
    return group('and', children);
  }

  // near := not ('NEAR/n' not)*
  function parseNear(): QueryNode | undefined {
    const first = parseNot();
    if (!first) return undefined;
    const children = [first];
    let withinSec: Seconds | undefined;
    for (let t = peek(); t?.type === 'near'; t = peek()) {
      i++;
      const next = parseNot();
      if (!next) break;
      children.push(next);
      withinSec = Math.max(withinSec ?? 0, t.withinSec);
    }
    return withinSec === undefined ? first : { kind: 'near', withinSec, children };
  }

  // not := ('-' | 'NOT') not | primary
  function parseNot(): QueryNode | undefined {
    if (peek()?.type === 'not') {
      i++;
      const child = parseNot();
      if (!child) return undefined;
      return child.kind === 'not' ? child.child : { kind: 'not', child }; // NOT NOT x is x
    }
    return parsePrimary();
  }

  // primary := '(' or ')' | term
  function parsePrimary(): QueryNode | undefined {
    const t = peek();
    if (!t) return undefined;
    if (t.type === 'term') {
      i++;
      return { kind: 'term', field: t.field, text: t.text, phrase: t.phrase } satisfies Term;
    }
    if (t.type === '(') {
      i++;
      const inner = parseOr();
      if (peek()?.type === ')') i++; // a missing ')' is forgiven
      return inner;
    }
    return undefined; // an operator where a term should be
  }

  // Parse until the input runs out; a stray ')' ends one part, so skip it and carry on.
  const parts: QueryNode[] = [];
  while (i < tokens.length) {
    const part = parseOr();
    if (part) parts.push(part);
    if (i < tokens.length) i++;
  }
  return group('and', parts) ?? { kind: 'and', children: [] };
}

/** Calls `item` repeatedly while `separator` says there's more, keeping the results. */
function collect(item: () => QueryNode | undefined, separator: () => boolean): QueryNode[] {
  const out: QueryNode[] = [];
  do {
    const node = item();
    if (node) out.push(node);
  } while (separator());
  return out;
}

/** One child needs no wrapper; none means nothing was parsed. */
function group(kind: 'and' | 'or', children: QueryNode[]): QueryNode | undefined {
  if (children.length <= 1) return children[0];
  return { kind, children };
}

/** Splits the query text into tokens. */
function lex(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const c = input[i]!;
    if (/\s/.test(c)) {
      i++;
    } else if (c === '(' || c === ')') {
      tokens.push({ type: c });
      i++;
    } else if (c === '-' && i + 1 < input.length && !/\s/.test(input[i + 1]!)) {
      tokens.push({ type: 'not' }); // "-word": exclude (a lone "-" is just text)
      i++;
    } else if (c === '"') {
      const [text, next] = readQuoted(input, i);
      if (searchable(text)) tokens.push({ type: 'term', field: 'any', text, phrase: true });
      i = next;
    } else {
      // A bare word, possibly "field:" in front of a word or a quoted phrase.
      let j = i;
      while (j < input.length && !/[\s()"]/.test(input[j]!)) j++;
      const word = input.slice(i, j);
      i = j;

      const colon = word.indexOf(':');
      const field = colon > 0 ? word.slice(0, colon).toLowerCase() : '';
      if (FIELDS.has(field)) {
        const rest = word.slice(colon + 1);
        if (searchable(rest)) {
          tokens.push({ type: 'term', field: field as QueryField, text: rest, phrase: false });
        } else if (input[i] === '"') {
          const [text, next] = readQuoted(input, i);
          if (searchable(text)) tokens.push({ type: 'term', field: field as QueryField, text, phrase: true });
          i = next;
        }
        // "say:" with nothing after it is ignored
      } else if (word === 'OR') {
        tokens.push({ type: 'or' });
      } else if (word === 'NOT') {
        tokens.push({ type: 'not' });
      } else if (word === 'AND') {
        // words side by side already mean AND
      } else if (/^NEAR\/\d+(\.\d+)?$/.test(word)) {
        tokens.push({ type: 'near', withinSec: Number(word.slice(5)) });
      } else if (searchable(word)) {
        tokens.push({ type: 'term', field: 'any', text: word, phrase: false });
      }
    }
  }
  return tokens;
}

/** Reads "..." starting at the opening quote. Returns the inner text and the index after the closing quote. */
function readQuoted(input: string, openAt: number): [string, number] {
  const close = input.indexOf('"', openAt + 1);
  const end = close === -1 ? input.length : close; // an unclosed quote runs to the end
  return [input.slice(openAt + 1, end).trim(), end + 1];
}

/** Text with no letters or digits (a lone "-", "...") can never match, so it isn't a term. */
function searchable(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}
