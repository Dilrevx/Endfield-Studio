export type Mode = 'show' | 'daily';
export type Setting = 'night' | 'day';
export type Gesture = 'float' | 'greet' | 'look' | 'spin' | 'doze' | 'reach';
export type Mood = 'auto' | 'smile' | 'sleep' | 'wonder';
export interface Cue {
  at: number;
  action: Gesture;
  // Subject-relative distance, orbit angle and vertical offset.
  shot: [number, number, number];
}

const show: Cue[] = [
  { at: 0, action: 'float', shot: [4.9, -0.38, 0.52] },
  { at: 5, action: 'greet', shot: [3.15, 0.14, 0.26] },
  { at: 10, action: 'look', shot: [2.42, 0.51, 0.02] },
  { at: 15, action: 'reach', shot: [3.7, -0.28, -0.25] },
  { at: 20, action: 'spin', shot: [5.4, 0.55, 1.12] },
  { at: 25, action: 'greet', shot: [3.4, -0.17, 0.24] },
];
const daily: Cue[] = [
  { at: 0, action: 'float', shot: [4.3, -0.12, 0.43] },
  { at: 9, action: 'look', shot: [4, 0.2, 0.3] },
  { at: 17, action: 'greet', shot: [3.7, 0.12, 0.2] },
  { at: 23, action: 'doze', shot: [4.45, -0.33, 0.42] },
  { at: 38, action: 'reach', shot: [4.12, -0.18, 0.3] },
  { at: 45, action: 'look', shot: [3.85, 0.09, 0.04] },
  { at: 52, action: 'float', shot: [4.15, 0.16, 0.3] },
];

export const presets = { show: { duration: 30, cues: show }, daily: { duration: 60, cues: daily } };
export const smooth = (v: number) => {
  const x = Math.max(0, Math.min(1, v));
  return x * x * (3 - 2 * x);
};
export function sample(mode: Mode, time: number) {
  const { duration, cues } = presets[mode];
  const t = ((time % duration) + duration) % duration;
  const index = cues.filter((cue) => cue.at <= t).length - 1;
  const cue = cues[index];
  const next = cues[index + 1] ?? cues[0];
  const length = (next.at || duration) - cue.at;
  const local = t - cue.at;
  const blend = smooth(local / length);
  const [distance, yaw, height] = cue.shot.map((x, i) => x + (next.shot[i] - x) * blend);
  return {
    action: cue.action,
    index,
    local,
    length,
    distance,
    yaw,
    height,
    weight: smooth(Math.min(local, length - local) / 0.85),
  };
}

/** One transport for the procedural stage and local GLBs. A package can supply its own clock. */
export class Transport {
  mode: Mode = 'show';
  time = 0;
  playing = true;
  speed = 1;
  loop = true;
  duration = presets.show.duration;
  seek(t: number) {
    if (Number.isFinite(t)) this.time = Math.min(this.duration, Math.max(0, t));
  }
  advance(dt: number) {
    if (!this.playing || !Number.isFinite(dt) || dt <= 0) return;
    this.time += dt * this.speed;
    if (this.time >= this.duration) {
      if (this.loop) this.time %= this.duration;
      else {
        this.time = this.duration;
        this.playing = false;
      }
    }
  }
}

/** Prefer the authored idle set and exclude unrelated one-shots even when names are localized. */
export function isIdle(name: string) {
  return (
    /idle|relax|standby|wait|待机|休息|放松/i.test(name) &&
    !/battle|combat|attack|fight|战斗|攻击/i.test(name)
  );
}

export function idleSet(clips: { file: string; name: string; loop: boolean }[]) {
  return clips
    .filter((c) => isIdle(c.name + ' ' + c.file))
    .sort((a, b) => Number(b.loop) - Number(a.loop))
    .map((c) => c.file);
}
