import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { orrery } from '../../../scripts/orrery';
import type { EffSceneHandle, StageHost } from '../EffScene';
import { StageDirector } from './director';
import { openAsset } from './assets';

describe('single-file GLB import', () => {
  let file: File;
  beforeAll(async () => {
    vi.stubGlobal(
      'FileReader',
      class {
        result?: ArrayBuffer;
        onloadend!: () => void;
        async readAsArrayBuffer(blob: Blob) {
          this.result = await blob.arrayBuffer();
          this.onloadend();
        }
      },
    );
    file = new File([await orrery()], 'Orrery.glb');
  });
  afterAll(() => vi.unstubAllGlobals());
  it('scrubs independent mesh, camera and morph curves in both directions', async () => {
    const asset = await openAsset(file, 'story');
    expect(asset.selected).toBe(-1);
    expect(asset.duration).toBe(12);
    expect(asset.cameras.map((c) => c.name)).toEqual(['Arc', 'Balcony']);
    const cam = asset.cameras[0];
    const cradle = asset.root.getObjectByName('Cradle')!;
    const gem = asset.root.getObjectByName('Beacon') as T.Mesh;
    asset.sample(3);
    expect(cam.position.x).toBeCloseTo(1.7);
    expect(cradle.quaternion.y).toBeGreaterThan(0.6);
    expect(gem.morphTargetInfluences?.[0]).toBeCloseTo(1);
    asset.sample(9);
    expect(cam.position.x).toBeCloseTo(-1.7);
    asset.sample(0);
    expect(cam.position.x).toBeCloseTo(0);
    expect(cradle.quaternion.y).toBeCloseTo(0);
    expect(gem.morphTargetInfluences?.[0]).toBeCloseTo(0);
    asset.expression = asset.morphs[0];
    asset.sample(0);
    expect(gem.morphTargetInfluences?.[0]).toBe(1);
    asset.expression = '';
    asset.sample(0);
    expect(gem.morphTargetInfluences?.[0]).toBe(0);
    asset.choose(0);
    asset.sample(3);
    expect(cam.position.x).toBeCloseTo(0);
    const parent = new T.Scene();
    parent.add(asset.root);
    asset.dispose();
    expect(parent.children).toHaveLength(0);
  });
  it('only normalizes standalone actors', async () => {
    const actor = await openAsset(file, 'actor');
    expect(actor.selected).toBe(0);
    expect(new T.Box3().setFromObject(actor.root).getSize(new T.Vector3()).y).toBeCloseTo(1.85);
    actor.dispose();
    const set = await openAsset(file, 'set');
    expect(set.root.scale.y).toBe(1);
    expect(set.selected).toBe(-1);
    set.dispose();
  });
  it('preserves a story across mode changes and hands back the live camera at the current frame', async () => {
    vi.stubGlobal('window', { devicePixelRatio: 2 });
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera();
    const controls = Object.assign(new T.EventDispatcher(), { target: new T.Vector3() });
    const host: StageHost = { scene, camera, controls: controls as unknown as StageHost['controls'] };
    const handle = {
      setAudio: vi.fn(),
      setCameraFrozen: vi.fn(),
      setTurntable: vi.fn(),
      setOrthographic: vi.fn(),
      setUseCameraTracks: vi.fn(),
      setCameraLocked: vi.fn(),
      setResolution: vi.fn(),
      renderer: { domElement: { parentElement: null } },
    } as unknown as EffSceneHandle;
    const director = new StageDirector(host, handle, () => {});
    const state = {
      active: false,
      paused: false,
      playing: false,
      currentTime: 0,
      duration: 0,
      timeScale: 1,
      loop: false,
    };
    try {
      const story = await openAsset(file, 'story');
      director.showSelection();
      host.frame!(0.1, state, false);
      expect(director.courier.root.visible).toBe(false);
      expect(director.clock.playing).toBe(false);
      director.replaceActor(story);
      expect(director.waiting).toBe(false);
      director.seek(3);
      director.play(false);
      host.frame!(0.1, state, false);
      expect(camera.position.x).toBeCloseTo(1.7);
      expect(camera.far).toBe(80);
      director.takeOver();
      camera.position.set(0, 1, 5);
      director.seek(9);
      host.frame!(0.1, state, false);
      expect(camera.position.x).toBe(0);
      expect(story.cameras[0].position.x).toBeCloseTo(-1.7);
      director.follow();
      for (let i = 0; i < 16; i++) host.frame!(0.1, state, false);
      expect(camera.position.x).toBeCloseTo(-1.7);
      director.chooseMode('daily');
      expect(director.actor).toBe(story);
      expect(director.clock.duration).toBe(12);
      const set = await openAsset(file, 'set');
      director.replaceSet(set);
      director.chooseMode('show');
      expect(director.set).toBe(set);
    } finally {
      director.dispose();
    }
    expect(scene.children).toHaveLength(0);
    expect(host.frame).toBeUndefined();
  });
  it('rejects unrelated files', async () => {
    await expect(openAsset(new File(['invalid'], 'bad.glb'), 'story')).rejects.toThrow('GLB');
  });
});
