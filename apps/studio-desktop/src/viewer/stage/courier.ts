import * as T from 'three';
import { group, mesh, line } from './objects';
import { smooth, type Gesture, type Mood } from './sequence';

const { sin, cos, PI } = Math;
const turn = 2 * PI;

/** An original articulated hover courier. Joints and trailing fins use different phase lags. */
export function makeCourier(parent: T.Object3D) {
  const root = group(parent);
  const shell = new T.MeshStandardMaterial({ color: 0xffecd2, roughness: 0.31, metalness: 0.12 });
  const graphite = new T.MeshStandardMaterial({ color: 0x182637, roughness: 0.4 });
  const bronze = new T.MeshStandardMaterial({ color: 0xe89848, metalness: 0.4, roughness: 0.29 });
  const red = new T.MeshStandardMaterial({ color: 0xf0442c, roughness: 0.7 });
  const light = new T.MeshBasicMaterial({ color: 0x87fff3 });
  const face = new T.MeshStandardMaterial({ color: 0x071626, roughness: 0.15, metalness: 0.12 });
  const pink = new T.MeshBasicMaterial({ color: 0xff9882 });
  const unit = new T.SphereGeometry(1, 40, 24);
  function egg(
    p: T.Object3D,
    m: T.Material,
    x: number,
    y: number,
    z: number,
    a: number,
    b: number,
    c: number,
  ) {
    const o = mesh(p, unit, m, x, y, z);
    o.scale.set(a, b, c);
    return o;
  }
  function ring(p: T.Object3D, mat: T.Material, r: number, w: number, y: number) {
    const o = mesh(p, new T.TorusGeometry(r, w, 12, 60), mat, 0, y);
    o.rotation.x = PI / 2;
    return o;
  }
  const torso = group(root);
  egg(torso, graphite, 0, -0.09, 0, 0.255, 0.32, 0.218);
  egg(torso, shell, 0, -0.035, 0.008, 0.265, 0.28, 0.228);
  ring(torso, bronze, 0.187, 0.024, -0.305);
  ring(torso, light, 0.129, 0.016, -0.383);
  egg(torso, light, 0, -0.39, 0, 0.102, 0.03, 0.102);
  const brooch = group(torso, 0, -0.09, 0.231);
  brooch.rotation.x = -0.15;
  mesh(brooch, new T.TorusGeometry(0.066, 0.014, 8, 32), bronze);
  mesh(brooch, new T.OctahedronGeometry(0.046), light);
  const scarf = ring(torso, red, 0.208, 0.071, 0.145);
  scarf.rotation.y = 0.12;
  egg(torso, red, 0.208, 0.136, 0.118, 0.084, 0.092, 0.081);
  const tails = [0, 1].map((i) => {
    let previous = group(torso, 0.226, 0.149, 0.075 - 0.08 * i);
    previous.rotation.y = 0.7 + i * 0.45;
    return Array.from({ length: 10 }, (_, j) => {
      previous = group(previous, j ? 0.08 : 0, 0, 0);
      mesh(previous, new T.BoxGeometry(0.091, 0.123 - 0.004 * j, 0.018), j === 8 ? bronze : red, 0.04);
      return previous;
    });
  });
  const head = group(torso, 0, 0.485);
  egg(head, shell, 0, 0, 0, 0.449, 0.36, 0.374);
  egg(head, bronze, 0, -0.017, 0.12, 0.413, 0.322, 0.32);
  egg(head, face, 0, -0.017, 0.14, 0.402, 0.309, 0.321);
  const mouth = line(
    head,
    [
      [-0.039, -0.067, 0.456],
      [0, -0.086, 0.454],
      [0.039, -0.067, 0.456],
    ],
    0.008,
    light,
  );
  const wonder = egg(head, light, 0, -0.087, 0.453, 0.024, 0.029, 0.008);
  const visor = group(head, 0, 0.038, 0.44);
  const sides = [-1, 1].map((s) => {
    const eye = egg(visor, light, s * 0.132, 0, 0, 0.031, 0.064, 0.016);
    const crescent = line(
      visor,
      [
        [s * 0.132 - 0.047, 0, -0.016],
        [s * 0.132, 0.034, 0],
        [s * 0.132 + 0.047, 0, -0.016],
      ],
      0.012,
      light,
    );
    const blush = egg(head, pink, s * 0.207, -0.05, 0.415, 0.047, 0.016, 0.009);
    blush.rotation.y = s * 0.52;
    const disc = group(head, 0.414 * s, -0.018);
    disc.rotation.z = (-s * PI) / 2;
    mesh(disc, new T.CylinderGeometry(0.138, 0.155, 0.096, 48), graphite);
    ring(disc, bronze, 0.114, 0.018, 0.05);
    egg(disc, shell, 0, 0.05, 0, 0.104, 0.047, 0.104);
    egg(disc, light, 0, 0.09, 0, 0.051, 0.012, 0.051);
    const fin = group(head, 0.29 * s, 0.19, -0.05);
    egg(fin, bronze, 0, 0.13, 0, 0.085, 0.218, 0.06);
    egg(fin, shell, 0, 0.283, -0.01, 0.079, 0.237, 0.055);
    egg(fin, red, 0, 0.3, 0.039, 0.02, 0.124, 0.012);
    const upper = group(torso, 0.241 * s, 0.025, 0);
    egg(upper, graphite, 0, -0.08, 0, 0.075, 0.145, 0.082);
    egg(upper, bronze, 0, -0.17, 0, 0.079, 0.076, 0.076);
    const elbow = group(upper, 0, -0.186);
    egg(elbow, shell, 0, -0.1, 0.01, 0.093, 0.149, 0.097);
    ring(elbow, bronze, 0.074, 0.014, -0.188);
    egg(elbow, graphite, 0, -0.232, 0.012, 0.071, 0.075, 0.069);
    egg(elbow, graphite, -s * 0.052, -0.21, 0.06, 0.032, 0.057, 0.035);
    return { s, upper, elbow, eye, crescent, blush, fin };
  });
  root.traverse((o) => {
    if (o instanceof T.Mesh) o.castShadow = true;
  });
  const shadow = egg(
    root,
    new T.MeshBasicMaterial({ transparent: true, opacity: 0.26, color: 0x071020 }),
    0,
    0,
    0,
    0.334,
    0.003,
    0.218,
  );
  const firefly = mesh(root, new T.OctahedronGeometry(0.06), light);
  const halo = mesh(firefly, new T.TorusGeometry(0.1, 0.005, 6, 22), bronze);
  const aura = new T.PointLight(0x65ffe5, 0.33, 1.75);
  firefly.add(aura);
  return {
    root,
    pose(time: number, action: Gesture, phase: number, weight: number, mood: Mood, daily: boolean) {
      const strength = (a: Gesture) => (action === a ? weight : 0);
      const wave = strength('greet'),
        look = strength('look'),
        reach = strength('reach');
      const sleep = strength('doze'),
        spin = strength('spin');
      const bob = sin((turn * time) / 3);
      const yy = 0.885 + 0.049 * bob - 0.22 * sleep + 0.12 * spin;
      torso.position.set(
        (daily ? 0.34 : 0.092) * sin((turn * time) / 15),
        yy,
        0.091 * cos((turn * time) / 10),
      );
      torso.rotation.set(
        0.045 * bob + 0.13 * sleep,
        0.21 * sin((turn * time) / 10) +
          0.45 * look +
          (action === 'spin' ? turn * smooth(phase / 5) : 0),
        0.035 * sin((turn * time) / 5) + 0.116 * wave - 0.12 * reach,
      );
      shadow.position.set(torso.position.x, 0.005, torso.position.z);
      shadow.scale.x = 0.265 + 0.12 * (1 - yy);
      head.rotation.set(
        0.08 * sin((turn * time) / 5) + 0.36 * sleep - 0.21 * reach,
        -0.15 * sin((turn * time) / 10) + 0.54 * look * sin(phase),
        -0.16 * wave + 0.13 * look + 0.028 * cos((turn * time) / 5),
      );
      firefly.position.set(
        0.72 + 0.14 * cos((turn * time) / 5),
        1.35 + 0.13 * sin((turn * time) / 3) + reach * 0.29,
        0.28 + 0.24 * sin((turn * time) / 10),
      );
      firefly.rotation.set(time, time * 1.8, time * 0.9);
      halo.rotation.y = time;
      const blink = Math.pow(Math.max(0, cos((time * turn) / 3.75)), 340);
      const sleeping = mood === 'sleep' || (mood === 'auto' && sleep > 0.45);
      const happy = mood === 'smile' || (mood === 'auto' && wave > 0.35);
      const surprised = mood === 'wonder' || (mood === 'auto' && reach > 0.48);
      mouth.visible = !surprised;
      wonder.visible = surprised;
      visor.position.x = 0.022 * look * sin(phase);
      for (const { s, fin, eye, upper, elbow, crescent, blush } of sides) {
        fin.rotation.z =
          -s *
          (0.43 +
            0.08 * sin((turn * time) / 3 - 0.3) +
            spin * 0.5 +
            sleep * 0.84 +
            wave * 0.11 * sin(phase * 6));
        fin.rotation.x = -0.32 - 0.12 * bob;
        upper.rotation.z =
          s *
          (0.38 +
            0.078 * cos((turn * time) / 3) +
            spin * 0.96 +
            (s < 0 ? wave * (1.85 + 0.23 * sin(phase * 6)) : reach * 1.51));
        upper.rotation.x = -0.17 - 0.14 * look - reach * 0.36;
        elbow.rotation.z =
          s * (0.08 + (s < 0 ? wave * (0.42 + 0.28 * sin(phase * 6 - 0.45)) : reach * 0.45));
        elbow.rotation.x = -0.24 - 0.36 * sleep;
        eye.visible = !happy;
        eye.scale.y = sleeping ? 0.007 : (0.064 + 0.024 * Number(surprised)) * (1 - 0.92 * blink);
        eye.scale.x = sleeping ? 0.05 : 0.031;
        crescent.visible = happy;
        blush.visible = happy || sleeping;
      }
      tails.forEach((tail, i) =>
        tail.forEach((joint, j) => {
          joint.rotation.z =
            (j === 0 ? -0.5 + i * 0.25 : 0.045) + 0.085 * sin((turn * time) / 3 - j * 0.65 + i);
          joint.rotation.y = -0.07 * sin((turn * time) / 5 - j * 0.47) - spin * 0.06;
        }),
      );
    },
  };
}
