import { expect, it, vi } from 'vitest';
import * as T from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { prepareCatalogMaterials } from './catalogMaterials';

it('uses multiply blending for shared masks, preserves base textures and disposes once', async () => {
  const scene = new T.Group();
  const mask = new T.Texture();
  const release = vi.spyOn(mask, 'dispose');
  const mat = new T.MeshStandardMaterial({ map: mask });
  mat.userData.shader = 'Q8fb';
  const skin = new T.MeshStandardMaterial({ map: new T.Texture() });
  skin.userData.shader = 'Qebg';
  const object = new T.Mesh(new T.BufferGeometry(), [mat, mat, skin]);
  scene.add(object);
  const cleanup = await prepareCatalogMaterials({ scene } as GLTF);
  expect(object.material[0].blending).toBe(T.MultiplyBlending);
  expect(object.material[1]).toBe(object.material[0]);
  expect(skin.emissiveMap).toBe(skin.map);
  cleanup();
  expect(release).toHaveBeenCalledOnce();
});

function fixture(...materials: T.MeshStandardMaterial[]) {
  const scene = new T.Group();
  const nodes = materials.map(
    (m) => new T.Mesh<T.BufferGeometry, T.Material>(new T.BufferGeometry(), m),
  );
  scene.add(...nodes);
  const maps = Array.from({ length: 8 }, () => new T.Texture());
  const getDependency = vi.fn(async (_kind: string, index: number) => maps[index] ?? null);
  const gltf = { scene, parser: { getDependency } } as unknown as GLTF;
  return {
    gltf,
    maps,
    getDependency,
    nodes,
    shader: (i: number) => nodes[i].material as T.ShaderMaterial,
  };
}

function surface(
  name: string,
  shader: string,
  data: object,
  map: T.Texture | null = new T.Texture(),
) {
  const mat = new T.MeshStandardMaterial({ map });
  mat.name = name;
  mat.userData = { shader, ...data };
  return mat;
}

it('uses red-channel coverage, two UV transforms and a cutout depth pass on layered effects', async () => {
  const data = {
    Q91f: 3000,
    floats: { Qn6n: 1, Qrzb: 1, Q3d1: 1.3, Qmbv: 0, Qmbc: 0.45 },
    Qq9m: {
      keywords: ['Quyb', 'Q74c', 'Qnxx', 'Qgw2'],
      st: { Qxgo: [1, 0.5, 0, 0.59], Qwge: [1, 0.8, 0, 0.15] },
      textures: {
        Qxgo: { index: 0, srgb: true },
        Qwge: { index: 1, srgb: true },
        Qi98: { index: 2 },
        Qqh5: { index: 3 },
      },
    },
  };
  const { gltf, getDependency, nodes, shader, maps } = fixture(
    surface('layer', 'Qtqg', data, null),
    surface('layer_depthonly', 'Qtqg', data, null),
  );
  const release = vi.spyOn(maps[0], 'dispose');
  const cleanup = await prepareCatalogMaterials(gltf);
  expect(getDependency).toHaveBeenCalledTimes(4);
  const pass = shader(0);
  expect(pass.defines).toMatchObject({
    GLTF_EFFECT_UV: 1,
    MAIN_RED_ALPHA: 1,
    MASK_RED_ALPHA: 1,
    HAS_MASK: 1,
    HAS_BLEND: 1,
    HAS_DISTORTION: 1,
    HAS_FRESNEL: 1,
  });
  expect(pass.uniforms.opacityGain.value).toBe(1.3);
  expect(pass.uniforms.st.value[0].toArray()).toEqual([1, 0.5, 0, 0.59]);
  expect(pass.uniforms.st.value[1].toArray()).toEqual([1, 0.8, 0, 0.15]);
  expect(pass.uniforms.maskMap.value).toBe(maps[1]);
  expect(pass.transparent).toBe(true);
  expect(pass.depthWrite).toBe(false);
  expect(pass.side).toBe(T.DoubleSide);
  expect(shader(1).colorWrite).toBe(false);
  expect(shader(1).depthWrite).toBe(true);
  expect(shader(1).uniforms.cutoff.value).toBe(0.45);
  expect(nodes[1].renderOrder).toBeLessThan(nodes[0].renderOrder);
  gltf.scene.userData.effectTime = 0.79;
  pass.onBeforeRender(
    {} as T.WebGLRenderer,
    new T.Scene(),
    new T.Camera(),
    nodes[0].geometry,
    nodes[0],
    new T.Group(),
  );
  expect(pass.uniforms.clock.value).toBe(0.79);
  cleanup();
  expect(release).toHaveBeenCalledOnce();
});

