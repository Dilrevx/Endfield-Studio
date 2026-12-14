// Original calibration scene. Export the motion and camera as separate takes so
// regressions where a viewer only plays the first clip are immediately visible.
import * as T from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

export async function orrery() {
  const scene = new T.Scene();
  const brass = new T.MeshStandardMaterial({ color: 0xe9b466, roughness: 0.45, metalness: 0.19 });
  const teal = new T.MeshStandardMaterial({ color: 0x246b77 });
  const lit = (color: number) => new T.MeshBasicMaterial({ color, side: T.DoubleSide });
  const gold = lit(0xffdf94);
  const blue = lit(0x72e7e6);
  const add = (geometry: T.BufferGeometry, material: T.Material, y = 0, parent: T.Object3D = scene) => {
    const mesh = new T.Mesh(geometry, material);
    mesh.position.y = y;
    parent.add(mesh);
    return mesh;
  };
  const tau = 2 * Math.PI;
  add(new T.SphereGeometry(23, 36, 24), lit(0x101d3c));
  const star = new T.OctahedronGeometry(0.022);
  const stars = new T.Group();
  stars.name = 'Stars';
  scene.add(stars);
  for (let i = 0; i < 108; i++) {
    const a = i * 2.39996323;
    add(star, i % 3 === 0 ? blue : gold, 0, stars).position.set(
      10 * Math.cos(a),
      ((i * 17) % 79) * 0.16 - 3,
      10 * Math.sin(a),
    );
  }
  add(new T.CylinderGeometry(13, 13, 0.2, 80), new T.MeshStandardMaterial({ color: 0x162748 }), -0.1);
  for (const r of [1.2, 1.26, 1.62, 2.4, 3.8, 3.85, 6, 9]) {
    add(new T.TorusGeometry(r, 0.009, 6, 96), r < 2 ? gold : teal, 0.003).rotation.x = Math.PI / 2;
  }
  for (let i = 0; i < 16; i++) {
    const pole = new T.Group();
    pole.rotation.y = (i * tau) / 16;
    scene.add(pole);
    const h = 1.8 + Math.cos(i * Math.PI) * 0.6;
    add(new T.CylinderGeometry(0.06, 0.13, h, 10), brass, h / 2, pole).position.z = -4.8;
    add(new T.OctahedronGeometry(0.18), gold, h, pole).position.z = -4.8;
  }
  add(new T.CylinderGeometry(0.67, 0.91, 0.2, 48), teal, 0.1);
  add(new T.CylinderGeometry(0.72, 0.76, 0.045, 48), brass, 0.22);
  const cradle = new T.Group();
  cradle.name = 'Cradle';
  cradle.position.y = 1.32;
  scene.add(cradle);
  for (const [r, tilt] of [
    [0.71, -0.62],
    [0.88, 0.85],
    [1, 0],
  ]) {
    const ring = add(new T.TorusGeometry(r, 0.021, 10, 96), brass, 0, cradle);
    ring.rotation.set(tilt, tilt / 2, 0);
    const moon = add(new T.IcosahedronGeometry(0.095, 1), r === 1 ? blue : gold, 0, ring);
    moon.position.set(r * Math.cos(tilt * 3), r * Math.sin(tilt * 3), 0);
  }
  const globe = add(new T.IcosahedronGeometry(0.42, 1), teal, 0, cradle);
  add(new T.TorusGeometry(0.46, 0.016, 8, 64), gold, 0, globe).rotation.x = 1.33;
  const gem = new T.OctahedronGeometry(0.225);
  const pulse = gem.getAttribute('position').clone();
  for (let i = 0; i < pulse.count; i++) pulse.setY(i, pulse.getY(i) * 2);
  pulse.name = 'Pulse';
  gem.morphAttributes.position = [pulse];
  const beacon = add(gem, blue, 1.32);
  beacon.name = 'Beacon';
  beacon.position.z = 0.51;
  const cam = new T.PerspectiveCamera(40, 16 / 9, 0.05, 80);
  cam.name = 'Arc';
  const wide = new T.PerspectiveCamera(42, 16 / 9, 0.05, 80);
  wide.name = 'Balcony';
  wide.position.set(0, 4.3, 5);
  wide.lookAt(0, 1, 0);
  scene.add(cam, wide);
  const times: number[] = [],
    pos: number[] = [],
    rot: number[] = [],
    spin: number[] = [],
    weights: number[] = [];
  for (let i = 0; i <= 96; i++) {
    const u = (i * tau) / 96;
    cam.position.set(1.7 * Math.sin(u), 1.85 + 0.77 * Math.cos(u), 4.3 + 0.82 * Math.cos(u));
    cam.lookAt(0, 1.15, 0);
    times.push(i / 8);
    pos.push(...cam.position.toArray());
    rot.push(...cam.quaternion.toArray());
    spin.push(
      ...new T.Quaternion()
        .setFromEuler(new T.Euler(0.18 * Math.sin(u * 2), u, 0.19 * Math.sin(u)))
        .toArray(),
    );
    weights.push(0.5 - 0.5 * Math.cos(u * 6));
  }
  const motion = new T.AnimationClip('Idle Orbit', 12, [
    new T.QuaternionKeyframeTrack('Cradle.quaternion', times, spin),
    new T.NumberKeyframeTrack('Beacon.morphTargetInfluences', times, weights),
  ]);
  const shot = new T.AnimationClip('Dolly', 12, [
    new T.VectorKeyframeTrack('Arc.position', times, pos),
    new T.QuaternionKeyframeTrack('Arc.quaternion', times, rot),
  ]);
  return new GLTFExporter().parseAsync(scene, {
    binary: true,
    animations: [motion, shot],
  }) as Promise<ArrayBuffer>;
}
