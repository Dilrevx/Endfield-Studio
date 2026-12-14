import * as T from 'three';
import type { StageHost } from '../EffScene';
import { type Binding, readModel, readMotion } from './binding';
import { compileScene, type SceneDocument } from './timeline';
import { DialogueVoice } from './voice';

class Slot {
  readonly group = new T.Group();
  original?: Binding;
  replacement?: Binding;
  manual = false;
  expression = '';
  motion?: { file: string; at: number };
  returning = 0;
  get active() {
    return this.replacement ?? this.original;
  }
  bind(replacement?: Binding) {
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
  readonly failures: string[] = [];
  time = 0;
  playing = false;
  auto = true;
  ready = false;
  disposed = false;
  progress = 0;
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

  overrideMotion(index: number, file: string) {
    const role = this.timeline.roles.find((r) => r.actor.index === index);
    const slot = this.slots.get(index);
    if (!slot || !role || (file && (!role.motions.has(file) || !this.clips.has(file)))) return;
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
    this.time = T.MathUtils.clamp(time, 0, this.timeline.duration);
    if (this.time === this.timeline.duration) this.playing = false;
    this.sample(0);
    this.redraw();
  }
  toggle() {
    if (this.time >= this.timeline.duration) this.time = 0;
    this.playing = !this.playing;
    this.redraw();
  }
  private tick = (dt: number) => {
    if (this.disposed) return;
    if (this.playing) {
      const previous = this.time;
      this.time = Math.min(this.time + dt, this.timeline.duration);
      for (const slot of this.slots.values()) slot.active?.advanceEffects(this.time - previous);
      if (this.time >= this.timeline.duration) this.playing = false;
    }
    this.sample(dt);
    this.refresh += dt;
    if (this.refresh >= 0.095) {
      this.refresh = 0;
      this.redraw();
    }
  };

  private sample(dt: number) {
    const bounds = this.host.catalogLighting?.actorBounds;
    bounds?.makeEmpty();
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
      if (slot.group.visible && slot.active) bounds?.expandByPoint(slot.group.position);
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
    this.voice.sync(this.node.voice, this.time - this.node.start, this.playing);
  }

  dispose() {
    this.disposed = true;
    if (this.host.frame === this.tick) this.host.frame = undefined;
    this.host.controls.removeEventListener('start', this.takeCamera);
    this.canvas?.removeEventListener('wheel', this.takeCamera, true);
    for (const slot of this.slots.values()) slot.dispose();
    this.clips.clear();
    this.voice.dispose();
  }
}
