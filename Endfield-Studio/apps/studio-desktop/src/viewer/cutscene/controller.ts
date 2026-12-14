import * as T from 'three';
import type { StageHost } from '../EffScene';
import { type Binding, readModel, readMotion } from './binding';
import { compileScene, type SceneDocument } from './timeline';
import { loadParts, type Sequence } from './behaviors';
import { DialogueVoice } from './voice';

class Slot {
  readonly group = new T.Group();
  original?: Binding;
  replacement?: Binding;
  manual = false;
  version = 0;
  pending = false;
  cancelInsertion() {
    this.version++;
    this.pending = false;
    this.active?.clearInsertion();
  }
  expression = '';
  motion?: { file: string; at: number };
  returning = 0;
  get active() {
    return this.replacement ?? this.original;
  }
  bind(replacement?: Binding) {
    this.cancelInsertion();
    this.active?.root.removeFromParent();
    this.replacement?.dispose();
    this.replacement = replacement;
    this.expression = '';
    if (this.active) this.group.add(this.active.root);
  }
  release() {
    this.manual = false;
    this.returning = 0.35;
  }
  dispose() {
    this.original?.dispose();
    this.replacement?.dispose();
    this.group.removeFromParent();
  }
}

export class CutsceneController {
  readonly timeline: ReturnType<typeof compileScene>;
  readonly slots = new Map<number, Slot>();
  readonly clips = new Map<string, T.AnimationClip>();
  readonly voice = new DialogueVoice();
  voiceActor?: number;
  readonly failures: string[] = [];
  time = 0;
  playing = false;
  auto = true;
  ready = false;
  disposed = false;
  progress = 0;
  private returnPaused = false;
  get frozen() {
    return this.returnPaused || [...this.slots.values()].some((s) => s.active?.insertion?.freeze);
  }
  private finishSolo() {
    if (this.returnPaused && ![...this.slots.values()].some((s) => s.active?.insertion)) {
      this.returnPaused = false;
      this.playing = false;
    }
  }
  private cameraReturn = 0;
  private refresh = 0;
  private forward = new T.Vector3();

  constructor(
    private host: StageHost,
    readonly doc: SceneDocument,
    private redraw: () => void,
    private canvas?: HTMLElement,
  ) {
    this.timeline = compileScene(doc);
    for (const actor of doc.actors) {
      const slot = new Slot();
      host.scene.add(slot.group);
      this.slots.set(actor.index, slot);
    }
    host.controls.addEventListener('start', this.takeCamera);
    canvas?.addEventListener('wheel', this.takeCamera, true);
    host.frame = this.tick;
  }
  get nodeIndex() {
    let i = this.timeline.nodes.length - 1;
    while (i > 0 && this.timeline.nodes[i].start > this.time) i--;
    return i;
  }
  get node() {
    return this.timeline.nodes[this.nodeIndex];
  }

  async load(
    model: (actor: SceneDocument['actors'][number]) => Promise<Binding> = (actor) =>
      readModel(actor, this.host.catalogLighting),
    motion = readMotion,
  ) {
    const tasks: (() => Promise<void>)[] = [];
    for (const actor of this.doc.actors) {
      tasks.push(async () => {
        const original = await model(actor);
        if (this.disposed) return original.dispose();
        const slot = this.slots.get(actor.index)!;
        slot.original = original;
        if (!slot.replacement) slot.group.add(original.root);
      });
    }
    for (const file of this.timeline.clips) {
      tasks.push(async () => {
        const clip = await motion(file);
        if (!this.disposed) this.clips.set(file, clip);
      });
    }
    let done = 0,
      next = 0;
    const worker = async () => {
      while (!this.disposed && next < tasks.length) {
        const task = tasks[next++];
        try {
          await task();
        } catch (error) {
          this.failures.push(String(error));
        }
        if (this.disposed) return;
        this.progress = ++done / tasks.length;
        this.redraw();
      }
    };
    await Promise.all(Array.from({ length: 3 }, worker));
    if (this.disposed) return;
    this.ready = true;
    this.seek(0);
  }

