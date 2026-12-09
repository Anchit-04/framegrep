/**
 * framegrep as an MCP server (stdio). Any MCP client (Claude Code, Codex,
 * Cursor, Fox) gets the same operations as the CLI, as tools.
 *
 * stdout carries the protocol, so nothing here may console.log: logs go to stderr.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import * as api from '../node/api';
import type { Store } from '../node/store';

const clip = z.string().describe('Clip id or file name (see list_clips)');
const time = z.union([z.number(), z.string()]).describe('Seconds (462.5) or a timestamp ("7:42", "1:02:03")');
const range = { clip, from: time.optional(), to: time.optional() };

function seconds(v: number | string): number;
function seconds(v: number | string | undefined): number | undefined;
function seconds(v: number | string | undefined): number | undefined {
  return v === undefined ? undefined : typeof v === 'number' ? v : api.parseTime(v);
}

/** Runs a tool body and turns its result, or its error, into an MCP tool reply. */
async function reply(work: () => Promise<unknown>) {
  try {
    return { content: [{ type: 'text' as const, text: JSON.stringify(await work(), null, 1) }] };
  } catch (err) {
    return { isError: true, content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }] };
  }
}

const SEARCH_HELP = [
  'Find moments in indexed videos. Returns time spans in seconds, best first, with the evidence that matched.',
  'Syntax: say:word (spoken), screen:word (on-screen text), appeared:word (the moment text appeared on screen),',
  '"exact phrase", plain word (spoken or on screen);',
  'a b = both at the same moment; a OR b; -say:x = drop moments where x is near;',
  'a NEAR/10 b = within 10 s.',
  'Example: appeared:"Export complete" -say:export finds when an export finished on screen without being mentioned.',
].join(' ');

export function createServer(store: Store): McpServer {
  const server = new McpServer({ name: 'framegrep', version: '0.1.0' });

  server.registerTool(
    'list_clips',
    { description: 'List the indexed videos: id, file, duration, and which layers (speech, screen) are indexed.' },
    () => reply(() => api.listClips(store)),
  );

  server.registerTool(
    'search',
    { description: SEARCH_HELP, inputSchema: { query: z.string(), limit: z.number().int().min(1).max(100).optional() } },
    ({ query, limit }) => reply(() => api.search(store, query, limit ?? 10)),
  );

  server.registerTool(
    'transcript',
    {
      description: 'Spoken words for a clip, optionally only between from and to. Every word has its own start/end time, for exact cuts.',
      inputSchema: range,
    },
    (a) => reply(() => api.transcript(store, a.clip, seconds(a.from), seconds(a.to))),
  );

  server.registerTool(
    'screen_text',
    { description: 'What was on screen between from and to: each stable screen state with its start/end and OCR text.', inputSchema: range },
    (a) => reply(() => api.screenText(store, a.clip, seconds(a.from), seconds(a.to))),
  );

  server.registerTool(
    'states',
    {
      description:
        'Table of contents of a screen recording: every screen state (start, end, revisits) and every text ' +
        'appeared/disappeared event with its exact time. A cheap way to see the structure of a video without watching it.',
      inputSchema: { clip },
    },
    (a) => reply(() => api.states(store, a.clip)),
  );

  server.registerTool(
    'cut',
    {
      description: 'Cut [start, end) of a clip into a new frame-accurate mp4. Returns the output path.',
      inputSchema: { clip, start: time, end: time, output: z.string().optional().describe('Output path (default: next to the source)') },
    },
    (a) => reply(async () => ({ output: await api.cutClip(store, a.clip, seconds(a.start), seconds(a.end), a.output) })),
  );

  return server;
}

export async function serveStdio(store: Store): Promise<void> {
  await createServer(store).connect(new StdioServerTransport());
  console.error(`framegrep MCP server ready (store: ${store.dir})`);
}
