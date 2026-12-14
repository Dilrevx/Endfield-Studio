import * as T from 'three';
import { group, mesh, randomSeries, line } from '../stage/objects';
import { oval, paint } from './plush';

function surface(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}

export function softSpot() {
  return surface(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.34, '#ffffffad');
    g.addColorStop(0.76, '#ffffff17');
    g.addColorStop(1, '#ffffff00');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
}

function distantTown() {
  return surface(2000, 840, (c) => {
    const rand = randomSeries(19334),
      sky = c.createLinearGradient(0, 0, 0, 840);
    sky.addColorStop(0, '#253352');
    sky.addColorStop(0.53, '#889fbd');
    sky.addColorStop(0.7, '#597a91');
    sky.addColorStop(1, '#283c58');
    c.fillStyle = sky;
    c.fillRect(0, 0, 2000, 840);
    // Layered hills, roof ridges and sparse lights across the river.
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.moveTo(0, 840);
      for (let x = 0; x <= 2000; x += 6)
        c.lineTo(
          x,
          282 + i * 57 + 52 * Math.sin(x * 0.009 + i) + 37 * Math.sin(x * 0.021) + rand() * 10,
        );
      c.lineTo(2000, 840);
      c.fillStyle = ['#6b83a2', '#526c90', '#435c7b'][i];
      c.fill();
    }
    for (let r = 0; r < 2; r++) {
      for (let x = 0; x < 2000; ) {
        const w = 62 + rand() * 110,
          y = 427 + 72 * r - rand() * 103;
        c.fillStyle = r ? '#2e4a68' : '#445f80';
        c.fillRect(x, y, w, 611 - y);
        for (let a = x + 9; a < x + w - 18; a += 18) {
          for (let y1 = y + 14; y1 < 582; y1 += 34) {
            if (rand() > 0.66) continue;
            c.fillStyle = rand() > 0.39 ? '#527192' : rand() > 0.5 ? '#f6b47b' : '#ffe8b7';
            c.fillRect(a, y1, 12, 18);
          }
        }
        c.fillStyle = r ? '#253a5b' : '#3b5071';
        c.beginPath();
        c.moveTo(x - 22, y + 4);
        c.quadraticCurveTo(x - 2, y + 8, x + 24, y - 31);
        c.lineTo(x + w - 26, y - 31);
        c.quadraticCurveTo(x + w, y + 6, x + w + 17, y + 4);
        c.closePath();
        c.fill();
        x += w + rand() * 16;
      }
    }
    for (let i = 0; i < 3; i++) {
      c.strokeStyle = '#2c425dcc';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(0, 189 + i * 20);
      c.quadraticCurveTo(1150, 508 + i * 5, 2000, 140 + i * 25);
      c.stroke();
    }
    c.fillStyle = '#385674';
    c.fillRect(0, 574, 2000, 266);
    for (let i = 0; i < 145; i++) {
      const x = rand() * 2000,
        y = 445 + rand() * 143,
        r = rand() * 11 + 3;
      const col = rand() > 0.6 ? '#ffe2ad' : '#b3eafa';
      c.fillStyle = col;
      c.globalAlpha = 0.22 + rand() * 0.52;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
      for (let j = 0; j < 17; j++) {
        c.globalAlpha = 0.13 * rand();
        c.fillRect(x - 9 + rand() * 12, 589 + j * 8, rand() * 24, 3);
      }
    }
    c.globalAlpha = 1;
    for (let i = 0; i < 8; i++) {
      const x = rand() * 2000,
        y = rand() * 300 + 346,
        glow = c.createRadialGradient(x, y, 4, x, y, 159);
      glow.addColorStop(0, '#ffc5823b');
      glow.addColorStop(1, '#ffb78900');
      c.fillStyle = glow;
      c.fillRect(x - 160, y - 160, 320, 320);
    }
    const tmp = document.createElement('canvas');
    tmp.width = 2000;
    tmp.height = 840;
    tmp.getContext('2d')!.drawImage(c.canvas, 0, 0);
    c.filter = 'blur(6px)';
    c.drawImage(tmp, 0, 0);
    c.filter = 'none';
    c.fillStyle = '#6f91be25';
    c.fillRect(0, 0, 2000, 840);
  });
}

