import { expect, it } from 'vitest';
import * as T from 'three';
import { resolveCharacterLighting } from '../data/efmiLighting';
import { createEffToonMaterial, updateEffToonFrame } from '../effToonMaterial';
import { CatalogLighting, configureCatalogMesh } from './catalogLighting';

const maps = { ramp: null, light: null, sdf: null, lighting: resolveCharacterLighting('') };

it('rotates the shadow caster and character shading together without moving the target', () => {
  const rig = new CatalogLighting('chr_0001_test');
  const camera = new T.PerspectiveCamera();
  const sun = new T.DirectionalLight();
  const target = new T.Vector3(-4, 2, 1);
  const before = rig.update(camera, sun, target).clone();
  expect(sun.castShadow).toBe(true);
  rig.settings.yaw = 90;
  rig.settings.shadows = false;
  rig.update(camera, sun, target);
  expect(sun.castShadow).toBe(false);
  expect(sun.target.position.equals(target)).toBe(true);
  expect(before.distanceTo(rig.direction)).toBeGreaterThan(0.5);
  const toon = createEffToonMaterial({ role: 'hair', diffuse: new T.Texture(), ...maps });
  updateEffToonFrame(toon, camera, undefined, 640, 360, rig.direction);
  const towardSun = sun.position.clone().sub(sun.target.position).normalize();
  expect(towardSun.distanceTo(toon.uniforms.lightDir.value)).toBeLessThan(1e-6);
});

it('changes indirect light independently of direct light, exposure and rim', () => {
  const rig = new CatalogLighting('');
  const material = createEffToonMaterial({ role: 'face', diffuse: new T.Texture(), ...maps });
  const u = material.uniforms;
  const key = u.lightColor.value.clone();
  const exposure = u.exposure.value;
  expect(u.environmentStrength.value).toBe(1);
  rig.settings.ambient = 0.35;
  rig.apply(material);
  expect(u.environmentStrength.value).toBe(0.35);
  expect(u.lightColor.value.equals(key)).toBe(true);
  expect(u.exposure.value).toBe(exposure);
  expect(u.efmiRimStrength.value).toBe(0);
  rig.settings.rim = true;
  rig.apply(material);
  expect(u.efmiRimStrength.value).toBeGreaterThan(0);
});

it('avoids solid shadows from effect quads, eyes and depth-only duplicates', () => {
  const mesh = new T.Mesh(new T.BufferGeometry(), new T.MeshStandardMaterial());
  mesh.material.userData.role = 'cloth';
  configureCatalogMesh(mesh);
  expect(mesh.castShadow && mesh.receiveShadow).toBe(true);
  mesh.material.transparent = true;
  configureCatalogMesh(mesh);
  expect(mesh.castShadow || mesh.receiveShadow).toBe(false);
  mesh.material.transparent = false;
  mesh.material.colorWrite = false;
  configureCatalogMesh(mesh);
  expect(mesh.castShadow || mesh.receiveShadow).toBe(false);
  const iris = new T.Mesh(
    mesh.geometry,
    createEffToonMaterial({ role: 'eye', diffuse: new T.Texture(), ...maps }),
  );
  configureCatalogMesh(iris);
  expect(iris.castShadow || iris.receiveShadow).toBe(false);
});

it('shares exported outline normals, skeleton and facial morphs with a non-casting hull', () => {
  const geometry = new T.BufferGeometry();
  const normals = new T.Float32BufferAttribute([0, 0, 1, 1], 4);
  geometry.setAttribute('_outline_normal', normals);
  const face = new T.SkinnedMesh(
    geometry,
    createEffToonMaterial({ role: 'face', diffuse: new T.Texture(), ...maps }),
  );
  face.bind(new T.Skeleton([new T.Bone()]));
  face.morphTargetInfluences = [0.5];
  configureCatalogMesh(face);
  const hull = face.children[0] as T.SkinnedMesh;
  expect(hull.geometry.getAttribute('aOutlineNormal')).toBe(normals);
  expect(hull.skeleton).toBe(face.skeleton);
  expect(hull.morphTargetInfluences).toBe(face.morphTargetInfluences);
  expect(hull.castShadow).toBe(false);
});

it('covers multiple dialogue actors and restores the single-character frustum', () => {
  const rig = new CatalogLighting('');
  const camera = new T.PerspectiveCamera();
  const sun = new T.DirectionalLight();
  const target = new T.Vector3();
  rig.actorBounds.expandByPoint(new T.Vector3(20, 0, 0));
  rig.actorBounds.expandByPoint(new T.Vector3(26, 0, 0));
  rig.update(camera, sun, target);
  expect(sun.target.position.x).toBe(23);
  expect(sun.shadow.camera.zoom).toBeLessThan(1);
  rig.actorBounds.makeEmpty();
  rig.update(camera, sun, target);
  expect(sun.target.position.equals(target)).toBe(true);
  expect(sun.shadow.camera.zoom).toBe(1);
});
