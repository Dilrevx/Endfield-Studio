import type { CatalogCharacter } from '../../rpc/schema';
import { type DecorAsset, type DecorCatalog, type DecorCue, MotionDecor } from '../motionDecor';
import type { MotionPlayer } from '../motionProgram';
import { readManifest, type Binding } from './binding';

type Manifest = {
  items: (DecorAsset & { n: number })[];
  clips: DecorCatalog['assetClips'];
  hide?: Record<string, Record<string, DecorCue['hide']>>;
};

// Only cues explicitly enabled for a clip may bring an attachment into the scene.
export function decorCatalog(data: Manifest): DecorCatalog {
  const assets: DecorCatalog['assets'] = Object.create(null);
  const assetClips: DecorCatalog['assetClips'] = Object.create(null);
  for (const item of data.items) {
    if (
      !Number.isInteger(item.n) ||
      !/^[a-f0-9]{16}\.bin$/.test(item.file) ||
      !['static', 'deco', 'particles', 'effect'].includes(item.kind)
    )
      continue;
    assets[item.n] = item;
  }
  for (const [file, cues] of Object.entries(data.clips ?? {})) {
    for (const [id, cue] of Object.entries(cues)) {
      if (!assets[id] || cue.shows === false) continue;
      const hide = data.hide?.[file]?.[id] ?? cue.hide;
      if (hide?.some(([start, end]) => start <= 0 && end >= 1)) continue;
      (assetClips[file] ??= Object.create(null))[id] = { ...cue, hide };
    }
  }
  return { assets, assetClips };
}

type Channel = 'deco' | 'decoEffects';

/** Optional, independently cached layers. The body never waits on a prop download. */
export class CatalogAttachments {
  deco = false;
  decoEffects = false;
  pending = false;
  missing = false;
  private serial = 0;
  private disposed = false;
  private sources = new Map<Channel, Promise<MotionDecor>>();
  constructor(
    private model: Binding,
    readonly entry: CatalogCharacter,
    private redraw: () => void,
  ) {}
  private library(channel: Channel) {
    let ready = this.sources.get(channel);
    if (!ready) {
      ready = readManifest(this.entry[channel]!)
        .then((manifest) => {
          if (this.disposed) throw Error('Viewer closed');
          return new MotionDecor(
            this.model.root,
            decorCatalog(manifest),
            this.entry.id,
            false,
            undefined,
            true,
          );
        })
        .catch((e) => {
          this.sources.delete(channel);
          throw e;
        });
      this.sources.set(channel, ready);
    }
    return ready;
  }
  async refresh(player?: MotionPlayer) {
    const id = ++this.serial;
    this.missing = false;
    const channels = (['deco', 'decoEffects'] as const).filter((k) => this[k] && this.entry[k]);
    this.pending = !!player && channels.length > 0;
    this.redraw();
    if (!player) return;
    player.updateDecor(this.deco, this.decoEffects, this.decoEffects);
    if (!channels.length) return;
    const parts = player.program.parts;
    const batches = await Promise.allSettled(
      channels.map(async (k) => {
        const lib = await this.library(k);
        if (id !== this.serial) return [];
        return Promise.all(parts.map((part) => lib.prepare(part.file)));
      }),
    );
    if (id !== this.serial) return;
    this.pending = false;
    const layers = batches.flatMap((batch) => {
      if (batch.status === 'rejected') {
        this.missing = true;
        return [];
      }
      this.missing ||= batch.value.some((p) => p.missing.length > 0);
      return [batch.value];
    });
    player.setDecor(parts.map((_, i) => layers.flatMap((layer) => layer[i]?.decor ?? [])));
    player.updateDecor(this.deco, this.decoEffects, this.decoEffects);
    this.redraw();
  }
  dispose() {
    this.disposed = true;
    this.serial++;
    for (const task of this.sources.values())
      void task.then(
        (lib) => lib.dispose(),
        () => {},
      );
    this.sources.clear();
  }
}