function wetWood() {
  return surface(1024, 192, (c) => {
    const rand = randomSeries(395);
    c.fillStyle = '#a3664f';
    c.fillRect(0, 0, 1024, 192);
    for (let i = 0; i < 530; i++) {
      const x = rand() * 1024,
        y = rand() * 192;
      c.fillStyle = i % 2 ? '#3f212139' : '#f5c3a935';
      c.fillRect(x, y, rand() * 190, rand() * 2);
    }
    c.fillStyle = '#442938';
    c.fillRect(0, 0, 1024, 5);
    c.fillStyle = '#ffc99b99';
    c.fillRect(0, 5, 1024, 3);
  });
}
export function veranda(scene: T.Object3D, spot: T.Texture) {
  const rand = randomSeries(65);
  const timber = paint('#5d3740'),
    wood = paint('#9c5a3a'),
    gold = paint('#ce8948');
  const box = (
    p: T.Object3D,
    m: T.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) => mesh(p, new T.BoxGeometry(w, h, d), m, x, y, z);
  const sky = mesh(
    scene,
    new T.PlaneGeometry(21, 8.82),
    new T.MeshBasicMaterial({ map: distantTown() }),
    0,
    1.72,
    -6.6,
  );
  sky.renderOrder = -1;
  const ground = new T.MeshStandardMaterial({
    map: wetWood(),
    color: '#c79f92',
    roughness: 0.945,
    metalness: 0.04,
  });
  const deck = group(scene);
  box(deck, timber, 0, -0.098, 3, 16, 0.15, 12);
  // Use a separate flat top so the wood grain follows the planks.
  for (let i = 0; i < 23; i++) {
    const plank = mesh(
      deck,
      new T.PlaneGeometry(16, 0.502),
      ground,
      (rand() - 0.5) * 1.2,
      0.001,
      i * 0.508 - 2.429,
    );
    plank.rotation.x = -Math.PI / 2;
    plank.receiveShadow = true;
  }
  const rail = group(scene),
    roof = group(scene);
  box(rail, timber, 0, 0.385, -2.44, 16, 0.124, 0.144);
  box(rail, wood, 0, 0.448, -2.44, 16, 0.029, 0.176);
  for (let x = -7; x <= 7; x += 0.78) box(rail, timber, x, 0.17, -2.44, 0.076, 0.35, 0.07);
  box(roof, timber, 0, 4.7, -0.71, 18, 3, 1.4);
  box(roof, wood, 0, 3.208, -0.03, 18, 0.102, 0.19);
  for (let i = -11; i <= 11; i++) {
    box(roof, timber, 0.623 * i, 3.124, -0.695, 0.147, 0.155, 1.55);
    box(roof, gold, 0.623 * i, 3.124, 0.085, 0.112, 0.123, 0.019);
  }
  const amber = new T.MeshBasicMaterial({ color: 0xffda84 });
  const wire = paint('#462732'),
    leaves = [paint('#376c63'), paint('#5e9768'), paint('#9cad72')];
  const glowMat = new T.MeshBasicMaterial({
    map: spot,
    transparent: true,
    color: 0xff8e37,
    opacity: 0.52,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });
  const wash = glowMat.clone();
  wash.opacity = 0.38;
  const lanterns: T.Group[] = [],
    wings: T.Group[] = [];
  for (const s of [-1, 1]) {
    const wing = group(scene, s * 2.83);
    wings.push(wing);
    box(wing, timber, 0, 1.6, -0.75, 0.31, 3.26, 0.35);
    box(wing, wood, -s * 0.118, 1.6, -0.558, 0.039, 3.26, 0.04);
    for (const y of [0.24, 0.31, 2.89]) box(wing, gold, 0, y, -0.75, 0.342, 0.041, 0.392);
    const lamp = group(wing, -s * 0.47, 3.24, -0.65);
    lanterns.push(lamp);
    box(lamp, wire, 0, -0.215, 0, 0.018, 0.43, 0.018);
    oval(lamp, amber, 0, -0.736, 0, 0.222, 0.364, 0.222);
    for (let j = -4; j <= 4; j++) {
      const r = 0.223 * Math.sqrt(1 - ((j * 0.073) / 0.364) ** 2);
      mesh(lamp, new T.TorusGeometry(r, 0.006, 6, 28), gold, 0, -0.736 + j * 0.073).rotation.x =
        Math.PI / 2;
    }
    for (const y of [-0.398, -1.067])
      mesh(lamp, new T.CylinderGeometry(0.12, 0.12, 0.068, 20), wire, 0, y);
    box(lamp, gold, 0, -1.185, 0, 0.023, 0.27, 0.021);
    oval(lamp, paint('#c34131'), 0, -1.243, 0, 0.046, 0.128, 0.046);
    mesh(lamp, new T.PlaneGeometry(1.87, 1.87), glowMat, 0, -0.716, 0.245);
    const light = new T.PointLight('#ffb160', 5, 4.9, 1.6);
    light.position.set(0, -0.852, 0.57);
    lamp.add(light);
    mesh(wing, new T.PlaneGeometry(1.74, 5.1), wash, -s * 0.47, 0.006, 0.27).rotation.x =
      -Math.PI / 2;
    for (let j = 0; j < 16; j++) {
      const reflection = mesh(
        wing,
        new T.PlaneGeometry(rand() * 0.58 + 0.2, 0.074),
        wash,
        -s * 0.5 + rand() * 0.26,
        0.009,
        rand() * 4 - 1.14,
      );
      reflection.rotation.x = -Math.PI / 2;
    }
    for (let j = 0; j < 2; j++) {
      const planter = group(wing, s * (0.39 + j * 0.51), 0, -0.45 + j * 0.68);
      mesh(planter, new T.CylinderGeometry(0.38, 0.245, 0.515, 20), wood, 0, 0.261);
      mesh(planter, new T.CylinderGeometry(0.408, 0.409, 0.094, 20), timber, 0, 0.496);
      for (let n = 0; n < 14; n++) {
        const stem = group(planter, 0, 0.5, 0);
        stem.rotation.y = n * 2.4;
        const leaf = oval(
          stem,
          leaves[n % 3],
          0,
          0.132 + rand() * 0.38,
          0.18,
          0.121,
          0.23 + rand() * 0.38,
          0.054,
        );
        leaf.rotation.x = rand() * 1.12 + 0.21;
      }
    }
  }
  // A small glass bell and the paper strip both respond to gusts.
  const bell = group(roof, -1.51, 3.12, -1.94);
  box(bell, wire, 0, -0.178, 0, 0.012, 0.356, 0.012);
  const glass = new T.MeshPhongMaterial({
    color: 0xb5edfa,
    transparent: true,
    opacity: 0.56,
    shininess: 80,
  });
  oval(bell, glass, 0, -0.398, 0, 0.123, 0.123, 0.123);
  mesh(bell, new T.TorusGeometry(0.109, 0.011, 8, 24), gold, 0, -0.457).rotation.x = Math.PI / 2;
  box(bell, wire, 0, -0.546, 0, 0.01, 0.139, 0.01);
  box(bell, paint('#88cac0'), 0, -0.73, 0, 0.097, 0.272, 0.011);
  oval(bell, amber, 0, -0.703, 0.012, 0.028, 0.031, 0.006);
  const umbrella = group(scene, 0, 3, -0.22);
  const canopy = new T.Group();
  umbrella.add(canopy);
  const reds = [paint('#d95145'), paint('#ff8d67')];
  for (let i = 0; i < 12; i++) {
    const section = new T.SphereGeometry(
      1,
      8,
      12,
      (i * Math.PI) / 6,
      Math.PI / 6,
      0,
      Math.PI / 2.67,
    );
    const segment = mesh(canopy, section, reds[i % 2]);
    segment.scale.set(1.785, 0.65, 1.55);
    segment.material.side = T.DoubleSide;
  }
  oval(canopy, gold, 0, 0.668, 0, 0.056, 0.081, 0.056);
  line(
    umbrella,
    [
      [0, 0.65, 0],
      [0, -1.78, 0],
      [0.034, -2.01, 0],
      [0.135, -2.013, 0],
      [0.165, -1.923, 0],
    ],
    0.022,
    timber,
  );
  return { wings, roof, rail, umbrella, canopy, bell, lanterns, lightWash: wash };
}

