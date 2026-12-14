import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { afterEach, expect, it, vi } from 'vitest';
import type { EffSceneHandle } from '../EffScene';
import { attachRain } from './render';
import { Rehearsal, branch } from './script';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stage() {
  // Texture painting is the only DOM dependency. Keep the actual scene, actors and raycasting.
  const noop = () => {};
  const gradient = () => ({ addColorStop: noop });
  const ctx = {
    createRadialGradient: gradient,
    createLinearGradient: gradient,
    fillRect: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    closePath: noop,
    quadraticCurveTo: noop,
    stroke: noop,
    arc: noop,
    fill: noop,
    drawImage: noop,
  };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const scene = new T.Scene();
  const original = new T.Color('green');
  scene.background = original;
  const other = new T.Group();
  scene.add(other);
  const camera = new T.PerspectiveCamera(20, 2);
  const ortho = new T.OrthographicCamera();
  const controls = new OrbitControls<T.Camera>(camera);
  const bounds = { left: 36, top: 48, width: 960, height: 480 };
  const handle = {
    setStageOptions: vi.fn(),
    setUseCameraTracks: vi.fn(),
    setCameraFrozen: vi.fn(),
    setOrthographic: (value: boolean) => {
      controls.object = value ? ortho : camera;
    },
    renderer: { domElement: { getBoundingClientRect: () => bounds } },
  };
  const view = attachRain({ scene, camera, controls }, handle as unknown as EffSceneHandle);
  const show = new Rehearsal();
  function update() {
    view.update(show.live, 0.1);
    ortho.updateMatrixWorld();
    scene.updateMatrixWorld();
  }
  update();
  return { scene, original, other, camera, ortho, handle, view, show, update, bounds };
}

it('reframes with the host camera and removes only the rehearsal subtree', () => {
  const { scene, original, other, camera, ortho, handle, view, show, update } = stage();
  expect(handle.setStageOptions).toHaveBeenCalledWith(
    expect.objectContaining({ defaultLights: false }),
  );
  expect(ortho.top).toBeCloseTo(1.96);
  const y = ortho.position.y;
  show.play(branch('hug'));
  update();
  expect(ortho.top).toBeLessThan(1.96);
  expect(ortho.position.y).toBeCloseTo(y);
  camera.aspect = 1;
  update();
  expect(ortho.right).toBeCloseTo(2.24);
  expect(ortho.top).toBe(ortho.right);
  view.dispose();
  expect(scene.children).toEqual([other]);
  expect(scene.background).toBe(original);
});

it('picks and drags in stage coordinates after moving and zooming the studio camera', () => {
  const { ortho, view, update, bounds } = stage();
  ortho.position.set(1.9, 3.55, 8.7);
  ortho.zoom = 1.47;
  update();
  function at(x: number) {
    const pos = new T.Vector3(x, 1.55, 0).project(ortho);
    return [
      bounds.left + ((pos.x + 1) * bounds.width) / 2,
      bounds.top + ((1 - pos.y) * bounds.height) / 2,
    ] as const;
  }
  expect(view.hit(...at(-1))).toMatchObject({ side: -1 });
  expect(view.hit(...at(1))).toMatchObject({ side: 1 });
  expect(view.hit(...at(0))).toBeUndefined();
  expect(view.worldX(...at(0.7))).toBeCloseTo(0.7);
  expect(view.worldX(...at(-0.35))).toBeCloseTo(-0.35);
  view.resetCamera();
  expect(ortho.zoom).toBe(1);
  expect(ortho.position.x).toBeCloseTo(0);
  view.dispose();
});
