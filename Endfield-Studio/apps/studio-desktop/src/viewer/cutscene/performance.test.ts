import * as T from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { StageHost } from '../EffScene';
import { Binding } from './binding';
import { cameraPages, CatalogPerformance, singleClip } from './performance';
import { CatalogEnvironment, type EnvironmentAsset } from './environment';

function host(): StageHost {
  return {
    scene: new T.Scene(),
    camera: new T.PerspectiveCamera(30, 16 / 9),
    controls: Object.assign(new T.EventDispatcher(), {
      target: new T.Vector3(),
    }) as unknown as StageHost['controls'],
  };
}
function clip(name: string) {
  return new T.AnimationClip(name, 2, [
    new T.NumberKeyframeTrack('bone.position[x]', [0, 2], [0, 2]),
  ]);
}
function setup(load = async (name: string) => clip(name)) {
  const stage = host();
  const root = new T.Group();
  const bone = new T.Bone();
  bone.name = 'bone';
  root.add(bone);
  const model = new Binding(root, 'test');
  const ctl = new CatalogPerformance(stage, model, vi.fn(), undefined, load);
  const step = (dt: number) =>
    stage.frame!(
      dt,
      {
        active: false,
        paused: false,
        playing: false,
        duration: 0,
        currentTime: 0,
        timeScale: 1,
        loop: false,
      },
      false,
    );
  return { ctl, model, stage, bone, step };
}

const startPose = [0, 1, 4, 0, 0, 0, 1, 20];
const endPose = [1, 1, 3, 0, 0, 0, 1, 40];
const intro = {
  parts: [
    ...singleClip('intro', 2).parts,
    { ...singleClip('tail', 2).parts[0], at: 1.5, fade: 0.5 },
  ],
  loop: true,
  loopTail: true,
};
describe('catalog sequences', () => {
  it('crossfades at the menu exit, repeats only the tail, and samples the clock at playback speed', async () => {
    const { ctl, stage, bone, model, step } = setup();
    const sample = vi.fn();
    stage.environment = { sample };
    await ctl.select('@react', intro);
    ctl.speed(2);
    step(0.875);
    expect(bone.position.x).toBeCloseTo(1);
    step(1);
    expect(ctl.player?.time).toBeCloseTo(1.75);
    expect(bone.position.x).toBeCloseTo(0.25);
    expect(model.root.userData.effectTime).toBeCloseTo(3.75);
    expect(sample).toHaveBeenLastCalledWith(3.75);
    ctl.toggle();
    ctl.seek(0.25);
    step(5);
    expect(bone.position.x).toBeCloseTo(0.25);
    expect(sample).toHaveBeenLastCalledWith(0.25);
    expect(model.root.userData.effectTime).toBeCloseTo(3.75);
    ctl.dispose();
    expect(stage.frame).toBeUndefined();
  });

  it('selects the exit of the previous page and follows a timed camera until input takes over', async () => {
    const { ctl, stage, step } = setup();
    ctl.setCameraPages({
      poses: { overview: startPose, skill: endPose },
      moves: { overview_skill: [...startPose, ...endPose] },
      rate: 1,
    });
    const skill = {
      ...intro,
      routes: { overview: singleClip('via-overview', 2).parts },
    };
    expect(ctl.partsFor('@skill', skill)[0].file).toBe('via-overview');
    await ctl.select('@skill', skill);
    expect(ctl.player?.part.file).toBe('via-overview');
    expect(ctl.partsFor('@skill', skill)).toBe(ctl.player?.program.parts);
    step(0.5);
    expect(stage.camera.position.x).toBeCloseTo(0.5);
    expect(stage.camera.fov).toBeCloseTo(30);
    stage.controls.dispatchEvent({ type: 'start' });
    stage.camera.position.x = 5;
    step(0.7);
    expect(stage.camera.position.x).toBe(5);
    ctl.followCamera();
    expect(stage.camera.position.x).toBeCloseTo(1);
    ctl.seek(0);
    expect(stage.camera.position.x).toBeCloseTo(0);
    await ctl.select('@skill', skill);
    expect(ctl.partsFor('@skill', skill)[0].file).toBe('intro');
    ctl.dispose();
  });

  it('allows invalid or absent camera data and ends a single pass at its final pose', async () => {
    const pages = cameraPages({
      rate: 0,
      poses: { bad: [1], nan: [...startPose.slice(0, -1), NaN], overview: startPose },
      moves: { bad: [0, 1, 1, 0, 0, 0, 0, 27] },
    });
    expect(Object.keys(pages.poses)).toEqual(['overview']);
    expect(pages.rate).toBe(30);
    expect(Object.keys(pages.moves)).toHaveLength(0);
    const { ctl, step, bone } = setup();
    await ctl.select('one', { ...singleClip('one', 2), loop: false });
    step(2.1);
    expect(ctl.player?.paused).toBe(true);
    expect(bone.position.x).toBe(2);
    ctl.toggle();
    step(0.1);
    expect(bone.position.x).toBeCloseTo(0.1);
    ctl.dispose();
  });

  it('ignores stale downloads and keeps playing after a rejected selection', async () => {
    let finish!: (c: T.AnimationClip) => void;
    const pending = new Promise<T.AnimationClip>((resolve) => {
      finish = resolve;
    });
    const { ctl, step } = setup(async (name) => {
      if (name === 'slow') return pending;
      if (name === 'bad') throw Error('offline');
      return clip(name);
    });
    const stale = ctl.select('slow', singleClip('slow', 2));
    await ctl.select('fast', singleClip('fast', 2));
    finish(clip('slow'));
    await stale;
    await expect(ctl.select('bad', singleClip('bad', 2))).rejects.toThrow('offline');
    step(0.5);
    expect(ctl.file).toBe('fast');
    expect(ctl.player?.time).toBe(0.5);
    expect(ctl.pending).toBe('');
    ctl.dispose();
  });
});

describe('shared environments', () => {
  it('preserves the current environment on errors and disposes late assets after cancellation', async () => {
    const stage = host();
    const asset = () => {
      const root = new T.Group();
      return { root, sample: vi.fn(), dispose: vi.fn(() => root.removeFromParent()) };
    };
    const current = asset(),
      late = asset();
    let finish!: (a: EnvironmentAsset) => void;
    const pending = new Promise<EnvironmentAsset>((resolve) => {
      finish = resolve;
    });
    const env = new CatalogEnvironment(stage, async (choice) => {
      if (choice === 'day') return current;
      if (choice === 'studio') throw Error('offline');
      if (choice === 'night') return pending;
    });
    env.sample(2);
    await env.change('day');
    expect(current.sample).toHaveBeenLastCalledWith(2, true);
    await expect(env.change('studio')).rejects.toThrow('offline');
    expect(env.choice).toBe('day');
    expect(current.root.parent).toBe(stage.scene);
    const slow = env.change('night');
    await env.change('plain');
    finish(late);
    await slow;
    expect(current.dispose).toHaveBeenCalledOnce();
    expect(late.dispose).toHaveBeenCalledOnce();
    expect(stage.scene.children).toHaveLength(0);
    env.dispose();
    expect(stage.environment).toBeUndefined();
  });
});
