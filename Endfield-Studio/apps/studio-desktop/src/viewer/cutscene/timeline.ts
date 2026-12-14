import { MathUtils, Quaternion, Vector3 } from 'three';

export interface Pose {
  position: [number, number, number];
  quaternion: [number, number, number, number];
}
export type Actor = Pose & {
  face?: string;
  index: number;
  character: string;
  model: string;
  idle: string | null;
};
type Camera = Pose & {
  kind: 'camera';
  fov: number;
  tween: number;
  drift: Pose | null;
  driftTime: number;
};
export interface Motion {
  kind: 'motion';
  label: string;
  actor: number;
  start: string | null;
  loop: string | null;
  end: string | null;
  state: string;
  speed: number;
}
type Direction = { at: number } & (
  | Camera
  | Motion
  | (Pose & { kind: 'pose'; actor: number })
  | { kind: 'visible'; actor: number; visible: boolean }
  | { kind: 'emotion'; actor: number; tag: string; weight: number }
);
export interface SceneDocument {
  id: string;
  actors: Actor[];
  nodes: {
    id: string;
    duration: number;
    speaker: string;
    voiceActor?: number;
    text: string;
    options: string[];
    voice: string | null;
    actions: Direction[];
  }[];
}

export function transform(pose: Pose) {
  return {
    position: new Vector3().fromArray(pose.position),
    quaternion: new Quaternion().fromArray(pose.quaternion).normalize(),
  };
}

export function compileScene(doc: SceneDocument) {
  let duration = 0;
  const directions: Direction[] = [];
  const nodes = doc.nodes.map((node) => {
    const start = duration;
    duration += node.duration;
    for (const cue of node.actions) directions.push({ ...cue, at: start + cue.at });
    return { ...node, start };
  });
  directions.sort((a, b) => a.at - b.at);
  const shots: {
    at: number;
    cue: Camera;
    from?: ReturnType<typeof transform> & { fov: number };
  }[] = [];
  const roles = doc.actors.map((actor) => {
    const cues = directions.filter((cue) => cue.kind !== 'camera' && cue.actor === actor.index);
    const motions = new Map<string, string>();
    if (actor.idle) motions.set(actor.idle, '');
    for (const cue of cues) {
      if (cue.kind !== 'motion') continue;
      for (const part of ['start', 'loop', 'end'] as const) {
        const file = cue[part];
        if (file && !motions.has(file))
          motions.set(file, [cue.label, part].filter(Boolean).join(' · '));
      }
    }
    return { actor, cues, motions };
  });
  const clips = new Set<string>();
  for (const role of roles) for (const file of role.motions.keys()) clips.add(file);
  for (const cue of directions) {
    if (cue.kind === 'camera') shots.push({ at: cue.at, cue, from: cameraAt(cue.at) });
  }

  function cameraAt(time: number) {
    let index = shots.length - 1;
    while (index >= 0 && shots[index].at > time) index--;
    const shot = shots[index];
    if (!shot) return;
    const { cue, from } = shot;
    const elapsed = time - shot.at;
    const pose = transform(cue);
    let fov = cue.fov;
    if (from && elapsed < cue.tween) {
      const w = 1 - MathUtils.smoothstep(elapsed, 0, cue.tween);
      pose.position.lerp(from.position, w);
      pose.quaternion.slerp(from.quaternion, w);
      fov = MathUtils.lerp(fov, from.fov, w);
    } else if (cue.drift && cue.driftTime > 0) {
      const target = transform(cue.drift);
      const w = MathUtils.smoothstep(elapsed - cue.tween, 0, cue.driftTime);
      pose.position.lerp(target.position, w);
      pose.quaternion.slerp(target.quaternion, w);
    }
    return { ...pose, fov };
  }

  // Evaluate absolute time. Seeking backwards must undo teleports, expressions and visibility.
  function actorAt(role: (typeof roles)[number], time: number) {
    let pose: Pose = role.actor;
    let visible = true;
    let emotion = '',
      weight = 0;
    let motion: (Motion & { at: number }) | undefined;
    for (const cue of role.cues) {
      if (cue.at > time) break;
      if (cue.kind === 'pose') pose = cue;
      if (cue.kind === 'visible') visible = cue.visible;
      if (cue.kind === 'motion') motion = cue;
      if (cue.kind === 'emotion') {
        emotion = cue.tag;
        weight = cue.weight;
      }
    }
    return { ...transform(pose), visible, emotion, weight, motion };
  }
  return { duration, nodes, roles, clips, cameraAt, actorAt };
}
