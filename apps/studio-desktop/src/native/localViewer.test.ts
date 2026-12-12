import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lastSource, rememberSource } from './localViewer';

describe('macOS startup selection', () => {
  beforeEach(() => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
      getItem: (key: string) => values.get(key) ?? null,
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  it('continues without a saved source when storage is unavailable', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(lastSource()).toBeNull();
    expect(rememberSource({ kind: 'actor', path: '/tmp/body.glb' })).toBe(false);
  });
  it('starts empty and remembers only the selected source path', () => {
    expect(lastSource()).toBeNull();
    const actor = { kind: 'actor' as const, path: '/demo/角色.GLB' };
    expect(rememberSource(actor)).toBe(true);
    expect(lastSource()).toEqual(actor);
    rememberSource({ kind: 'package', path: '/library/preview' });
    expect(lastSource()?.kind).toBe('package');
    rememberSource(null);
    expect(lastSource()).toBeNull();
  });
  it('does not open remote URLs, relative paths or other file types', () => {
    for (const path of ['https://example.invalid/a.glb', '../actor.glb', '/demo/test.zip']) {
      rememberSource({ kind: 'story', path });
      expect(lastSource()).toBeNull();
    }
  });
});
