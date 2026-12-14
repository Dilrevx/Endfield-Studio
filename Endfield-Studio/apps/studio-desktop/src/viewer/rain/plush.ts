import * as T from 'three';
import { group, mesh, line } from '../stage/objects';
import { current, type Rehearsal } from './script';

export const paint = (color: string) => new T.MeshStandardMaterial({ color, roughness: 0.85 });
export function oval(
  parent: T.Object3D,
  mat: T.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  const o = mesh(parent, new T.SphereGeometry(1, 28, 20), mat, x, y, z);
  o.scale.set(w, h, d);
  return o;
}
const TAU = 2 * Math.PI;
const ease = (value: number, target: number, k: number) => value + (target - value) * k;

function tabbyEar(head: T.Group, side: number, coat: T.Material, inside: T.Material) {
  const ear = group(head, side * 0.43, 0.34);
  ear.rotation.z = -side * 0.35;
  for (const [material, scale, z] of [
    [coat, 1, 0],
    [inside, 0.62, 0.103],
  ] as const) {
    const contour = [0, 0.2, 0.253, 0.244, 0.217, 0.175, 0.123, 0.08, 0.05, 0].map(
      (x, i) => new T.Vector2(x, (i - 1) * 0.063),
    );
    const piece = mesh(ear, new T.LatheGeometry(contour, 24), material, 0, 0.04, z);
    piece.scale.set(scale, scale, 0.68 * scale);
  }
  return ear;
}

// Each forepaw has a shoulder, an elbow and a mitten. The two sweeps cross at
// different heights so both mittens remain visible in the shared embrace.
function arm(parent: T.Group, fur: T.Material, paw: T.Material) {
  const a = oval(parent, fur, 0, 0, 0, 0.145, 0.26, 0.145);
  const b = oval(parent, fur, 0, 0, 0, 0.147, 0.22, 0.147);
  const hand = oval(parent, paw, 0, 0, 0, 0.165, 0.15, 0.166);
  const up = new T.Vector3(0, 1, 0),
    axis = new T.Vector3();
  function span(obj: T.Mesh, start: T.Vector3, end: T.Vector3) {
    axis.subVectors(end, start);
    obj.scale.y = axis.length() / 2 + 0.108;
    obj.position.lerpVectors(start, end, 0.5);
    obj.quaternion.setFromUnitVectors(up, axis.normalize());
  }
  return (from: T.Vector3, elbow: T.Vector3, to: T.Vector3) => {
    span(a, from, elbow);
    span(b, elbow, to);
    hand.position.copy(to);
  };
}

