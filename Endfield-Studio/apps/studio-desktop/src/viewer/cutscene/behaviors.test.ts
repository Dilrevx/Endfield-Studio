import { describe, it, expect } from 'vitest';
import * as T from 'three';
import {
  compose,
  groupBehaviors,
  restoreChoices,
  sceneBehaviors,
  segments,
  stepAt,
  loadParts,
} from './behaviors';
import { compileScene } from './timeline';

const clip = (suffix: string, source = 'dialog', file = suffix) => ({
  name: 'A_actor_bot_dialog_virtual_state_' + suffix,
  file,
  source,
  duration: 1,
  loop: suffix.endsWith('_loop'),
});
const trio = ['think_start', 'think_loop', 'think_end'].map((s) => clip(s));
describe('behavior groups', () => {
  it('requires an unambiguous match within one source and retains every unmatched file', () => {
    const items = groupBehaviors([...trio, clip('think_loop', 'other', 'alt'), clip('think2_end')]);
    expect(items).toHaveLength(3);
    expect(segments(items).map((x) => x.body.file)).toEqual([
      'think_start',
      'think_loop',
      'think_end',
    ]);
    expect(items.filter((x) => x.start && x.end).map((x) => x.name)).toEqual(['think']);
    expect(groupBehaviors([...trio, clip('think_start', 'dialog', 'again')])).toHaveLength(4);
    expect(groupBehaviors([clip('start'), clip('think_loop'), clip('think_end')])).toHaveLength(3);
  });
  it('repeats the middle only, orders steps and caps transition overlap on short clips', () => {
    const list = groupBehaviors([...trio, { ...clip('nod'), duration: 0.12 }]);
    const [think, nod] = list;
    const seq = compose(new Map(list.map((a) => [a.key, a])), [
      { key: think.key, count: 2 },
      { key: nod.key, count: 1 },
    ]);
    expect(seq.parts.map((p) => p.file)).toEqual([
      'think_start',
      'think_loop',
      'think_loop',
      'think_end',
      'nod',
    ]);
    expect(seq.steps).toEqual([0, 0, 0, 0, 1]);
    expect(seq.parts[2].fade).toBe(0);
    expect(seq.parts[4].fade).toBeCloseTo(0.03);
    expect(stepAt(seq, seq.parts[4].at)).toBe(4);
    expect(stepAt(seq, 0)).toBe(0);
  });
  it('rejects a partial or stale saved sequence without guessing replacements', () => {
    const [action] = groupBehaviors(trio);
    const items = new Map([[action.key, action]]);
    const good = { key: action.key, count: 3 };
    expect(restoreChoices([good], items)).toEqual([good]);
    for (const bad of [
      null,
      [],
      [good, { ...good, key: 'other' }],
      [{ ...good, count: 0 }],
      [{ ...good, count: 0.5 }],
      Array(33).fill(good),
    ])
      expect(restoreChoices(bad, items)).toBeUndefined();
  });
  it('resolves the scene’s own cues without a role catalog, ignoring missing tracks', () => {
    const timeline = compileScene({
      id: 'a',
      actors: [
        {
          character: 'robot',
          model: 'bot',
          idle: null,
          index: 2,
          position: [0, 0, 0],
          quaternion: [0, 0, 0, 1],
        },
      ],
      nodes: [
        {
          id: '1',
          text: '',
          options: [],
          voice: null,
          speaker: '',
          duration: 10,
          actions: [
            {
              kind: 'motion',
              at: 0,
              actor: 2,
              label: 'think',
              start: 'a',
              loop: 'b',
              end: 'c',
              state: 'start',
              speed: 1,
            },
            {
              kind: 'motion',
              at: 1,
              actor: 2,
              label: 'think',
              start: 'a',
              loop: 'b',
              end: 'c',
              state: 'end',
              speed: 1,
            },
          ],
        },
      ],
    });
    const motions = new Map(['a', 'b', 'c'].map((f) => [f, new T.AnimationClip(f, 1, [])]));
    const results = sceneBehaviors(timeline.roles[0], motions);
    expect(results).toHaveLength(1);
    expect(results[0].start?.file).toBe('a');
    expect(results[0].body.file).toBe('b');
    expect(results[0].end?.file).toBe('c');
    motions.clear();
    expect(sceneBehaviors(timeline.roles[0], motions)).toEqual([]);
  });
});

it('deduplicates repeated parts and stops launching downloads after cancellation', async () => {
  const list = groupBehaviors(['nod', 'talk', 'stretch', 'walk'].map((s) => clip(s)));
  const queue = compose(
    new Map(list.map((a) => [a.key, a])),
    list.map((a) => ({ key: a.key, count: 3 })),
  );
  let stale = false;
  const calls: string[] = [];
  await loadParts(
    queue.parts,
    async (file) => {
      calls.push(file);
      await Promise.resolve();
      stale = true;
      return new T.AnimationClip(file, 1, []);
    },
    () => stale,
  );
  expect(calls).toHaveLength(3);
  expect(new Set(calls).size).toBe(3);
});
