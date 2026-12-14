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
