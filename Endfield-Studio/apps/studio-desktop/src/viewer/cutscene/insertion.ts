import * as T from 'three';
import { stepAt, type Sequence } from './behaviors';

// Inserted actions and the authored pose use one mixer. Independent clip
// identities allow two instances of the same gesture at different playheads.
export class Insertion {
  time = 0;
  age = 0;
  readonly duration: number;
  readonly fade: number;
  private remaining?: number;
  private outgoing = new Map<T.AnimationAction, number>();
  private transition = 0;
  private actions = new Map<string, T.AnimationAction>();
  private active = new Set<T.AnimationAction>();
  constructor(
    readonly sequence: Sequence,
    readonly freeze: boolean,
    readonly title: string,
    private mixer: T.AnimationMixer,
    clips: Map<string, T.AnimationClip>,
  ) {
    const last = sequence.parts[sequence.parts.length - 1];
    this.duration = last.at + last.length;
    this.fade = Math.min(0.22, this.duration * 0.25);
    for (const [file, source] of clips) {
      const copy = new T.AnimationClip(source.name, source.duration, source.tracks);
      const action = mixer.clipAction(copy);
      action.setLoop(T.LoopOnce, 1);
      action.clampWhenFinished = true;
      this.actions.set(file, action);
    }
  }
  // Keep only the live, weighted poses across an interruption. Flattening
  // consecutive replacements avoids recursively ticking old sequences.
  inherit(old: Insertion) {
    for (const a of [...old.active, ...old.outgoing.keys()]) {
      const weight = a.getEffectiveWeight();
      if (weight > 0.0001) this.outgoing.set(a, weight);
    }
    old.dispose(this.outgoing);
  }
  seek(time: number) {
    this.time = T.MathUtils.clamp(time, 0, this.duration);
    this.age = this.transition = this.fade;
  }
  get weight() {
    const exit = this.remaining ?? (this.sequence.loop ? this.fade : this.duration - this.time);
    return T.MathUtils.smoothstep(Math.min(exit, this.age), 0, this.fade);
  }
  get returning() {
    return this.remaining !== undefined;
  }
  release() {
    this.remaining ??= Math.min(
      this.fade,
      this.sequence.loop ? Infinity : this.duration - this.time,
    );
  }
  advance(seconds: number) {
    this.transition += seconds;
    if (this.remaining !== undefined) {
      this.remaining = Math.max(0, this.remaining - seconds);
      if (!this.remaining) return false;
    } else this.age += seconds;
    this.time += seconds;
    if (this.sequence.loop) this.time %= this.duration;
    return this.time < this.duration;
  }
  get partIndex() {
    return stepAt(this.sequence, this.time);
  }
  sample() {
    const i = this.partIndex;
    const part = this.sequence.parts[i],
      prev = this.sequence.parts[i - 1];
    const blend = part.fade ? T.MathUtils.smoothstep(this.time - part.at, 0, part.fade) : 1;
    const next = new Set<T.AnimationAction>();
    const drive = (p: typeof part, w: number) => {
      const a = this.actions.get(p.file)!;
      a.play();
      a.paused = true;
      a.enabled = true;
      a.time = Math.min(a.getClip().duration, Math.max(0, this.time - p.at));
      a.setEffectiveWeight(w * this.weight);
      next.add(a);
    };
    if (prev && blend < 1) drive(prev, 1 - blend);
    drive(part, blend);
    for (const action of this.active) if (!next.has(action)) action.stop();
    this.active = next;
    let total = this.weight;
    const tail = 1 - T.MathUtils.smoothstep(this.transition, 0, this.fade);
    for (const [action, weight] of this.outgoing) {
      if (tail === 0) {
        action.stop();
        this.mixer.uncacheAction(action.getClip());
        this.outgoing.delete(action);
      } else {
        action.setEffectiveWeight(weight * tail);
        total += weight * tail;
      }
    }
    return Math.min(1, total);
  }
  dispose(keep?: Map<T.AnimationAction, number>) {
    for (const action of [...this.actions.values(), ...this.outgoing.keys()]) {
      if (keep?.has(action)) continue;
      action.stop();
      this.mixer.uncacheAction(action.getClip());
    }
    this.outgoing.clear();
    this.actions.clear();
    this.active.clear();
  }
}