export function shower(scene: T.Object3D) {
  const count = 930,
    rand = randomSeries(11);
  const drops = Array.from({ length: count }, () => ({
    x: rand() * 15 - 7.5,
    y: rand() * 6,
    z: -2.92 - rand() * 3,
    v: rand() * 3 + 4,
    h: 0.06 + rand() * 0.19,
  }));
  const positions = new T.BufferAttribute(new Float32Array(count * 6), 3);
  const geo = new T.BufferGeometry().setAttribute('position', positions);
  const lines = new T.LineSegments(
    geo,
    new T.LineBasicMaterial({
      color: 0xbbe6ff,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    }),
  );
  lines.frustumCulled = false;
  scene.add(lines);
  const mist = new T.MeshBasicMaterial({
    color: 0xd0f2ff,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
  });
  const rings = new T.InstancedMesh(new T.RingGeometry(0.84, 1, 16), mist, 42);
  scene.add(rings);
  const ripple = Array.from({ length: 42 }, () => ({
    x: rand() * 12 - 6,
    z: -2.237 + rand() * 0.65,
    speed: 0.79 + rand() * 1.35,
  }));
  const front = new T.LineSegments(
    geo,
    new T.LineBasicMaterial({ color: 0xdbf1ff, transparent: true, opacity: 0, depthWrite: false }),
  );
  front.frustumCulled = false;
  front.position.set(0.123, 0.45, 7.41);
  scene.add(front);
  const temp = new T.Object3D();
  temp.rotation.x = -Math.PI / 2;
  return (time: number, outside: number) => {
    front.material.opacity = 0.15 * outside;
    front.visible = outside > 0.05;
    drops.forEach((d, i) => {
      const y = 4.8 - ((d.y + d.v * time) % 6),
        x = d.x + y * 0.104;
      positions.setXYZ(2 * i, x, y, d.z);
      positions.setXYZ(2 * i + 1, x + d.h * 0.104, y + d.h, d.z);
    });
    positions.needsUpdate = true;
    ripple.forEach((d, i) => {
      const size = (time * d.speed + i * 0.615) % 1;
      temp.position.set(d.x, 0.014, d.z);
      temp.scale.setScalar(size < 0.8 ? 0.144 * size : 0);
      temp.updateMatrix();
      rings.setMatrixAt(i, temp.matrix);
    });
    rings.instanceMatrix.needsUpdate = true;
  };
}
