import * as T from 'three';
import { disposeTree, group, line, mesh, randomSeries } from './objects';
import type { Setting } from './sequence';

const { sin, cos, PI } = Math;
const tau = 2 * PI;
const ink = (color: number) => new T.MeshBasicMaterial({ color, side: T.DoubleSide });
const solid = (color: number) => new T.MeshStandardMaterial({ color, roughness: 0.72 });

/** Physical set pieces in world space, including a full horizon behind the camera. */
export function buildWorld(parent: T.Object3D, setting: Setting) {
  const day = setting === 'day';
  const root = group(parent);
  const fx = group(root);
  const rand = randomSeries(73);
  const sky = new T.ShaderMaterial({
    depthWrite: false,
    side: T.BackSide,
    uniforms: {
      zenith: { value: new T.Color(day ? 0x4a8ac6 : 0x0a1031) },
      horizon: { value: new T.Color(day ? 0xffdeb1 : 0x9676bc) },
      middle: { value: new T.Color(day ? 0xfdab97 : 0x206098) },
      sun: { value: new T.Vector3(day ? -0.44 : 0.57, 0.215, -1).normalize() },
      light: { value: new T.Color(day ? 0xffdf87 : 0x6fe9ff) },
      time: { value: 0 },
    },
    vertexShader:
      'varying vec3 v; void main(){v=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `
      varying vec3 v;
      uniform vec3 zenith,horizon,middle,sun,light;
      uniform float time;
      void main(){
        vec3 p=normalize(v);
        float h=p.y+.05;
        vec3 sky=mix(horizon,middle,smoothstep(-.06,.18,h));
        sky=mix(sky,zenith,smoothstep(.03,.5,h));
        float d=length(p-sun);
        sky+=light*(.29*exp(-4.*d)+.65*exp(-11.*d)+1.-smoothstep(.081,.083,d));
        float a=p.x*4.+p.z*2.+time*.1;
        float band=h-.315-.09*sin(a)-.026*cos(3.*a);
        sky+=light*.1*exp(-12.*abs(band))*(.8+.2*sin(a*70.));
        gl_FragColor=vec4(sky,1.);
        #include <colorspace_fragment>
      }`,
  });
  mesh(root, new T.SphereGeometry(58, 64, 32), sky).renderOrder = -99;
  // Layered circular ridgelines leave the view populated through a full orbit.
  const ridges = day
    ? [0xe0a29d, 0xb88190, 0x755f79, 0x424967]
    : [0x5a6298, 0x354775, 0x20365b, 0x152745];
  ridges.forEach((col, j) => {
    const positions = [],
      indices = [];
    const radius = 39 - j * 7;
    let noise = 0;
    for (let i = 0; i <= 420; i++) {
      const a = (i * tau) / 420;
      noise = 0.65 * noise + rand() - 0.5;
      const h =
        2.45 - j * 1.1 + (1.25 - j * 0.19) * sin(a * 9 + j * 4) + 0.5 * sin(a * 28 - j) + noise * 0.51;
      positions.push(radius * sin(a), h, radius * cos(a), radius * sin(a), -18, radius * cos(a));
      const k = i * 2;
      if (i) indices.push(k - 2, k - 1, k, k - 1, k + 1, k);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    mesh(root, geo, ink(col));
  });
  const water = new T.ShaderMaterial({
    uniforms: {
      t: { value: 0 },
      base: { value: new T.Color(day ? 0xc37d76 : 0x102446) },
      glint: { value: new T.Color(day ? 0xffc68c : 0x498bb4) },
    },
    vertexShader:
      'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}',
    fragmentShader: `uniform vec3 base,glint;uniform float t;varying vec3 p;
      void main(){
        float wave=sin(p.y*21.+t+sin(p.x*3.))+sin(p.y*36.-1.24*t+p.x);
        gl_FragColor=vec4(mix(base,glint,.09+smoothstep(1.36,1.98,wave)*.45),1.);
        #include <colorspace_fragment>
      }`,
  });
  mesh(root, new T.CircleGeometry(36, 80), water, 0, -0.9).rotation.x = -PI / 2;
  const floor = solid(day ? 0xc08d68 : 0x24374c),
    gold = solid(day ? 0x89493a : 0xad7648);
  const trim = ink(day ? 0xffe3b2 : 0xffcf81),
    wood = solid(day ? 0x713d35 : 0x2b3549);
  const light = ink(day ? 0xffe8b9 : 0x92eefd);
  function horizontal(p: T.Group, r: number, y: number, tube: number, m: T.Material) {
    const hoop = mesh(p, new T.TorusGeometry(r, tube, 6, 120), m, 0, y);
    hoop.rotation.x = Math.PI / 2;
    return hoop;
  }
  mesh(root, new T.CylinderGeometry(3.65, 3.8, 0.43, 96), wood, 0, -0.24);
  const deck = mesh(root, new T.CylinderGeometry(3.55, 3.55, 0.06, 96), floor, 0, -0.03);
  deck.receiveShadow = true;
  for (const r of [0.82, 1.78, 1.83, 3.1, 3.46]) horizontal(root, r, 0.001, 0.006, gold);
  horizontal(root, 3.62, -0.036, 0.026, trim);
  const tick = new T.BoxGeometry(0.012, 0.004, 0.068);
  for (let i = 0; i < 80; i++) {
    const a = (tau * i) / 80;
    const mark = mesh(root, tick, i % 5 === 0 ? trim : gold, 1.702 * sin(a), 0.002, 1.702 * cos(a));
    mark.rotation.y = a;
    if (i % 5 === 0) mark.scale.set(1.5, 1, 2.6);
  }
  const lamp = new T.CylinderGeometry(0.078, 0.064, 0.25, 8);
  const shaft = new T.CylinderGeometry(0.026, 0.045, 0.63, 8);
  const cap = new T.CylinderGeometry(0.085, 0.106, 0.045, 8);
  const lantern = ink(0xffca7b);
  for (let i = 0; i < 16; i++) {
    const a = (i * tau) / 16;
    const post = group(root, 3.27 * sin(a), 0, 3.27 * cos(a));
    mesh(post, shaft, wood, 0, 0.31);
    mesh(post, lamp, lantern, 0, 0.737);
    for (const y of [0.62, 0.87]) mesh(post, cap, gold, 0, y);
    if (a < 1.15 || a > 5.12) post.position.y = -0.86;
  }
  const stellar = group(root, 0, 1.32, -2.43);
  if (!day) {
    const stars = [];
    for (let i = 0; i < 3200; i++) {
      const a = rand() * tau,
        h = rand() * 1.5;
      stars.push(34 * cos(h) * sin(a), 34 * sin(h), 34 * cos(h) * cos(a));
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(stars, 3));
    root.add(
      new T.Points(
        geo,
        new T.PointsMaterial({ color: 0xffedd3, size: 0.046, transparent: true, opacity: 0.83 }),
      ),
    );
    for (const r of [1.47, 1.56, 2.03])
      mesh(
        stellar,
        new T.TorusGeometry(r, r === 1.56 ? 0.016 : 0.006, 8, 128),
        r === 1.56 ? gold : trim,
      );
    const diamond = new T.OctahedronGeometry(0.048);
    for (let i = 0; i < 12; i++) {
      const a = (i * tau) / 12;
      const star = mesh(stellar, diamond, trim, 1.75 * sin(a), 1.75 * cos(a));
      star.rotation.z = -a;
      star.scale.y = 2.8;
    }
    const orbit = mesh(stellar, new T.TorusGeometry(2.33, 0.007, 6, 156), light);
    orbit.rotation.x = 1.23;
    orbit.rotation.z = 0.36;
    mesh(orbit, new T.SphereGeometry(0.11, 20, 12), trim, 2.33);
    for (let j = 0; j < 14; j++) {
      const a = (j * tau) / 14;
      const tower = group(root, 6.7 * sin(a), -0.83, 6.7 * cos(a));
      const h = 0.48 + rand() * 2.23;
      mesh(tower, new T.CylinderGeometry(0.106, 0.21, h, 8), wood, 0, h / 2);
      mesh(tower, new T.OctahedronGeometry(0.174), light, 0, h + 0.29).scale.y = 1.5;
    }
  } else {
    // Plum trees and lantern strings on a garden terrace.
    for (const s of [-1, 1]) {
      const tree = group(root, 3.3 * s, -0.1, -2.3);
      line(
        tree,
        [
          [0, 0, 0],
          [0.18 * s, 1, 0.05],
          [-0.18 * s, 2, 0],
          [-0.08 * s, 3.4, -0.3],
        ],
        0.127,
        wood,
      );
      const flowers = new T.InstancedMesh(
        new T.IcosahedronGeometry(1, 0),
        new T.MeshStandardMaterial(),
        144,
      );
      const o = new T.Object3D();
      for (let b = 0; b < 6; b++) {
        const x = (rand() * 2.9 - 1.85) * s,
          y = 2.28 + rand() * 1.73,
          z = rand() * 2 - 1;
        line(
          tree,
          [
            [0, 1 + b * 0.19, 0],
            [x * 0.69, y - 0.57, z * 0.71],
            [x, y, z],
          ],
          0.054,
          wood,
        );
        for (let k = 0; k < 24; k++) {
          const i = b * 24 + k;
          o.position.set(x + rand() * 1.35 - 0.68, y + rand() * 0.58 - 0.29, z + rand() - 0.5);
          o.scale.set(0.18 + rand() * 0.26, 0.14 + rand() * 0.17, 0.27);
          o.rotation.y = rand() * tau;
          o.updateMatrix();
          flowers.setMatrixAt(i, o.matrix);
          flowers.setColorAt(i, new T.Color([0xfeb9ad, 0xad5161, 0xf58381, 0xffd7c5][i % 4]));
        }
      }
      tree.add(flowers);
      const cable = line(
        root,
        [
          [s * 3.2, 2.93, -2.2],
          [s * 1.65, 2.4, -3.2],
          [0, 2.7, -3.8],
        ],
        0.011,
        wood,
      );
      for (let i = 0; i < 5; i++) {
        const anchor = cable.geometry.parameters.path.getPointAt((i + 0.5) / 5);
        const { x, z } = anchor;
        const y = anchor.y - 0.33;
        mesh(
          root,
          new T.SphereGeometry(0.116, 12, 10),
          i % 2 === 0 ? lantern : solid(0xe04b38),
          x,
          y,
          z,
        ).scale.y = 1.31;
        mesh(root, shaft, gold, x, y + 0.18, z).scale.set(0.3, 0.5, 0.3);
      }
    }
  }
  const n = day ? 108 : 190;
  const dust = new T.InstancedMesh(new T.OctahedronGeometry(1), day ? ink(0xffd0c7) : light, n);
  dust.frustumCulled = false;
  const obj = new T.Object3D();
  const field = Array.from({ length: n }, () => [rand(), rand(), rand(), rand()]);
  fx.add(dust);
  const rim = new T.DirectionalLight(day ? 0xffb278 : 0x75dfff, 2.35);
  rim.position.set(-2, 3, -4);
  root.add(rim);
  const wave = horizontal(fx, 1, 0.016, 0.007, light);
  return {
    root,
    dispose: () => disposeTree(root),
    update(t: number, show: boolean, effects: boolean) {
      water.uniforms.t.value = t;
      sky.uniforms.time.value = t;
      stellar.rotation.z = t * 0.093;
      if (stellar.children.length) stellar.children[stellar.children.length - 1].rotation.z = t * 0.31;
      fx.visible = effects;
      if (!effects) return;
      const burst = t % 5;
      wave.visible = show && burst < 1.5;
      wave.scale.setScalar(0.1 + burst * 2.1);
      const pop = show && burst < 2;
      for (let i = 0; i < n; i++) {
        const [x, y, z, w] = field[i];
        const a = t * 0.25 + x * tau;
        if (pop && i < 48) {
          const r = 0.15 + burst * (0.6 + w);
          obj.position.set(
            r * sin(tau * x),
            1.14 + burst * (0.5 + y * 2) - 0.87 * burst * burst,
            r * cos(tau * x),
          );
          obj.scale.setScalar(0.024 * (1 - burst * 0.5));
        } else {
          obj.position.set(
            (x - 0.5) * 13 + 0.4 * sin(a),
            ((((y * 6 + (day ? -t : t) * (0.25 + w * 0.2)) % 6) + 6) % 6) - 0.3,
            (z - 0.68) * 10,
          );
          const scale = day ? 0.024 : 0.006 + 0.009 * (1 + cos(a * 6));
          obj.scale.set(scale, scale * (day ? 1.8 : 1.22), scale * 0.44);
        }
        obj.rotation.set(a, t + w, a * 2);
        obj.updateMatrix();
        dust.setMatrixAt(i, obj.matrix);
      }
      dust.instanceMatrix.needsUpdate = true;
    },
  };
}