  async insert(
    index: number,
    sequence: Sequence,
    freeze: boolean,
    title: string,
    load = readMotion,
  ) {
    const slot = this.slots.get(index),
      model = slot?.active;
    if (!slot || !model || !sequence.parts.length || this.disposed) return;
    const id = ++slot.version;
    const stale = () => this.disposed || slot.version !== id || slot.active !== model;
    slot.pending = true;
    this.redraw();
    try {
      const sources = await loadParts(
        sequence.parts,
        async (file) => this.clips.get(file) ?? load(file),
        stale,
      );
      if (stale()) return;
      if (!model.insert(sequence, freeze, title, sources)) throw Error('Incompatible action');
      if (!this.playing) this.returnPaused = true;
      this.playing = true;
      this.sample(0);
    } catch (error) {
      if (!stale()) throw error;
    } finally {
      if (!stale()) {
        slot.pending = false;
        this.redraw();
      }
    }
  }
  seekInsertion(index: number, time: number) {
    const layer = this.slots.get(index)?.active?.insertion;
    if (!layer || layer.returning) return;
    layer.seek(time);
    this.sample(0);
    this.redraw();
  }
  releaseInsertion(index: number) {
    const slot = this.slots.get(index);
    if (!slot) return;
    slot.version++;
    slot.pending = false;
    if (this.playing) slot.active?.insertion?.release();
    else slot.active?.clearInsertion();
    this.finishSolo();
    this.sample(0);
    this.redraw();
  }
  overrideMotion(index: number, file: string) {
    const role = this.timeline.roles.find((r) => r.actor.index === index);
    const slot = this.slots.get(index);
    if (!slot || !role || (file && (!role.motions.has(file) || !this.clips.has(file)))) return;
    slot.cancelInsertion();
    this.finishSolo();
    slot.motion = file ? { file, at: this.time } : undefined;
    this.sample(0);
    this.redraw();
  }
  takeCamera = () => {
    if (!this.auto) return;
    this.auto = false;
    this.redraw();
  };
  follow() {
    this.auto = true;
    this.cameraReturn = 0.4;
    this.redraw();
  }
  focus(index: number) {
    const group = this.slots.get(index)?.group;
    if (!group) return;
    this.takeCamera();
    const { controls, camera } = this.host;
    controls.target.copy(group.position);
    controls.target.y += 0.95;
    camera.position.set(0.25, 0.25, 3.2).applyQuaternion(group.quaternion).add(controls.target);
    camera.fov = 38;
    camera.updateProjectionMatrix();
    camera.lookAt(controls.target);
  }
  seek(time: number) {
    for (const slot of this.slots.values()) slot.cancelInsertion();
    this.finishSolo();
    this.time = T.MathUtils.clamp(time, 0, this.timeline.duration);
    if (this.time === this.timeline.duration) this.playing = false;
    this.sample(0);
    this.redraw();
  }
  toggle() {
    if (this.time >= this.timeline.duration && !this.frozen) this.time = 0;
    this.playing = !this.playing;
    this.redraw();
  }
  private tick = (dt: number) => {
    if (this.disposed) return;
    this.finishSolo();
    let advance = 0;
    if (this.playing) {
      const hold = this.frozen;
      if (!hold) {
        advance = Math.min(dt, this.timeline.duration - this.time);
        this.time += advance;
      }
      for (const slot of this.slots.values()) {
        const layer = slot.active?.insertion;
        if (layer && !layer.advance(dt)) slot.active?.clearInsertion();
        slot.active?.advanceEffects(layer ? dt : advance);
      }
      if (!hold && this.time >= this.timeline.duration) {
        this.playing = false;
        for (const slot of this.slots.values()) slot.cancelInsertion();
      }
      this.finishSolo();
    }
    this.sample(dt, advance);
    this.refresh += dt;
    if (this.refresh >= 0.095) {
      this.refresh = 0;
      this.redraw();
    }
  };

  private sample(dt: number, advance = 0) {
    const bounds = this.host.catalogLighting?.actorBounds;
    bounds?.makeEmpty();
    this.host.catalogLighting?.actors.clear();
    for (const role of this.timeline.roles) {
      const slot = this.slots.get(role.actor.index)!;
      const frame = this.timeline.actorAt(role, this.time);
      if (!slot.manual) {
        slot.returning = Math.max(0, slot.returning - dt);
        const blend = slot.returning > 0 ? 1 - Math.exp(-dt * 12) : 1;
        slot.group.position.lerp(frame.position, blend);
        slot.group.quaternion.slerp(frame.quaternion, blend);
      }
      slot.group.visible = slot.manual || frame.visible;
      if (slot.group.visible && slot.active) {
        bounds?.expandByPoint(slot.group.position);
        this.host.catalogLighting?.actors.add(slot.active.root);
      }
      slot.active?.sample(
        this.time,
        this.clips,
        role.actor,
        frame.motion,
        slot.expression || frame.emotion,
        slot.expression ? 1 : frame.weight,
        slot.motion,
      );
    }
    const shot = this.auto && this.timeline.cameraAt(this.time);
    if (shot) {
      const { camera, controls } = this.host;
      this.cameraReturn = Math.max(0, this.cameraReturn - dt);
      const blend = this.cameraReturn > 0 ? 1 - Math.exp(-dt * 12) : 1;
      camera.position.lerp(shot.position, blend);
      camera.quaternion.slerp(shot.quaternion, blend);
      camera.fov = T.MathUtils.lerp(camera.fov, shot.fov, blend);
      camera.updateProjectionMatrix();
      camera.getWorldDirection(this.forward);
      controls.target.copy(camera.position).addScaledVector(this.forward, 2);
    }
    this.host.environment?.sample(this.time);
    const offset = this.time - this.node.start;
    this.voice.sync(this.node.voice, offset, this.playing && !this.frozen);
    const loudness = this.voice.openness(this.node.voice, offset);
    for (const role of this.timeline.roles) {
      const slot = this.slots.get(role.actor.index)!;
      if (!slot.group.visible || !slot.active?.face) continue;
      const frame = this.timeline.actorAt(role, this.time);
      const speaks =
        this.voiceActor === undefined
          ? this.node.voiceActor === role.actor.index
          : this.voiceActor === role.actor.index;
      slot.active.sampleFace(
        dt,
        slot.active.insertion && this.playing ? dt : advance,
        this.host.camera,
        frame.emotion,
        frame.weight,
        speaks ? loudness : 0,
      );
    }
  }

  dispose() {
    this.disposed = true;
    if (this.host.frame === this.tick) this.host.frame = undefined;
    this.host.controls.removeEventListener('start', this.takeCamera);
    this.canvas?.removeEventListener('wheel', this.takeCamera, true);
    for (const slot of this.slots.values()) slot.dispose();
    this.host.catalogLighting?.actors.clear();
    this.clips.clear();
    this.voice.dispose();
  }
}