it('hides a broken mask rather than drawing the entire opaque quad', async () => {
  const { gltf, nodes } = fixture(
    surface(
      'trail',
      'Qtqg',
      {
        Qq9m: {
          keywords: ['Quyb'],
          textures: { Qxgo: { index: 0 }, Qwge: { index: 99 } },
        },
      },
      null,
    ),
  );
  const cleanup = await prepareCatalogMaterials(gltf);
  expect(nodes[0].material.visible).toBe(false);
  cleanup();
});

it('keeps the iris opaque, samples the reflection map and reserves eyes behind bangs', async () => {
  const shared = new T.Texture();
  shared.colorSpace = T.SRGBColorSpace;
  const base = surface('hair', 'Qktu', { textures: {} }, shared);
  const fringe = surface('fringe', 'Qktu', { textures: {}, floats: { Qakv: 2 } }, shared);
  fringe.transparent = true;
  const { gltf, shader, maps } = fixture(
    surface('iris', 'Qxkp', {
      textures: { Qaai: 0 },
      floats: { Q7b1: 1.472 },
      colors: { Qt8d: [0.38, 1, 2.3, 0.5] },
    }),
    surface('eyebrow', 'Qxkp', { textures: {} }),
    base,
    fringe,
    surface('shadow', 'Q8fb', { floats: { Q1qk: 20 } }),
  );
  const cleanup = await prepareCatalogMaterials(gltf);
  expect(shader(0).uniforms.matcapMap.value).toBe(maps[0]);
  expect(shader(0).uniforms.eyeMatcapScale.value).toBe(1.472);
  expect(shader(0).uniforms.eyeMatcapColor.value.toArray()).toEqual([0.38, 1, 2.3, 0.5]);
  expect(shader(0).uniforms.blendDiffuseAlpha.value).toBe(false);
  expect(shader(1).uniforms.roleEye.value).toBe(0);
  expect(shader(2).stencilFunc).toBe(T.EqualStencilFunc);
  expect(shader(3).depthFunc).toBe(T.LessDepth);
  expect(shader(4).stencilRef).toBe(20);
  expect(shared.colorSpace).toBe(T.SRGBColorSpace);
  expect(shader(2).uniforms.diffuseMap.value.colorSpace).toBe(T.NoColorSpace);
  expect(shader(3).uniforms.diffuseMap.value).toBe(shader(2).uniforms.diffuseMap.value);
  cleanup();
});

it('reads packed shading, normals and emission only when the surface enables it', async () => {
  const textures = { Qzd7: 0, Qy3l: 1, Qwcx: 2, Q58x: 3 };
  const { gltf, shader, maps } = fixture(
    surface('trim', 'Qpgh', { textures, floats: { Qqvq: 1, Q8vz: 1, Qhyr: 1, Qz4u: 2 } }),
    surface('trim2', 'Qpgh', { textures, floats: { Qhyr: 0 } }),
  );
  const cleanup = await prepareCatalogMaterials(gltf);
  const u = shader(0).uniforms;
  expect(u.normalMap.value).toBe(maps[0]);
  expect(u.lightMap.value).toBe(maps[1]);
  expect(u.specRampMap.value).toBe(maps[2]);
  expect(u.emissionMap.value).toBe(maps[3]);
  expect(u.emissionBrightness.value).toBe(2);
  expect(shader(1).uniforms.useEmission.value).toBe(0);
  expect(shader(1).uniforms.emissionMap.value).toBeNull();
  cleanup();
});