export type Drag = { side: number; x: number };
type Take = Rehearsal['live'];
export function choreography(seed: number, count: number) {
  // Derive a reproducible step, turn, bounce and raised paw from each half bar.
  let x = (seed ^ Math.imul(0x9e3779b9, (count % 16) + 1)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return (x ^ (x >>> 16)) >>> 0;
}

export function makePlush(scene: T.Object3D, side: -1 | 1, shadow: T.Material) {
  const cat = side === -1,
    toward = -side;
  const root = group(scene),
    body = group(root),
    head = group(body, 0, 1.55, 0.02);
  const coat = paint(cat ? '#ed984e' : '#fff1d9'),
    cream = paint('#fff1d3'),
    fluff = paint('#fffbeb');
  const inner = paint(cat ? '#fb8971' : '#f9afa8'),
    cocoa = paint('#47272a'),
    nose = paint('#99534b'),
    ginger = paint('#bc572e');
  const scarf = paint(cat ? '#218784' : '#db4758'),
    trim = paint(cat ? '#8ce2c3' : '#ffb38c');
  const eyeMat = new T.MeshStandardMaterial({ color: '#301a21', roughness: 0.19 });
  const glint = new T.MeshBasicMaterial({ color: 0xfffcf1 });
  const blush = paint('#f89683');
  const contact = mesh(scene, new T.PlaneGeometry(2.14, 1.24), shadow);
  contact.rotation.x = -Math.PI / 2;
  const feet = [-1, 1].map((s) => oval(root, cream, s * 0.236, 0.155, 0.107, 0.219, 0.157, 0.288));
  oval(body, coat, 0, 0.705, 0, 0.49, 0.608, 0.43);
  oval(body, cream, 0, 0.71, 0.2, 0.421, 0.51, 0.27);
  const tail = group(body, side * 0.31, 0.44, -0.1);
  if (cat) {
    line(
      tail,
      [
        [0, 0, 0],
        [-0.34, -0.113, 0],
        [-0.65, 0.036, 0],
        [-0.69, 0.32, 0],
      ],
      0.102,
      coat,
    );
    oval(tail, cream, -0.69, 0.32, 0, 0.102, 0.148, 0.104);
  } else oval(tail, fluff, 0.2, 0, 0, 0.207, 0.203, 0.201);
  const muffler = group(body, 0, 1.082, 0);
  const end = group(muffler, 0.31 * side, -0.01, 0.39);
  end.rotation.z = 0.25 * side;
  oval(end, scarf, 0, -0.247, 0, 0.127, 0.36, 0.087);
  for (const y of [-0.419, -0.487])
    oval(end, trim, 0, y, 0.006, 0.117 - (y < -0.45 ? 0.018 : 0), 0.021, 0.075);
  for (const y of [0, 0.122]) {
    const band = mesh(muffler, new T.TorusGeometry(0.455, 0.119, 14, 52), scarf, 0, y, 0);
    band.rotation.x = Math.PI / 2;
    band.scale.y = 0.924;
    band.rotation.y = side * (y ? -0.11 : 0.07);
  }
  for (let i = -8; i <= 8; i++) {
    const a = i * 0.164;
    oval(
      muffler,
      trim,
      0.562 * Math.sin(a),
      -0.024 + side * 0.035 * Math.sin(a),
      0.531 * Math.cos(a),
      0.025,
      0.013,
      0.013,
    ).rotation.y = a;
  }
  const outer = arm(body, coat, cream),
    inside = arm(body, coat, cream);
  oval(head, coat, 0, 0, 0, 0.696, 0.604, 0.571);
  const ears = [-1, 1].map((s) => {
    if (cat) return tabbyEar(head, s, coat, inner);
    const ear = group(head, s * 0.285, 0.365, 0);
    oval(ear, coat, 0, 0.322, 0, 0.179, 0.465, 0.144);
    oval(ear, inner, 0, 0.353, 0.043, 0.117, 0.361, 0.117);
    return ear;
  });
  if (cat) {
    for (const s of [-1, 0, 1]) {
      const stripe = oval(head, ginger, s * 0.176, 0.477, 0.314, 0.055, s ? 0.108 : 0.155, 0.052);
      stripe.rotation.x = -0.86;
      stripe.rotation.z = s * 0.22;
    }
    for (const s of [-1, 1]) {
      for (const y of [0, 0.128]) {
        const stripe = oval(head, ginger, 0.59 * s, y, 0.268, 0.077, 0.026, 0.114);
        stripe.rotation.y = s * 0.72;
        stripe.rotation.z = 0.2 * s;
      }
    }
  } else {
    const flower = group(head, 0.423, 0.399, 0.293);
    for (let i = 0; i < 5; i++) {
      const a = (i * TAU) / 5;
      oval(
        flower,
        fluff,
        0.099 * Math.sin(a),
        0.099 * Math.cos(a),
        0,
        0.063,
        0.098,
        0.047,
      ).rotation.z = -a;
    }
    oval(flower, paint('#ffb426'), 0, 0, 0.046, 0.078, 0.078, 0.05);
  }
  const cheeks = [-1, 1].map((s) => {
    const cheek = oval(head, blush, s * 0.405, -0.138, 0.438, 0.127, 0.063, 0.023);
    cheek.rotation.y = s * 0.61;
    cheek.rotation.x = 0.19;
    return cheek;
  });
  const eyes = [-1, 1].map((s) => {
    const pivot = group(head, s * 0.241, 0.011, 0.534);
    pivot.rotation.y = s * 0.325;
    const open = group(pivot);
    oval(open, eyeMat, 0, 0, 0, 0.079, 0.099, 0.042);
    oval(open, glint, -0.022, 0.038, 0.036, 0.023, 0.023, 0.01);
    oval(open, glint, 0.025, -0.026, 0.038, 0.01, 0.01, 0.006);
    const closed = line(
      pivot,
      [
        [-0.074, -0.008, 0.019],
        [0, 0.034, 0.021],
        [0.074, -0.008, 0.019],
      ],
      0.017,
      cocoa,
    );
    return { open, closed };
  });
  for (const s of [-1, 1]) {
    oval(head, cat ? cream : fluff, s * 0.071, -0.158, 0.504, 0.138, 0.111, 0.078);
    line(
      head,
      [
        [0, -0.144, 0.594],
        [s * 0.051, -0.184, 0.59],
        [s * 0.101, -0.159, 0.581],
      ],
      0.0125,
      cocoa,
    );
    if (cat)
      for (const t of [-1, 1]) {
        line(
          head,
          [
            [s * 0.503, -0.154 + t * 0.047, 0.404],
            [s * 0.663, -0.17 + t * 0.066, 0.32],
            [s * 0.768, -0.179 + t * 0.091, 0.286],
          ],
          0.0085,
          cocoa,
        );
      }
  }
  oval(head, nose, 0, -0.106, 0.592, 0.052, 0.035, 0.032);
  let hug = 0,
    shy = 0,
    cold = 0,
    invite = 0,
    dance = 0,
    walk = 0,
    squeeze = 0;
  root.position.x = side * 1.04;
  function update(take: Take, k: number, drag?: Drag) {
    const { action, seed } = current(take),
      t = take.elapsed;
    const together = action === 'hug' || action === 'warm';
    hug = ease(hug, Number(together), k);
    squeeze = ease(squeeze, Number(action === 'warm'), k);
    shy = ease(shy, Number(action === 'shy'), k);
    invite = ease(invite, Number(action === 'invite'), k);
    dance = ease(dance, Number(action === 'dance'), k);
    walk = ease(walk, Number(action === 'out'), k);
    cold = ease(cold, Number(action === 'cold'), k);
    const pulse = Math.sin(2.63 * t + side * 0.29);
    const tremor = cold * (0.5 + 0.5 * Math.sin(4.5 * t)) * Math.sin(38 * t + side);
    const steps = t * 2,
      step = Math.floor(steps),
      phase = steps - step;
    const move = choreography(seed, Math.floor(steps / 2));
    const turn = move % 4,
      foot = step % 2 === 0 ? 1 : -1;
    const bounce = Math.sin(Math.PI * phase) ** 2,
      rhythm = Math.sin(steps * Math.PI);
    const traveling = walk * Math.sin(t * 5);
    const hop = dance * bounce * (turn === 0 ? 0.23 : 0.099);
    const drift = dance * Math.sin((steps * Math.PI) / 2) * 0.19;
    const snuggle = hug * (0.2 + 0.8 * squeeze) * Math.max(0, Math.sin(t * 1.9));
    const blip = Math.sin(3.7 * t);
    const target =
      side * (1.033 - 0.452 * hug - 0.135 * shy - 0.286 * walk - 0.049 * invite) +
      take.offset +
      drift +
      walk * Math.sin(t * 0.85) * 0.61;
    root.position.x = ease(
      root.position.x,
      drag?.side === side ? drag.x : target,
      drag?.side === side ? Math.max(0.45, k) : k,
    );
    root.position.z = side * hug * 0.158 - walk * 0.51;
    root.position.y = hop + Math.abs(traveling) * 0.048;
    contact.position.set(root.position.x, 0.008, root.position.z);
    contact.scale.setScalar(1 - hop * 0.56);
    const spin =
      action === 'dance' && turn === 3
        ? Math.PI * 2 * T.MathUtils.smoothstep(steps % 2, 0.15, 1.86)
        : 0;
    const yaw =
      toward * (0.16 + 0.32 * invite + 0.09 * hug) +
      dance * rhythm * 0.365 +
      walk * 0.36 * Math.cos(t * 0.85);
    const diff = spin * toward - root.rotation.y;
    root.rotation.y += Math.atan2(Math.sin(diff), Math.cos(diff)) * Math.min(1, k * 2.5);
    body.rotation.y = yaw * (1 - hug * 0.79);
    body.position.y = 0.017 * pulse - 0.048 * cold + 0.014 * tremor - 0.055 * shy - 0.024 * snuggle;
    body.position.x = 0.021 * tremor;
    tail.rotation.z = side * (0.15 + 0.2 * Math.sin(3 * t) + 0.13 * rhythm * dance);
    head.position.x = side * 0.047 * hug;
    head.position.y = 1.595 + 0.015 * pulse - 0.026 * shy + 0.03 * side * hug;
    head.rotation.y =
      toward * (0.08 + 0.3 * invite + 0.13 * hug - 0.47 * shy + 0.13 * Math.sin(t * 2.4) * shy) +
      dance * rhythm * 0.14;
    head.rotation.x =
      0.055 + 0.049 * pulse + cold * 0.118 + 0.25 * shy + 0.084 * snuggle - 0.1 * walk;
    head.rotation.z =
      0.029 * blip +
      side * (0.185 * shy - 0.08 * invite - 0.11 * hug - 0.074 * snuggle) +
      0.13 * dance * rhythm;
    muffler.rotation.z = 0.018 * pulse;
    const happy = hug > 0.72 || (dance > 0.58 && turn === 0);
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      ears[i].rotation.z =
        -s * ((cat ? 0.35 : 0.186) + 0.068 * pulse + 0.16 * shy + 0.105 * cold) +
        dance * rhythm * 0.147;
      ears[i].rotation.x = -0.122 * shy + 0.082 * blip;
      const blink = Math.min(1, Math.abs(((t + (cat ? 0.78 : 1.31)) % 3.09) - 1.6) * 11);
      eyes[i].closed.visible = happy;
      eyes[i].open.visible = !happy;
      eyes[i].open.scale.y = 0.082 + 0.918 * blink;
      cheeks[i].scale.x = 0.113 + 0.035 * shy + 0.019 * hug;
      feet[i].position.y =
        0.153 + Math.max(0, s * traveling) * 0.153 + dance * Math.max(0, s * rhythm) * 0.092;
      feet[i].position.z = 0.107 + 0.11 * s * walk * Math.cos(t * 5);
      feet[i].position.x = s * 0.233 + dance * (turn === 1 ? 0.14 : 0.057) * foot * bounce;
    }
    const v = (x: number, y: number, z: number) => new T.Vector3(x * toward, y, z);
    const raise = dance * (0.55 + 0.42 * rhythm * (turn === 2 ? -1 : 1));
    outer(
      v(-0.347, 0.899, 0.092),
      v(-0.588 + 0.55 * hug, 0.68 + 0.25 * raise, 0.231 + 0.369 * hug),
      v(
        -0.504 + 0.513 * shy + 0.318 * cold + 1.421 * hug - 0.17 * raise,
        0.537 +
          0.283 * cold +
          0.533 * shy +
          (0.173 + side * 0.145) * hug +
          0.759 * raise +
          0.128 * traveling,
        0.296 + 0.247 * cold + 0.277 * shy + 0.311 * hug,
      ),
    );
    const near = v(
      0.435 - 0.296 * cold - 0.324 * shy + 0.2 * invite + 0.388 * hug + 0.206 * (dance - raise),
      0.533 +
        0.289 * cold +
        0.502 * shy +
        0.54 * invite +
        0.254 * hug +
        0.787 * (dance - raise) -
        0.111 * traveling,
      0.282 + 0.266 * cold + 0.268 * shy - 0.626 * hug,
    );
    const grip = v(0.718, 0.825 + side * 0.122, 0.412).applyAxisAngle(
      new T.Vector3(0, 1, 0),
      -body.rotation.y,
    );
    inside(
      v(0.361, 0.906, 0.078),
      v(
        0.516 - 0.089 * shy,
        0.686 + 0.196 * invite + 0.114 * hug,
        0.18 - 0.53 * hug + 0.131 * walk,
      ),
      near.lerp(grip, walk),
    );
  }
  return { root, update };
}

export function heartShape() {
  const s = new T.Shape();
  s.moveTo(0, -0.88);
  s.bezierCurveTo(-1.66, 0.04, -0.94, 1.23, 0, 0.58);
  s.bezierCurveTo(0.94, 1.23, 1.66, 0.04, 0, -0.88);
  return new T.ShapeGeometry(s);
}
