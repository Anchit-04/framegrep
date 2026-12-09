/**
 * framegrep command line.
 *
 *   framegrep index <video...>              build the speech and screen indexes
 *   framegrep search "<query>" [--limit N]  find moments
 *   framegrep transcript <clip> [--from t] [--to t]
 *   framegrep screen <clip> [--from t] [--to t]
 *   framegrep states <clip>
 *   framegrep cut <clip> <start> <end> [-o out.mp4]
 *   framegrep clips
 *   framegrep mcp                           run as an MCP server on stdio
 *
 * Global: --store <dir> (folder holding .framegrep/, default: current folder),
 * --json (machine-readable output for agents and scripts).
 */
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import * as api from '../node/api';
import { Store } from '../node/store';

const USAGE = `framegrep: grep for video

  framegrep index <video...> [--no-speech] [--no-screen]
  framegrep search "<query>" [--limit N]
  framegrep transcript <clip> [--from t] [--to t]
  framegrep screen <clip> [--from t] [--to t]
  framegrep states <clip> [--from t] [--to t]
  framegrep cut <clip> <start> <end> [-o out.mp4]
  framegrep clips
  framegrep mcp

Options: --store <dir>  --json
Times: seconds (462.5), m:ss (7:42) or h:mm:ss.
Query: say:word  screen:word  appeared:word  "phrase"  a b (same moment)  a OR b  -say:x  a NEAR/10 b`;

async function main(argv: string[]): Promise<void> {
  const { values: o, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      store: { type: 'string' },
      json: { type: 'boolean', default: false },
      limit: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      output: { type: 'string', short: 'o' },
      'no-speech': { type: 'boolean', default: false },
      'no-screen': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const [command, ...args] = positionals;
  if (!command || o.help) return void console.log(USAGE);

  const store = new Store(resolve(o.store ?? '.'));
  const log = (m: string) => console.error(`  ${m}`);
  const time = (v: string | undefined) => (v === undefined ? undefined : api.parseTime(v));
  const need = (n: number, what: string) => {
    if (args.length < n) throw new UsageError(`${command} needs ${what}`);
  };
  const print = (value: unknown, human: () => void) => (o.json ? console.log(JSON.stringify(value, null, 1)) : human());

  switch (command) {
    case 'index': {
      need(1, 'at least one video path');
      for (const video of args) {
        const r = await api.indexVideo(store, video, { speech: !o['no-speech'], screen: !o['no-screen'], log });
        print(r, () =>
          console.log(`${r.clip.id}  ${api.formatTime(r.clip.durationSec)}  speech: ${r.layers.speech}  screen: ${r.layers.screen}  (${r.elapsedSec.toFixed(1)} s)`),
        );
      }
      return;
    }
    case 'search': {
      need(1, 'a query');
      const results = await api.search(store, args.join(' '), o.limit ? Number(o.limit) : 10);
      return print(results, () => {
        if (results.length === 0) return void console.log('no matches');
        for (const r of results) {
          console.log(`${r.clip}  ${api.formatTime(r.start)}-${api.formatTime(r.end)}  score ${r.score}`);
          for (const e of r.evidence) console.log(`    ${e.signal.padEnd(6)} ${api.formatTime(e.start)}  ${e.matched ?? ''}`);
        }
      });
    }
    case 'transcript': {
      need(1, 'a clip');
      const us = await api.transcript(store, args[0]!, time(o.from), time(o.to));
      return print(us, () => us.forEach((u) => console.log(`${api.formatTime(u.start)}  ${u.text}`)));
    }
    case 'screen': {
      need(1, 'a clip');
      const ss = await api.screenText(store, args[0]!, time(o.from), time(o.to));
      return print(ss, () => ss.forEach((s) => console.log(`${api.formatTime(s.start)}-${api.formatTime(s.end)}  ${s.text.replace(/\s+/g, ' ').slice(0, 120)}`)));
    }
    case 'states': {
      need(1, 'a clip');
      const data = await api.states(store, args[0]!, time(o.from), time(o.to));
      return print(data, () => {
        for (const s of data.states) console.log(`${s.id}  ${api.formatTime(s.start)}-${api.formatTime(s.end)}${s.revisitOf ? `  (revisit of ${s.revisitOf})` : ''}`);
        for (const e of data.events) console.log(`${api.formatTime(e.t)}  ${e.kind === 'appeared' ? '+' : '-'} ${e.text}`);
        if (data.note) console.log(data.note);
      });
    }
    case 'cut': {
      need(3, '<clip> <start> <end>');
      const out = await api.cutClip(store, args[0]!, api.parseTime(args[1]!), api.parseTime(args[2]!), o.output);
      return print({ output: out }, () => console.log(out));
    }
    case 'clips': {
      const clips = await api.listClips(store);
      return print(clips, () => {
        if (clips.length === 0) return void console.log('no clips indexed yet (framegrep index <video>)');
        for (const c of clips) {
          const layers = (['speech', 'screen'] as const).filter((l) => c.indexed[l]).join(', ') || 'nothing indexed';
          console.log(`${c.id}  ${api.formatTime(c.durationSec)}  ${layers}  ${c.path}`);
        }
      });
    }
    case 'mcp': {
      const { serveStdio } = await import('../mcp/server');
      return serveStdio(store);
    }
    default:
      throw new UsageError(`unknown command "${command}"`);
  }
}

class UsageError extends Error {}

main(process.argv.slice(2)).catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`framegrep: ${message}`);
  if (err instanceof UsageError) console.error(`\n${USAGE}`);
  process.exitCode = 1;
});
