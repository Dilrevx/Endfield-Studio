import * as T from 'three';
import type { EffSceneHandle, StageHost } from '../EffScene';
import { disposeTree, group, mesh } from '../stage/objects';
import { current, type Rehearsal } from './script';
import { makePlush, heartShape, type Drag } from './plush';
import type { RainCast } from './cast';
import { makePerformer } from './duet';
import { veranda, softSpot, shower } from './veranda';

/** Only this subtree belongs to the duet. EffScene owns the context, camera and frame loop. */
export function attachRain(host: StageHost, handle: EffSceneHandle, cast?: RainCast) {
  handle.setStageOptions({
    studioLight: false,
    defaultLights: false,
    showFloorRings: false,
    showGroundShadow: false,
    showGrid: false,
  });
  handle.setUseCameraTracks(false);
  handle.setOrthographic(true);
  const controls = host.controls;
  if (!(controls.object instanceof T.OrthographicCamera))
    throw new Error('Missing studio orthographic camera');
  const camera = controls.object;
  const canvas = handle.renderer.domElement;
  const scene = group(host.scene);
  scene.name = 'Rain rehearsal';
  const background = host.scene.background;
  host.scene.background = new T.Color(0x587692);
  // Stay inside the set while orbiting the two actors.
  controls.minAzimuthAngle = -0.28;
  controls.maxAzimuthAngle = 0.28;
  controls.minPolarAngle = 1.26;
  controls.maxPolarAngle = 1.49;
  controls.minZoom = 1;
  controls.maxZoom = 2.65;
  function resetCamera() {
    handle.setCameraFrozen(true);
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
    camera.position.set(0, 3.335, 9);
    controls.target.set(0, 1.396, 0);
    camera.zoom = 1;
    controls.update();
    camera.updateProjectionMatrix();
    handle.setCameraFrozen(false);
  }
  resetCamera();
  const sun = new T.DirectionalLight('#ffdfbc', 2.06);
  sun.position.set(-3, 5.6, 4.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.013;
  sun.shadow.bias = -0.00032;
  Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.1, far: 15 });
  sun.shadow.radius = 3;
  const rim = new T.DirectionalLight('#b5edff', 2.6);
  rim.position.set(0.35, 3, -4.3);
  scene.add(new T.HemisphereLight('#fff2f5', '#e7a697', 1.38), sun, rim);
  const spot = softSpot(),
    shadow = new T.MeshBasicMaterial({
      map: spot,
      transparent: true,
      opacity: 0.74,
      color: '#2e151f',
      depthWrite: false,
    });
  const set = veranda(scene, spot),
    rain = shower(scene);
  const duet = cast?.actors.map((actor,i) => makePerformer(scene,i ? 1 : -1,shadow,actor,camera));
  const pair = duet ?? [makePlush(scene, -1, shadow), makePlush(scene, 1, shadow)];
  if (!duet) for (const p of pair)
    p.root.traverse((o) => {
      if (o instanceof T.Mesh) o.castShadow = true;
    });
  const heart = mesh(
    scene,
    heartShape(),
    new T.MeshBasicMaterial({ color: 0xff6878 }),
    0,
    2.38,
    0.5,
  );
  const halo = mesh(
    heart,
    new T.PlaneGeometry(5.7, 5.7),
    new T.MeshBasicMaterial({
      map: spot,
      color: 0xff9d77,
      blending: T.AdditiveBlending,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
    0,
    0,
    -0.038,
  );
  halo.renderOrder = 4;
  let clock = 0,
    zoom = 0,
    outside = 0,
    pop = 0;
  const objects = pair.map((actor) => actor.root);
  // Test small volumes on the animated body. Raycasting the skinned meshes
  // would skin hundreds of thousands of vertices on every pointer move and
  // let invisible parts of the wing effects grab the mouse.
  const targets = duet?.flatMap(({root}, i) =>
    ['Head','Spine2','Pelvis','L_Thigh','R_Thigh','L_Calf','R_Calf','L_Hand','R_Hand'].map((name,j) => ({
      root, side: i ? 1 : -1, bone: root.getObjectByName('Bip001_'+name)!,
      sphere: new T.Sphere(new T.Vector3(), j < 3 ? .273 : j < 7 ? .186 : .116),
    })));
  const picker = new T.Raycaster();
  const ndc = new T.Vector2();
  const plane = new T.Plane(new T.Vector3(0, 0, 1), 0);
  const point = new T.Vector3();
  function setRay(clientX: number, clientY: number) {
    const bounds = canvas.getBoundingClientRect();
    ndc.set(
      (2 * (clientX - bounds.left)) / bounds.width - 1,
      1 - (2 * (clientY - bounds.top)) / bounds.height,
    );
    picker.setFromCamera(ndc, camera);
  }
  function worldX(clientX: number, clientY: number) {
    setRay(clientX, clientY);
    return picker.ray.intersectPlane(plane, point)!.x;
  }
  function hit(clientX: number, clientY: number) {
    setRay(clientX, clientY);
    if (targets) {
      let best, distance = Infinity;
      for (const { root, side, bone, sphere } of targets) {
        bone.getWorldPosition(sphere.center);
        if (!picker.ray.intersectSphere(sphere, point)) continue;
        const d = point.distanceToSquared(picker.ray.origin);
        if (d < distance) {
          distance = d;
          best = { side, x: root.position.x };
        }
      }
      return best;
    }
    const picked = picker.intersectObjects(objects, true)[0];
    if (!picked) return;
    let actor: T.Object3D = picked.object;
    while (actor.parent && actor.parent !== scene) actor = actor.parent;
    return { side: actor === objects[0] ? -1 : 1, x: actor.position.x };
  }
  function update(take: Rehearsal['live'], dt: number, drag?: Drag) {
    const a = current(take).action,
      hug = a === 'hug' || a === 'warm';
    clock += dt;
    const k = 1 - Math.exp(-dt * 6.2);
    zoom = T.MathUtils.lerp(zoom, hug && !drag ? 1 : 0, 1 - Math.exp(-dt * 2.1));
    outside = T.MathUtils.lerp(outside, Number(a === 'out'), 1 - Math.exp(-dt * 3.15));
    pop = T.MathUtils.lerp(pop, hug && !drag ? 1 : 0, k);
    const aspect = host.camera.aspect;
    const halfH = duet
      ? Math.max(1.625 - .835*zoom + .346*outside, (1.48 - .42*zoom + .58*outside) / aspect)
      : Math.max(1.96 - 0.197 * zoom + 0.302 * outside, 2.24 / aspect);
    camera.top = halfH;
    camera.bottom = -halfH;
    camera.right = halfH * aspect;
    camera.left = -camera.right;
    // Preserve manual orbit and wheel zoom while the story reframes the pair.
    controls.target.y = duet ? 1.39 + .579*zoom + .181*outside : 1.396 - 0.053 * zoom;
    if (duet) controls.target.x = T.MathUtils.lerp(controls.target.x, take.offset, k);
    camera.lookAt(controls.target);
    camera.zoom = T.MathUtils.clamp(camera.zoom, controls.minZoom, controls.maxZoom);
    camera.updateProjectionMatrix();
    pair.forEach((p) => p.update(take, k, drag, dt));
    const center = (pair[0].root.position.x + pair[1].root.position.x) / 2;
    const beat = take.elapsed;
    const size = pop * (duet ? .059 : .129) * (1 + 0.105 * Math.sin(beat * 4.2));
    heart.visible = pop > 0.08;
    heart.scale.setScalar(size);
    heart.position.set(center + 0.033, (duet ? 2.647 : 2.61) + 0.032 * Math.sin(beat * 3), 0.29);
    set.umbrella.visible = outside > 0.025;
    set.umbrella.scale.setScalar(outside);
    set.umbrella.position.set(center, 2.73 + 0.04 * Math.sin(beat * 4), -0.074);
    set.canopy.rotation.x = -0.015;
    set.roof.position.y = outside * 2;
    set.rail.position.y = -outside;
    set.umbrella.rotation.z = 0.022 * Math.cos(beat * 0.74);
    if (duet && cast) {
      set.umbrella.position.z = .05;
      duet.forEach((p, i) => p.reach(duet[1-i].chest, take, set.umbrella));
      cast.light.update(camera, sun, controls.target);
    }
    set.bell.rotation.z = 0.08 + 0.15 * Math.sin(clock * 2.49) + 0.082 * Math.sin(clock * 5);
    set.wings.forEach((wing, i) => {
      wing.position.x = (i ? 1 : -1) * (Math.min(2.99, camera.right * 0.9) + outside * 4);
      set.lanterns[i].rotation.z = 0.031 * Math.sin(clock * 1.8 + i * 0.62);
    });
    set.lightWash.opacity = 0.4 + 0.051 * Math.sin(4 * clock) + 0.028 * Math.sin(13 * clock);
    rain(clock, outside);
  }
  return {
    update,
    resetCamera,
    hit,
    worldX,
    dispose() {
      host.scene.background = background;
      cast?.dispose();
      disposeTree(scene);
      sun.shadow.dispose();
    },
  };
}
