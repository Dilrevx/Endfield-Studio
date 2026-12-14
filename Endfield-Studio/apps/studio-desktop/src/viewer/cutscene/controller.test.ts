import * as T from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { StageHost } from '../EffScene';
import { Binding } from './binding';
import { CutsceneController } from './controller';
import { compileScene, type Pose, type SceneDocument } from './timeline';

const pose = (x: number): Pose => ({ position: [x, 0, 0], quaternion: [0, 0, 0, 1] });
const scene: SceneDocument = {
  id: 'example',
  actors: [0, 2].map((index) => ({
    ...pose(index),
    index,
    character: 'repeat',
    model: 'same.bin',
    idle: 'idle.bin',
  })),
  nodes: [
    {
      id: '0',
      duration: 2,
      text: '',
      speaker: '',
      options: [],
      voice: null,
      actions: [
        { kind: 'camera', ...pose(2), at: 0, tween: 0, fov: 25, drift: pose(4), driftTime: 2 },
        { kind: 'visible', actor: 0, visible: false, at: 1 },
      ],
    },
    {
      id: '2',
      duration: 4,
      text: 'hello',
      speaker: '',
      options: [],
      voice: null,
      actions: [
        { kind: 'camera', ...pose(8), at: 0, tween: 2, fov: 45, drift: null, driftTime: 0 },
        { kind: 'pose', actor: 0, at: 0, ...pose(6) },
        { kind: 'pose', actor: 2, at: 0, ...pose(3) },
      ],
    },
  ],
};

function create() {
  const host: StageHost = {
    scene: new T.Scene(),
    camera: new T.PerspectiveCamera(),
    controls: Object.assign(new T.EventDispatcher(), {
      target: new T.Vector3(),
    }) as unknown as StageHost['controls'],
  };
  const ctl = new CutsceneController(host, scene, vi.fn());
  const step = (dt: number) =>
    host.frame!(
      dt,
      {
        active: false,
        playing: false,
        paused: false,
        currentTime: 0,
        duration: 0,
        timeScale: 1,
        loop: false,
      },
      false,
    );
  return { host, ctl, step };
}

function model() {
  const root = new T.Group();
  const bone = new T.Bone();
  bone.name = 'pin';
  root.add(bone);
  return new Binding(root, 'sample');
}
const motion = () =>
  new T.AnimationClip('test', 2, [new T.NumberKeyframeTrack('pin.position[x]', [0, 2], [0, 2])]);

