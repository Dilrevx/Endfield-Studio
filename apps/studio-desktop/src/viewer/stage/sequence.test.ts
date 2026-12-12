import { describe, expect, it } from 'vitest';
import { idleSet, presets, sample, Transport } from './sequence';

describe('stage clock', () => {
  it('preserves the remainder when wrapping and holds the end when repeat is disabled', () => {
    const c = new Transport();
    c.speed = 2;
    c.advance(31);
    expect(c.time).toBe(2);
    c.loop = false;
    c.advance(14);
    expect(c.playing).toBe(false);
    expect(c.time).toBe(30);
    c.seek(6);
    c.advance(1);
    expect(c.time).toBe(6);
    c.seek(-2);
    expect(c.time).toBe(0);
    c.seek(500);
    c.seek(NaN);
    expect(c.time).toBe(30);
  });
  it.each(['show', 'daily'] as const)('keeps %s shots continuous across cue boundaries', (mode) => {
    const { cues, duration } = presets[mode];
    for (const cue of cues) {
      const current = sample(mode, cue.at);
      const prev = sample(mode, cue.at - 1e-4);
      expect(current.action).toBe(cue.action);
      expect(current.weight).toBe(0);
      expect(prev.distance).toBeCloseTo(current.distance, 5);
      expect(prev.yaw).toBeCloseTo(current.yaw, 5);
      expect(prev.height).toBeCloseTo(current.height, 5);
    }
    expect(sample(mode, duration)).toEqual(sample(mode, 0));
  });
  it('selects relaxed idles, preferring loops', () => {
    const clips = ['待机', 'Combat_Idle', 'Relax', '攻击待机', 'jump', 'standby'].map((name, i) => ({
      name,
      file: String(i),
      loop: i > 0,
    }));
    expect(idleSet(clips)).toEqual(['2', '5', '0']);
  });
});
