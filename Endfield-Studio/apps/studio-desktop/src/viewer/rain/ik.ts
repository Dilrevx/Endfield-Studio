import { MathUtils, Object3D, Quaternion, Vector3 } from 'three';

// Project a pole onto the plane perpendicular to the reach. Clamp the target
// to the arm/leg's annulus before solving the triangle, including at zero reach.
export function solveBend(
  offset: Vector3, pole: Vector3, upper: number, lower: number,
  bend: Vector3, reach: Vector3,
) {
  const length = offset.length();
  const d = MathUtils.clamp(length, Math.abs(upper - lower) + 1e-5, upper + lower - 1e-5);
  if (length > 1e-7) reach.copy(offset).divideScalar(length);
  else reach.set(0, -1, 0);
  bend.copy(pole).addScaledVector(reach, -pole.dot(reach));
  if (bend.lengthSq() < 1e-9) {
    if (Math.abs(reach.z) < 0.8) bend.set(0, 0, 1);
    else bend.set(1, 0, 0);
    bend.addScaledVector(reach, -bend.dot(reach));
  }
  const along = (upper * upper - lower * lower + d * d) / (2 * d);
  bend.setLength(Math.sqrt(Math.max(0, upper * upper - along * along))).addScaledVector(reach, along);
  reach.multiplyScalar(d);
}

// Work in model space, before the two stage transforms. Cache the rest axes
// separately for each character so a moving parent never accumulates a delta.
export function limb(root: Object3D, a: Object3D, b: Object3D, end: Object3D) {
  const world = (node: Object3D) => node.getWorldQuaternion(new Quaternion());
  const base = world(root).invert();
  const first = base.clone().multiply(world(a));
  const second = base.clone().multiply(world(b));
  const tip = base.clone().multiply(world(end));
  const arm = b.position.clone().normalize().applyQuaternion(first);
  const fore = end.position.clone().normalize().applyQuaternion(second);
  const hi = b.position.length(), lo = end.position.length();
  const from = new Vector3(), bend = new Vector3(), reach = new Vector3();
  const upper = new Quaternion(), lower = new Quaternion(), parent = new Quaternion();
  return (target: Vector3, pole: Vector3, keepLevel = false) => {
    root.worldToLocal(a.getWorldPosition(from));
    solveBend(from.subVectors(target, from), pole, hi, lo, bend, reach);
    reach.sub(bend).normalize();
    upper.setFromUnitVectors(arm, bend.normalize()).multiply(first);
    lower.setFromUnitVectors(fore, reach).multiply(second);
    a.parent!.getWorldQuaternion(parent).invert().multiply(root.getWorldQuaternion(base));
    a.quaternion.copy(parent).multiply(upper);
    b.quaternion.copy(upper).invert().multiply(lower);
    if (keepLevel) end.quaternion.copy(lower).invert().multiply(tip);
    else end.quaternion.copy(second).invert().multiply(tip);
  };
}
