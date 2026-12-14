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

it('keeps separate highlight lobes, strand and shadow parameters for each hair material', async () => {
  const { gltf, shader } = fixture(
    surface('hair A', 'Qktu', {
      textures: { Q4nk: 1, Qkij: 2 },
      floats: {
        Queh: 0.5,
        Q7u8: 1.12,
        Q6zv: 0.5,
        Qp1t: 0.42,
        Quo5: 1.85,
        Qp5x: 2.32,
        Qjyo: 0.3,
        Qwtn: 0.75,
        Qoi8: 0.254,
        Qv90: 0.3,
        Qck6: 1.66,
        Q1hg: 1,
        Q0cm: 0.7,
      },
      colors: { Qnsb: [1, 0, 0, 1] },
    }),
    surface('hair B', 'Qktu', {
      textures: { Q4nk: 1 },
      floats: { Queh: 0.6, Qy3e: 0, Qt59: 300, Qoi8: 0.517, Qv90: 0.5 },
    }),
  );
  const cleanup = await prepareCatalogMaterials(gltf);
  const a = shader(0).uniforms;
  const b = shader(1).uniforms;
  expect(a.hairAnisotropy.value.toArray()).toEqual([0.5, 0.42, 1.85, 2.32]);
  expect(a.hairSecondary.value.toArray()).toEqual([1, 0, 0, 50]);
  expect(a.hairDirectionX.value).toBe(-0.3);
  expect(a.specBumpScale.value).toBe(0.7);
  expect(a.hairLine.value.toArray()).toEqual([1, 0, 0.254, 0.3]);
  expect(a.hairLineShape.value.toArray()).toEqual([0, 1.66]);
  expect(a.matShadowSaturation.value).toBe(1.12);
  expect(b.hairLine.value.toArray()).toEqual([0, 300, 0.517, 0.5]);
  expect(b.matShadowBrightness.value).toBe(0.6);
  expect(b.exposure.value).toBe(1);
  cleanup();
});

it('preserves zero UV scale on cloth relief and skips disabled texture slots', async () => {
  const { gltf, shader, maps, getDependency } = fixture(
    surface('relief', 'Qpgh', {
      textures: { Q588: 0, Q58x: 1 },
      st: { Q588: [0, 0, 0, 0] },
      srgb: ['Q588'],
      floats: { Qiex: 1, Qhyr: 1, Qffu: 0.107, Qzbe: 1, Ql17: 1 },
      colors: { Qcjt: [0.5, 0, 1, 1] },
    }),
    surface('plain', 'Qpgh', {
      textures: { Q588: 2, Q4v8: 3, Qwcx: 4 },
      floats: { Qiex: 0, Qiqc: 0, Q8vz: 1, Q5di: 1 },
    }),
    surface('band', 'Qpgh', {
      textures: { Qy3l: 5, Qwcx: 6 },
      floats: { Qqvq: 1, Q8vz: 1, Qqly: 1, Q5di: 1 },
    }),
  );
  const cleanup = await prepareCatalogMaterials(gltf);
  expect(getDependency.mock.calls.map(([, index]) => index).sort()).toEqual([0, 1, 5, 6]);
  expect(shader(0).defines).toMatchObject({ CATALOG_PARALLAX: 1, HEIGHT_SRGB: 1 });
  const u = shader(0).uniforms;
  expect(u.heightMap.value).toBe(maps[0]);
  expect(u.heightST.value.toArray()).toEqual([0, 0, 0, 0]);
  expect(u.heightParams.value.toArray()).toEqual([0.107, 1, 0]);
  expect(u.heightTint.value.x).toBeCloseTo(0.214, 3);
  expect(u.specRampIridescence.value).toBe(1);
  expect(shader(1).uniforms.heightMap).toBeUndefined();
  expect(shader(2).defines.CATALOG_BAND_SPECULAR).toBe(1);
  cleanup();
});

it('uses authored face, eye and outline parameters without forcing disabled passes', async () => {
  const { gltf, shader, nodes, getDependency } = fixture(
    surface('face', 'Qebg', {
      textures: { Qmtx: 0, Q4v8: 1 },
      floats: { Qhiy: 1, Qw8e: 0.7, Qs6f: 0.5, Q2m7: 0.28, Qtl8: 2, Q83f: 0.236 },
      colors: { Qoc9: [0.04, 0, 0, 1] },
    }),
    surface('iris', 'Qxkp', { textures: { Qaai: 2 }, floats: { Qmnj: 1, Qffu: 0.03 } }),
    surface('iris', 'Qxkp', { textures: { Qaai: 3 }, floats: { Qmnj: 0 } }),
    surface('skin', 'Qebg', { textures: { Qmtx: 4 }, floats: { Qamu: 0, Qfcj: 0 } }),
  );
  for (const node of nodes)
    node.geometry.setAttribute('_outline_normal', new T.Float32BufferAttribute([0, 0, 1], 3));
  const cleanup = await prepareCatalogMaterials(gltf);
  expect(getDependency).toHaveBeenCalledTimes(3);
  expect(shader(0).uniforms.skinResponse.value.toArray()).toEqual([1, 0.7, 0.04]);
  const hull = nodes[0].children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  expect(hull.material.uniforms.outlineWidth.value).toBe(0.5);
  expect(hull.material.uniforms.outlineBrightness.value).toBe(0.28);
  expect(hull.material.uniforms.outlineSaturation.value).toBe(2);
  expect(hull.material.uniforms.outlineDepth.value).toBeCloseTo(0.0236);
  expect(shader(1).uniforms.irisDepth.value).toBe(0.03);
  expect(shader(2).defines.CATALOG_IRIS).toBeUndefined();
  expect(shader(3).userData.role).toBe('skin');
  expect(nodes[3].children).toHaveLength(0);
  cleanup();
});

it('honors the authored blend factors even if glTF marks the outer cloth opaque', async () => {
  const floats = { Qfu4: 1, Qaok: 1, Q5q2: 10, Qena: 1, Qero: 1 };
  const { gltf, shader, nodes } = fixture(
    surface('outer', 'Qpgh', { textures: {}, floats }),
    surface('under', 'Qpgh', { textures: {}, floats: { ...floats, Qfu4: 0 } }),
  );
  const cleanup = await prepareCatalogMaterials(gltf);
  expect(shader(0).transparent).toBe(true);
  expect(shader(0).premultipliedAlpha).toBe(true);
  expect(shader(0).depthWrite).toBe(true);
  expect(shader(0).defines.CATALOG_PREMULTIPLY).toBe(1);
  expect(nodes[0].castShadow).toBe(false);
  expect(shader(1).transparent).toBe(false);
  expect(nodes[1].castShadow).toBe(true);
  cleanup();
});
