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

it('fits visible caster bounds, snaps the projection, and releases removed subjects', () => {
  const scene = new T.Scene();
  const sun = new T.DirectionalLight();
  const rig = new CatalogLighting('');
  const direction = new T.Vector3(0, 0, 1);
  const a = new T.Mesh(new T.BoxGeometry(1, 2, 1));
  const b = new T.Mesh(new T.BoxGeometry(1, 2, 1));
  const group = new T.Group();
  group.add(b);
  scene.add(group, a, sun);
  a.castShadow = b.castShadow = true;
  a.position.set(1, 1, 0);
  group.position.set(5, 1, 0);
  const removeA = rig.shadow.track(a);
  const removeB = rig.shadow.track(b);
  expect(rig.shadow.fit(sun, direction)).toBe(true);
  expect(sun.shadow.mapSize.toArray()).toEqual([1024, 1024]);
  expect(sun.shadow.camera.right).toBeCloseTo(2.6);
  expect(sun.shadow.camera.top).toBeCloseTo(1.1);
  expect(rig.shadow.texel).toBeCloseTo(5.2 / 1024, 9);
  expect(sun.target.position.x / rig.shadow.texel).toBeCloseTo(Math.round(3 / rig.shadow.texel), 7);
  const first = sun.target.position.clone();
  a.position.x += 0.005;
  rig.shadow.fit(sun, direction);
  expect(sun.target.position.equals(first)).toBe(true);
  group.visible = false;
  rig.shadow.fit(sun, direction);
  expect(sun.shadow.camera.right).toBeCloseTo(0.6);
  a.removeFromParent();
  expect(rig.shadow.fit(sun, direction)).toBe(false);
  group.visible = true;
  expect(rig.shadow.fit(sun, new T.Vector3(0, 1, 0))).toBe(true);
  expect(sun.target.position.toArray().every(Number.isFinite)).toBe(true);
  removeA();
  removeB();
  expect(rig.shadow.fit(sun, direction)).toBe(false);
});

it('tracks an animated skeleton without changing the mesh or using the orbit target', () => {
  const rig = new CatalogLighting('test');
  const camera = new T.PerspectiveCamera();
  const sun = new T.DirectionalLight();
  const scene = new T.Scene();
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 0, 1, 0], 3));
  geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0], 4));
  geometry.setAttribute('skinWeight', new T.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0], 4));
  const bone = new T.Bone();
  const skin = new T.SkinnedMesh(
    geometry,
    createEffToonMaterial({ role: 'cloth', diffuse: null, ...maps }),
  );
  skin.add(bone);
  skin.bind(new T.Skeleton([bone]));
  configureCatalogMesh(skin, rig);
  expect(skin.material.shadowSide).toBe(T.DoubleSide);
  scene.add(skin);
  const stop = rig.shadow.track(skin);
  rig.update(camera, sun, new T.Vector3(100, 0, 0));
  const before = sun.target.position.clone();
  bone.position.x = 3;
  rig.update(camera, sun, new T.Vector3());
  expect(sun.target.position.x - before.x).toBeCloseTo(3, 2);
  expect(skin.position.length()).toBe(0);
  stop();
});