describe('cutscene playback', () => {
  it('samples camera drift, interpolates from the previous shot and unwinds state on seek', () => {
    const timeline = compileScene(scene);
    expect(timeline.cameraAt(1)?.position.x).toBeCloseTo(3);
    expect(timeline.cameraAt(3)?.position.x).toBeCloseTo(6);
    expect(timeline.cameraAt(3)?.fov).toBeCloseTo(35);
    expect(timeline.actorAt(timeline.roles[0], 3).visible).toBe(false);
    expect(timeline.actorAt(timeline.roles[0], 0).visible).toBe(true);
    expect(timeline.actorAt(timeline.roles[0], 0).position.x).toBe(0);
  });

  it('advances other slots and restores control to the live timeline', async () => {
    const { host, ctl, step } = create();
    const fetchClip = vi.fn(async () => motion());
    await ctl.load(async () => model(), fetchClip);
    expect(fetchClip).toHaveBeenCalledTimes(1);
    const role = ctl.slots.get(0)!;
    const other = ctl.slots.get(2)!;
    ctl.toggle();
    role.manual = true;
    role.group.position.x = 12;
    host.controls.dispatchEvent({ type: 'start' });
    host.camera.position.x = 17;
    step(2.5);
    expect(ctl.node.text).toBe('hello');
    expect(host.camera.position.x).toBe(17);
    expect(role.group.position.x).toBe(12);
    expect(other.group.position.x).toBe(3);
    expect(other.active!.root.children[0].position.x).toBeCloseTo(0.5);
    ctl.follow();
    role.release();
    step(0.5);
    expect(role.group.position.x).toBe(6);
    expect(host.camera.position.x).toBeCloseTo(6);
    ctl.dispose();
    expect(host.frame).toBeUndefined();
    expect(host.scene.children).toHaveLength(0);
  });

  it('rebinds just one slot and restores the original at the current time', async () => {
    const { ctl } = create();
    await ctl.load(
      async () => model(),
      async () => motion(),
    );
    const a = ctl.slots.get(0)!,
      b = ctl.slots.get(2)!;
    const orig = a.original,
      replacement = model();
    a.bind(replacement);
    ctl.seek(1.25);
    expect(replacement.root.children[0].position.x).toBeCloseTo(1.25);
    expect(b.active).toBe(b.original);
    expect(orig?.root.parent).toBeNull();
    a.bind();
    ctl.seek(0.75);
    expect(a.active).toBe(orig);
    expect(orig?.root.children[0].position.x).toBeCloseTo(0.75);
    expect(replacement.root.parent).toBeNull();
    ctl.dispose();
  });

  it('limits temporary motion to its own slot and resumes from the live clock', async () => {
    const { ctl, step } = create();
    await ctl.load(
      async () => model(),
      async () => motion(),
    );
    const a = ctl.slots.get(0)!,
      b = ctl.slots.get(2)!;
    ctl.seek(1);
    ctl.overrideMotion(0, 'other.bin');
    expect(a.motion).toBeUndefined();
    ctl.overrideMotion(0, 'idle.bin');
    ctl.toggle();
    step(0.3);
    expect(a.active!.root.children[0].position.x).toBeCloseTo(0.3);
    expect(b.active!.root.children[0].position.x).toBeCloseTo(1.3);
    ctl.overrideMotion(0, '');
    expect(a.active!.root.children[0].position.x).toBeCloseTo(1.3);
    ctl.dispose();
  });

  it('drops late models and keeps loading after an unavailable asset', async () => {
    const { ctl, host } = create();
    const assets = [model(), model()];
    const dispose = vi.spyOn(assets[0], 'dispose');
    const load = ctl.load(
      async (a) => assets[a.index / 2],
      async () => motion(),
    );
    ctl.dispose();
    await load;
    expect(dispose).toHaveBeenCalledOnce();
    expect(host.scene.children).toHaveLength(0);
    const second = create().ctl;
    await second.load(
      async (actor) => {
        if (actor.index === 0) throw new Error('missing');
        return model();
      },
      async () => motion(),
    );
    expect(second.ready).toBe(true);
    expect(second.failures).toHaveLength(1);
    expect(second.slots.get(2)?.active).toBeDefined();
    second.dispose();
  });
});

it('advances shader time across motion loops but holds it on pause, seek and clip end', async () => {
  const { ctl, step } = create();
  await ctl.load(
    async () => model(),
    async () => motion(),
  );
  const actor = ctl.slots.get(2)!.active!.root;
  expect(actor.userData.effectTime).toBe(0);
  ctl.toggle();
  step(2.5);
  expect(actor.children[0].position.x).toBeCloseTo(0.5);
  expect(actor.userData.effectTime).toBe(2.5);
  ctl.toggle();
  ctl.seek(5.75);
  step(1);
  expect(actor.userData.effectTime).toBe(2.5);
  ctl.toggle();
  step(1);
  expect(actor.userData.effectTime).toBe(2.75);
  ctl.toggle();
  step(0.25);
  expect(actor.userData.effectTime).toBe(3);
  ctl.dispose();
});

