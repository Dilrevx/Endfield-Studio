import type { CatalogClip } from '../../rpc/schema';
import type { MotionPart, MotionRecipe } from '../motionProgram';
import type { AnimationClip } from 'three';
import type { compileScene } from './timeline';

export interface Behavior {
  key: string;
  name: string;
  kind: 'scene' | 'dialog' | 'other' | 'parts';
  body: CatalogClip;
  start?: CatalogClip;
  end?: CatalogClip;
}

export type Choice = { key: string; count: number };
export type Sequence = MotionRecipe & { steps: number[] };
export type SavedSequence = { name: string; choices: Choice[] };

export function actionName(name: string) {
  return name
    .toLowerCase()
    .replace(/^a_actor_[^_]+_/, '')
    .replace(/^dialog_(virtual_)?(single_|state_)?/, '');
}

// Match only exact siblings within the same source. Never borrow an exit from
// another variant. Ambiguous, standalone and partial clips stay individually accessible.
export function groupBehaviors(clips: CatalogClip[]): Behavior[] {
  const groups = new Map<string, Partial<Record<'start' | 'loop' | 'end', CatalogClip | null>>>();
  const singles: Behavior[] = [];
  const valid = clips.filter((c) => c.file && Number.isFinite(c.duration) && c.duration > 0);
  for (const clip of valid) {
    const m = /^(.+)_(start|loop|end)$/i.exec(clip.name);
    if (!m) continue;
    const k = clip.source + '/' + m[1].toLowerCase();
    const g = groups.get(k) ?? {};
    const slot = m[2].toLowerCase() as 'start' | 'loop' | 'end';
    g[slot] = g[slot] === undefined ? clip : null;
    groups.set(k, g);
  }
  const bundled = new Set<string>();
  for (const g of groups.values()) {
    if (!g.loop || !g.start || !g.end) continue;
    const { loop: body, start, end } = g;
    singles.push({
      key: 'group/' + body.file,
      name: actionName(body.name).replace(/_loop$/, ''),
      body,
      start,
      end,
      kind: body.source === 'dialog' ? 'dialog' : 'other',
    });
    for (const clip of [body, start, end]) bundled.add(clip.file);
  }
  for (const body of valid) {
    if (bundled.has(body.file)) continue;
    singles.push({
      key: 'clip/' + body.file,
      name: actionName(body.name),
      body,
      kind: body.source === 'dialog' ? 'dialog' : 'other',
    });
  }
  const order = [
    'idle_nod',
    'idle_shake',
    'idle_talkhands',
    'wave',
    'think1',
    'scratchhead',
    'introduction',
    'surprise',
    'chesthugging',
    'akimbo1',
    'idle_loop',
  ];
  const rank = (b: Behavior) => (order.indexOf(b.name) < 0 ? order.length : order.indexOf(b.name));
  return singles.sort((a, b) => rank(a) - rank(b));
}

// Expose the individual segments in a separate filter for custom edits.
export function segments(groups: Behavior[]): Behavior[] {
  return groups.flatMap((b) =>
    b.start && b.end
      ? [b.start, b.body, b.end].map((body) => ({
          key: 'part/' + body.file,
          name: actionName(body.name),
          body,
          kind: 'parts' as const,
        }))
      : [],
  );
}

// Reuse the scene's own montage links even if a character has no catalog entry.
export function sceneBehaviors(
  role: ReturnType<typeof compileScene>['roles'][number],
  clips: Map<string, AnimationClip>,
) {
  const result = new Map<string, Behavior>();
  function get(file: string | null, name: string, loop: boolean): CatalogClip | undefined {
    if (!file) return;
    const duration = clips.get(file)?.duration;
    if (!duration || duration <= 0) return;
    return { name, file, source: 'scene', duration, loop };
  }
  for (const cue of role.cues) {
    if (cue.kind !== 'motion') continue;
    const name = actionName(cue.label || '');
    const start = get(cue.start, name, false),
      loop = get(cue.loop, name, true),
      end = get(cue.end, name, false);
    const body = loop ?? end ?? start;
    if (!body) continue;
    const key = 'scene/' + [start?.file, loop?.file, end?.file].join('/');
    result.set(key, {
      key,
      name: name || 'scene ' + (result.size + 1),
      body,
      kind: 'scene',
      start: loop ? start : undefined,
      end: loop ? end : undefined,
    });
  }
  const idle = get(role.actor.idle, 'idle_loop', true);
  if (idle)
    result.set('idle', {
      key: 'scene/idle/' + idle.file,
      name: 'idle_loop',
      kind: 'scene',
      body: idle,
    });
  return Array.from(result.values());
}

// Store identifiers, never URLs or media. Only resolve against the current actor's list.
export function restoreChoices(
  value: unknown,
  available: Map<string, Behavior>,
): Choice[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > 32) return;
  if (
    !value.every(
      (c) => c && available.has(c.key) && Number.isInteger(c.count) && c.count >= 1 && c.count <= 8,
    )
  )
    return;
  return value.map(({ key, count }) => ({ key, count }));
}

export function compose(actions: Map<string, Behavior>, choices: Choice[], loop = false): Sequence {
  const parts: MotionPart[] = [],
    steps: number[] = [];
  function add(clip: CatalogClip, index: number) {
    const prev = parts.at(-1);
    const fade =
      prev && prev.file !== clip.file
        ? Math.min(steps.at(-1) === index ? 0.075 : 0.2, prev.length * 0.25, clip.duration * 0.25)
        : 0;
    const at = prev ? prev.at + prev.length - fade : 0;
    parts.push({
      file: clip.file,
      at,
      offset: 0,
      length: clip.duration,
      speed: 1,
      fade,
      camera: [],
    });
    steps.push(index);
  }
  choices.forEach(({ key, count }, i) => {
    const action = actions.get(key)!;
    if (action.start) add(action.start, i);
    for (let n = 0; n < count; n++) add(action.body, i);
    if (action.end) add(action.end, i);
  });
  return { parts, steps, loop };
}

// Fetch a sequence as one operation, retaining the previous player until all
// unique sources are ready. A new selection stops scheduling further work.
export async function loadParts(
  parts: MotionPart[],
  load: (file: string) => Promise<AnimationClip>,
  stale: () => boolean,
) {
  const files = [...new Set(parts.map((p) => p.file))];
  const sources = new Map<string, AnimationClip>();
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && !stale() && next < files.length) {
      const file = files[next++];
      try {
        sources.set(file, await load(file));
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, files.length) }, worker));
  return sources;
}

export function stepAt(sequence: Sequence, time: number) {
  let index = sequence.parts.length - 1;
  while (index > 0 && sequence.parts[index].at > time) index--;
  return index;
}
