/**
 * The on-disk index: a `.framegrep/` folder of plain JSON files.
 *
 *   .framegrep/
 *     manifest.json            every indexed clip (ClipRecord[])
 *     clips/<clipId>/speech.json   Utterance[]
 *     clips/<clipId>/screen.json   { states: ScreenState[], events: ScreenEvent[] }
 *
 * JSON keeps it inspectable and diffable; the search indexes are rebuilt in
 * memory from it on every run, which takes milliseconds for hours of footage.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import type { ClipId, ScreenEvent, ScreenState, Seconds, Utterance } from '../core/types';

export const STORE_DIR = '.framegrep';
const VERSION = 1;

export interface ClipRecord {
  id: ClipId;
  /** Absolute path of the video. */
  path: string;
  name: string;
  durationSec: Seconds;
  width?: number;
  height?: number;
  hasAudio: boolean;
  /** ISO time each layer was last indexed; missing means not indexed yet. */
  indexed: { speech?: string; screen?: string };
}

export interface Manifest {
  version: number;
  clips: ClipRecord[];
}

export interface ScreenData {
  states: ScreenState[];
  events: ScreenEvent[];
}

/** Stable id from the file's absolute path: readable name plus a short hash. */
export function clipIdFor(videoPath: string): ClipId {
  const abs = resolve(videoPath);
  const slug = basename(abs, extname(abs)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32);
  const hash = createHash('sha1').update(abs.toLowerCase()).digest('hex').slice(0, 6);
  return `${slug || 'clip'}-${hash}`;
}

export class Store {
  /** `root` is the folder that holds `.framegrep/`, not `.framegrep/` itself. */
  constructor(readonly root: string) {}

  get dir(): string {
    return join(this.root, STORE_DIR);
  }

  async manifest(): Promise<Manifest> {
    return (await this.readJson<Manifest>('manifest.json')) ?? { version: VERSION, clips: [] };
  }

  async clips(): Promise<ClipRecord[]> {
    return (await this.manifest()).clips;
  }

  /** Finds a clip by exact id, or by a unique prefix / file name, so agents can be sloppy. */
  async clip(idOrName: string): Promise<ClipRecord> {
    const clips = await this.clips();
    const exact = clips.find((c) => c.id === idOrName || c.name === idOrName);
    if (exact) return exact;
    const loose = clips.filter((c) => c.id.startsWith(idOrName) || c.name.startsWith(idOrName));
    const [only] = loose;
    if (only && loose.length === 1) return only;
    const known = clips.map((c) => c.id).join(', ') || '(none indexed)';
    throw new Error(`No single clip matches "${idOrName}". Clips: ${known}`);
  }

  async upsertClip(record: ClipRecord): Promise<void> {
    const m = await this.manifest();
    const i = m.clips.findIndex((c) => c.id === record.id);
    if (i === -1) m.clips.push(record);
    else m.clips[i] = record;
    await this.writeJson('manifest.json', m);
  }

  async speech(clipId: ClipId): Promise<Utterance[]> {
    return (await this.readJson<Utterance[]>(join('clips', clipId, 'speech.json'))) ?? [];
  }

  async saveSpeech(clipId: ClipId, utterances: Utterance[]): Promise<void> {
    await this.writeJson(join('clips', clipId, 'speech.json'), utterances);
  }

  async screen(clipId: ClipId): Promise<ScreenData> {
    return (await this.readJson<ScreenData>(join('clips', clipId, 'screen.json'))) ?? { states: [], events: [] };
  }

  async saveScreen(clipId: ClipId, data: ScreenData): Promise<void> {
    await this.writeJson(join('clips', clipId, 'screen.json'), data);
  }

  private async readJson<T>(rel: string): Promise<T | undefined> {
    try {
      return JSON.parse(await readFile(join(this.dir, rel), 'utf8')) as T;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw err;
    }
  }

  /** Write to a temp file, then rename, so a crash never leaves half a JSON file. */
  private async writeJson(rel: string, value: unknown): Promise<void> {
    const path = join(this.dir, rel);
    await mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.tmp`;
    await writeFile(tmp, JSON.stringify(value));
    await rename(tmp, path);
  }
}