describe('temporary action sequences', () => {
  const sequence = (file = 'incoming', loop = false) => ({
    parts: [{ file, at: 0, offset: 0, length: 1, speed: 1, fade: 0, camera: [] }],
    steps: [0],
    loop,
  });
  const gesture = async () =>
    new T.AnimationClip('incoming', 1, [
      new T.NumberKeyframeTrack('pin.position[x]', [0, 1], [10, 11]),
    ]);
  async function setup() {
    const { ctl, step, host } = create();
    await ctl.load(
      async () => model(),
      async () => motion(),
    );
    const a = ctl.slots.get(0)!,
      b = ctl.slots.get(2)!;
    const x = () => a.active!.root.children[0].position.x;
    return { a, b, ctl, step, x, host };
  }
  it('crossfades into one slot, lets the scene run and restores the current pose at the end', async () => {
    const { ctl, step, x, a, b } = await setup();
    ctl.toggle();
    await ctl.insert(0, sequence(), false, 'test', gesture);
    expect(x()).toBeCloseTo(0);
    step(0.11);
    expect(x()).toBeCloseTo(5.11);
    step(0.3);
    expect(x()).toBeCloseTo(10.41);
    expect(b.active!.root.children[0].position.x).toBeCloseTo(0.41);
    step(0.48);
    expect(x()).toBeCloseTo(5.89);
    step(0.12);
    expect(x()).toBeCloseTo(1.01);
    expect(a.active!.insertion).toBeUndefined();
    expect(ctl.playing).toBe(true);
    ctl.dispose();
  });
  it('freezes all other actors and the shot, then resumes automatically for an active scene', async () => {
    const { ctl, step, x, b, host } = await setup();
    ctl.toggle();
    step(0.25);
    const before = host.camera.position.clone();
    await ctl.insert(0, sequence(), true, 'test', gesture);
    step(0.6);
    expect(ctl.time).toBe(0.25);
    expect(host.camera.position.equals(before)).toBe(true);
    expect(b.active!.root.children[0].position.x).toBeCloseTo(0.25);
    expect(x()).toBeCloseTo(10.6);
    ctl.releaseInsertion(0);
    step(0.11);
    expect(x()).toBeGreaterThan(0.25);
    expect(x()).toBeLessThan(10);
    step(0.16);
    expect(x()).toBeCloseTo(0.25);
    step(0.1);
    expect(ctl.time).toBeCloseTo(0.35);
    ctl.dispose();
  });
  it('previews at a paused frame, can pause a loop and returns to the same paused frame', async () => {
    const { ctl, step, x } = await setup();
    ctl.seek(0.5);
    await ctl.insert(0, sequence('idle.bin', true), false, 'repeat', gesture);
    step(2.3);
    expect(x()).toBeCloseTo(0.3);
    ctl.toggle();
    step(0.5);
    expect(x()).toBeCloseTo(0.3);
    ctl.toggle();
    ctl.releaseInsertion(0);
    step(0.25);
    expect(x()).toBeCloseTo(0.5);
    expect(ctl.playing).toBe(false);
    expect(ctl.time).toBe(0.5);
    ctl.dispose();
  });
  it('discards stale downloads on seek, rebinding and a newer selection', async () => {
    const { ctl, a, step, x } = await setup();
    let resolve!: (value: T.AnimationClip) => void;
    const load = () => new Promise<T.AnimationClip>((done) => (resolve = done));
    const start = () => ctl.insert(0, sequence(), true, 'old', load);
    const first = start();
    ctl.seek(0.15);
    resolve(await gesture());
    await first;
    expect(a.active?.insertion).toBeUndefined();
    const second = start();
    a.bind(model());
    resolve(await gesture());
    await second;
    expect(a.active?.insertion).toBeUndefined();
    const third = start();
    await ctl.insert(0, sequence(), false, 'new', gesture);
    resolve(await gesture());
    await third;
    expect(a.active?.insertion?.title).toBe('new');
    step(0.3);
    expect(x()).toBeCloseTo(10.3);
    await expect(
      ctl.insert(0, sequence(), true, 'bad', async () => new T.AnimationClip('bad', 1, [])),
    ).rejects.toThrow();
    expect(a.active?.insertion?.title).toBe('new');
    ctl.seek(0.75);
    expect(x()).toBeCloseTo(0.75);
    expect(ctl.frozen).toBe(false);
    ctl.dispose();
  });
});

it('keeps the sampled gesture when interrupted and scrubs the new action independently', async () => {
  const { ctl, step } = create();
  await ctl.load(
    async () => model(),
    async () => motion(),
  );
  const a = ctl.slots.get(2)!;
  const x = () => a.active!.root.children[0].position.x;
  const insert = async (value: number) =>
    ctl.insert(
      2,
      {
        parts: [{ file: 'preview', at: 0, offset: 0, length: 1, speed: 1, fade: 0, camera: [] }],
        steps: [0],
        loop: false,
      },
      true,
      'preview',
      async () =>
        new T.AnimationClip('g', 1, [
          new T.NumberKeyframeTrack('pin.position[x]', [0, 1], [value, value + 1]),
        ]),
    );
  ctl.seek(0.4);
  await insert(10);
  step(0.4);
  expect(x()).toBeCloseTo(10.4);
  await insert(20);
  expect(x()).toBeCloseTo(10.4);
  step(0.11);
  expect(x()).toBeCloseTo((10.4 + 20.11) / 2);
  await insert(30);
  expect(x()).toBeCloseTo((10.4 + 20.11) / 2);
  step(0.3);
  expect(x()).toBeCloseTo(30.3);
  ctl.toggle();
  ctl.seekInsertion(2, 0.67);
  expect(x()).toBeCloseTo(30.67);
  expect(ctl.time).toBe(0.4);
  ctl.releaseInsertion(2);
  expect(x()).toBeCloseTo(0.4);
  ctl.dispose();
});
