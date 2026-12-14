import { it, expect } from 'vitest';
import { parseScript, branch, current, Rehearsal, beat, opening } from './script';
it('plays through to an unhurried idle with no input', () => {
  const r = new Rehearsal();
  r.tick(40);
  expect(current(r.active).action).toBe('warm');
  expect(r.canUndo).toBe(true);
  r.undo();
  expect(current(r.active).action).toBe('hug');
});
it('keeps the preview clock and the story clock independent', () => {
  const r = new Rehearsal();
  r.tick(3);
  r.audition('dance');
  r.tick(12);
  r.audition('hug');
  r.tick(0.6);
  expect(r.live.elapsed).toBe(3);
  r.audition();
  expect(r.active).toBe(r.live);
  r.audition('hug');
  r.tick(1);
  r.play(branch('hug'));
  expect(r.live.elapsed).toBe(1);
});
it('rewinds across separate interventions including position, and waits for a choice', () => {
  const r = new Rehearsal();
  r.tick(6);
  const t = structuredClone(r.live);
  r.play(branch('shy'), -0.4);
  r.tick(11);
  r.play(branch('dance'), 0.4);
  r.undo();
  expect(r.active.offset).toBe(-0.4);
  r.undo();
  r.tick(10);
  expect(r.active).toEqual(t);
  r.undo();
  expect(r.active.index).toBe(0);
  expect(r.canUndo).toBe(false);
});
it('does not mutate the default script when playing a variation', () => {
  const def = opening();
  const r = new Rehearsal(def);
  r.play(branch('out'));
  r.tick(4);
  expect(def).toEqual(opening());
});
it('accepts ordered language and portable lists', () => {
  const actions = (s: string) => parseScript(s).beats.map((b) => b.action);
  expect(actions('先害羞一下，再抱紧点，最后一起出去玩')).toEqual(['shy', 'hug', 'out']);
  expect(actions('先躲雨再抱在一起')).toEqual(['cold', 'hug']);
  expect(actions('["invite","hug"]')).toEqual(['invite', 'hug']);
  expect(actions('慢慢跳一段舞，然后一起散步')).toEqual(['dance', 'out']);
  expect(actions('别抱了')).toEqual(['listen']);
  expect(actions("don't hug")).toEqual(['listen']);
  expect(actions('不要跳舞')).toEqual([]);
  expect(actions('跳舞，然后去吃饭')).toEqual([]);
  expect(actions('["dance", 5]')).toEqual([]);
  expect(parseScript('dance, '.repeat(13)).error).toBe('tooLong');
  expect(parseScript('跳一段慢舞').beats[0].speed).toBeLessThan(1);
  expect(parseScript('dance').beats).toEqual([expect.objectContaining({ action: 'dance' })]);
  expect(parseScript('抱抱').beats).toEqual([beat('hug')]);
});
it('treats weather as one opening cue and supports going back before any user decision', () => {
  const r = new Rehearsal(parseScript('两个人在屋檐下躲雨，天气很冷，抱在一起').beats);
  expect(r.active.beats.map((b) => b.action)).toEqual(['cold', 'hug']);
  r.tick(6);
  expect(r.canUndo).toBe(true);
  r.undo();
  expect(current(r.active).action).toBe('cold');
  expect(r.active.elapsed).toBe(0);
});

it('carries wall time across a change in tempo', () => {
  const r = new Rehearsal([beat('dance', 0.5), beat('out', 1.25)]);
  r.tick(17);
  expect(r.live.elapsed).toBeCloseTo(1.25);
});
it('uses the same steps for the same dance instruction, with variants for different phrases', () => {
  const dance = (s: string) => parseScript(s).beats[0];
  expect(dance('跳一段慢舞')).toEqual(dance('跳一段慢舞'));
  expect(dance('跳一段慢舞').seed).not.toEqual(dance('跳一段欢快的舞').seed);
});
