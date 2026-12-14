import * as T from 'three';
import { studioFileUrl } from '../../files/studioFileUrl';
import { call } from '../../rpc/client';
import { loadClip } from '../animation';
import { loadStudioGltf } from '../motionDecor';
import { prepareCatalogMaterials } from './catalogMaterials';
import { openAsset } from '../stage/assets';
import { disposeTree } from '../stage/objects';
import type { CatalogLighting } from './catalogLighting';
import type { Actor, Motion } from './timeline';

interface Ref {
  rootId: string;
  relativePath: string;
}

export async function assetUrl(kind: 'clips' | 'audio' | 'data', file: string) {
  const ref = await call<Ref>('viewer.motionAsset', { kind, file });
  return studioFileUrl(ref.rootId, ref.relativePath);
}

export async function readMotion(file: string) {
  const { clip, nodes } = await loadClip(await assetUrl('clips', file));
  disposeTree(nodes);
  return clip;
}

export async function readModel(actor: Pick<Actor, 'model' | 'character'>, rig?: CatalogLighting) {
  const gltf = await loadStudioGltf('models', actor.model);
  const releaseMaterials = await prepareCatalogMaterials(gltf, actor.character, rig);
  return new Binding(gltf.scene, actor.character, undefined, () => {
    disposeTree(gltf.scene);
    releaseMaterials();
  });
}

export async function readReplacement(file: File) {
  const asset = await openAsset(file, 'actor');
  asset.choose(asset.animations.length);
  return new Binding(asset.root, file.name, asset.animations[0], () => asset.dispose());
}

/** A mixer belongs to one cast slot. Never share skeletons or mutable animation state. */
export class Binding {
  private mixer: T.AnimationMixer;
  private current?: T.AnimationAction;
  private adapted = new Map<T.AnimationClip, T.AnimationClip | null>();
  private morphs = new Map<string, { values: number[]; index: number; rest: number }[]>();
  private lastEmotion = '';
  private names = new Set<string>();
  constructor(
    readonly root: T.Object3D,
    readonly label: string,
    private fallback?: T.AnimationClip,
    private release?: () => void,
  ) {
    this.mixer = new T.AnimationMixer(root);
    root.userData.effectTime = 0;
    root.traverse((obj) => {
      if (obj.name) this.names.add(obj.name);
      if (!(obj instanceof T.Mesh) || obj.material.userData?.isOutline) return;
      obj.frustumCulled = false;
      const values = obj.morphTargetInfluences;
      if (!values) return;
      for (const [key, index] of Object.entries(obj.morphTargetDictionary ?? {})) {
        const name = key.toLowerCase();
        const list = this.morphs.get(name) ?? [];
        list.push({ values, index, rest: values[index] });
        this.morphs.set(name, list);
      }
    });
  }
  get expressions() {
    return Array.from(this.morphs.keys());
  }

  private compatible(source?: T.AnimationClip) {
    if (!source) return;
    if (!this.adapted.has(source)) {
      const tracks = source.tracks.filter((track) => {
        const node = T.PropertyBinding.parseTrackName(track.name).nodeName;
        return node && this.names.has(node);
      });
      this.adapted.set(
        source,
        tracks.length ? new T.AnimationClip(source.name, source.duration, tracks) : null,
      );
    }
    return this.adapted.get(source);
  }

  // UV scrolling follows elapsed playback. Seeking or wrapping a skeletal
  // clip must not rewind the material's phase.
  advanceEffects(seconds: number) {
    this.root.userData.effectTime += seconds;
  }

  sample(
    time: number,
    clips: Map<string, T.AnimationClip>,
    actor: Pick<Actor, 'idle'>,
    cue: (Motion & { at: number }) | undefined,
    emotion: string,
    weight: number,
    override?: { file: string; at: number },
  ) {
    for (const m of this.morphs.get(this.lastEmotion) ?? []) m.values[m.index] = m.rest;
    const get = (key: string | null) => (key ? this.compatible(clips.get(key)) : null);
    const idle = get(actor.idle);
    let source = idle;
    let local = time;
    if (cue) {
      const t = (time - cue.at) * cue.speed;
      const start = cue.state === 'start' && get(cue.start);
      const loop = cue.state !== 'end' && get(cue.loop);
      const end = get(cue.end);
      if (start && t < start.duration) {
        source = start;
        local = t;
      } else if (loop) {
        source = loop;
        local = t - (start ? start.duration : 0);
      } else if (end && t < end.duration && !start) {
        source = end;
        local = t;
      }
    }
    if (override) {
      source = get(override.file);
      local = time - override.at;
    }
    source ??= this.fallback;
    if (source !== this.current?.getClip()) {
      this.current?.stop();
      this.current = source ? this.mixer.clipAction(source).reset().play() : undefined;
    }
    if (source && this.current) {
      this.current.time = T.MathUtils.euclideanModulo(local, source.duration || 1);
      this.mixer.update(0);
    }
    this.lastEmotion = emotion.toLowerCase();
    for (const m of this.morphs.get(this.lastEmotion) ?? []) {
      m.rest = m.values[m.index];
      m.values[m.index] = weight;
    }
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.root.removeFromParent();
    if (this.release) this.release();
    else disposeTree(this.root);
  }
}
