import { it, expect, describe, vi } from 'vitest';
import * as T from 'three';
import type { WarfarinFaceRigData } from '../faceRig';
import { LiveFace } from './liveFace';
import { dialogueOpenness } from './voice';
import { CatalogAttachments, decorCatalog } from './attachments';
import { Binding } from './binding';
import * as bindings from './binding';
import { FootContacts } from './contact';
import type { MotionPlayer } from '../motionProgram';
import type { CatalogCharacter } from '../../rpc/schema';

function fixture() {
  const head = new T.Bone(),
    iris = new T.Bone(),
    jaw = new T.Bone();
  head.name = 'Bip001_Head';
  iris.name = 'faceLfIrisJoint';
  jaw.name = 'Jaw';
  head.add(iris, jaw);
  jaw.position.set(0.1, 0.2, 0.3);
  const data: WarfarinFaceRigData = {
    bones: [iris.name, jaw.name],
    base: [
      [0, 0, 0, 0, 0, 0, 1, 1, 1],
      [0, 0, 0, 0, 0, 0, 1, 1, 1],
    ],
    ctrls: {
      smile: [[1, 0.02, 0, 0, 10, 0, 0]],
      mouth_a_normal_ctrl: [[1, 0, -0.04, 0, 0, 0, 0]],
      eye_offset_l_L_ctrl: [[0, -0.01, 0, 0, 0, 0, 0]],
    },
    emotions: { normala: { parts: {} }, happym: { parts: { mouth: [['smile', 1]] } } },
    anims: { grin: { duration: 1, rate: 1, parts: { mouth: [['smile', [0, 1]]] } } },
  };
  const camera = new T.PerspectiveCamera();
  camera.position.set(2, 0, 2);
  const clip = new T.AnimationClip('authored', 1, [
    new T.VectorKeyframeTrack('Jaw.position', [0], [0, 0, 0]),
  ]);
  const face = new LiveFace(head, data);
  const frame = (dt = 0.05) => {
    face.restore();
    face.sample(dt, 0, camera, clip, 0);
  };
  return { head, iris, jaw, camera, face, frame, clip, data };
}
describe('catalog facial layer', () => {
  it('retains an authored frame, follows a camera while paused and releases to a new frame', () => {
    const { head, iris, jaw, face, frame } = fixture();
    jaw.position.x = 0.5;
    frame();
    expect(jaw.position.x).toBe(0.5);
    face.expression = 'happym';
    face.gaze = 'lens';
    face.mouth = 0.5;
    for (let i = 0; i < 50; i++) frame();
    expect(jaw.position.x).toBeCloseTo(0.08, 6);
    expect(jaw.position.y).toBeCloseTo(0.18, 6);
    expect(iris.position.x).toBeGreaterThan(0);
    expect(head.rotation.y).toBeCloseTo(0.35 * 0.46, 6);
    face.restore();
    expect(jaw.position.x).toBe(0.5);
    jaw.position.x = 0.7;
    face.release();
    frame();
    expect(jaw.position.x).toBeGreaterThan(0.08);
    expect(jaw.position.x).toBeLessThan(0.7);
    for (let i = 0; i < 20; i++) frame();
    expect(jaw.position.toArray()).toEqual([0.7, 0.2, 0.3]);
    expect(head.rotation.y).toBeCloseTo(0);
    expect(iris.position.x).toBe(0);
    expect(face.active).toBe(false);
  });
  it('uses the curve time, catalog rest correction and a dialogue mouth offset', () => {
    const { face, camera, jaw } = fixture();
    face.sample(0.5, 0, camera, undefined, 0.5, { anim: 'grin' }, 1, 0.5);
    expect(jaw.position.x).toBeCloseTo(0.09, 6);
    expect(jaw.position.y).toBeCloseTo(0.18, 6);
    expect(T.MathUtils.radToDeg(jaw.rotation.x)).toBeCloseTo(5);
    face.restore();
    face.sample(0.5, 0, camera, undefined, 0, { emotion: 'HappyM' });
    expect(jaw.position.x).toBeCloseTo(0.08, 6);
    expect(jaw.position.y).toBeCloseTo(0.2, 6);
  });
  it('rejects damaged rest transforms before writing to the skeleton', () => {
    const { head, data } = fixture();
    data.base[0][0] = NaN;
    expect(() => new LiveFace(head, data)).toThrow();
  });
});
it('fades the footprint on lift and recycles the mark when a role leaves', () => {
  const actor = new T.Group(),
    foot = new T.Bone(),
    contact = new FootContacts();
  foot.name = 'Bip001_L_Toe0';
  actor.add(foot);
  actor.position.set(2, 1, 0);
  contact.sample([actor], 1);
  const mark = contact.root.children[0] as T.Mesh<T.PlaneGeometry, T.ShaderMaterial>;
  expect(mark.position.x).toBe(2);
  const strength = mark.material.uniforms.gain.value;
  foot.position.y = 0.2;
  contact.sample([actor], 1);
  expect(mark.material.uniforms.gain.value).toBeLessThan(strength);
  contact.sample([], 1);
  expect(mark.visible).toBe(false);
  contact.dispose();
});
it('only prepares visible attachments with valid files and preserves partial hide windows', () => {
  const file = 'e'.repeat(16) + '.bin';
  const result = decorCatalog({
    items: [
      { n: 1, kind: 'static', file },
      { n: 2, kind: 'static', file: '../no' },
    ],
    clips: {
      a: { 1: { shows: false } },
      b: { 1: {} },
      c: { 1: { shows: true }, 2: {} },
    },
    hide: { b: { 1: [[0, 1]] }, c: { 1: [[0.4, 0.5]] } },
  });
  expect(Object.keys(result.assetClips)).toEqual(['c']);
  expect(result.assetClips.c).toEqual({ 1: { shows: true, hide: [[0.4, 0.5]] } });
});
it('keeps late props out of framing and discards a late load after a toggle', async () => {
  const root = new T.Group();
  root.add(new T.Mesh(new T.BoxGeometry(1, 2, 1)));
  const binding = new Binding(root, 'fixture');
  const prop = new T.Mesh(new T.BoxGeometry());
  prop.position.x = 20;
  root.add(prop);
  root.updateMatrixWorld();
  expect(binding.bounds().max.x).toBe(0.5);
  const redraw = vi.fn();
  const layers = new CatalogAttachments(
    binding,
    { deco: 'a'.repeat(16) + '.json' } as CatalogCharacter,
    redraw,
  );
  const player = {
    program: { parts: [] },
    setDecor: vi.fn(),
    updateDecor: vi.fn(),
  } as unknown as MotionPlayer;
  layers.deco = true;
  const request = vi.spyOn(bindings, 'readManifest').mockRejectedValue(new Error('offline'));
  const task = layers.refresh(player);
  layers.deco = false;
  await layers.refresh(player);
  await task;
  request.mockRestore();
  expect(player.setDecor).not.toHaveBeenCalled();
  expect(layers.pending).toBe(false);
  expect(layers.missing).toBe(false);
  layers.dispose();
  binding.dispose();
});

it('samples speech at the requested time, gates quiet intervals and limits loud sounds', () => {
  const pcm = new Float32Array(1000).fill(0.003);
  pcm.fill(0.11, 100, 140);
  pcm.fill(-1, 200, 240);
  expect(dialogueOpenness(pcm, 1000, 0)).toBe(0);
  expect(dialogueOpenness(pcm, 1000, 0.1)).toBeCloseTo(0.51);
  expect(dialogueOpenness(pcm, 1000, 0.2)).toBe(0.85);
  expect(dialogueOpenness(pcm, 1000, 0.5)).toBe(0);
});
