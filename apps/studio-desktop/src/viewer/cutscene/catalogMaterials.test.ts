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
