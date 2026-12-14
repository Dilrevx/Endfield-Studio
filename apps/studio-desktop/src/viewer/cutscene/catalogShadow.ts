import * as T from 'three';

// Snapshot only the rest-pose padding. During playback the work scales with the
// number of distinct joints rather than the number of skinned vertices.
type Subject = {
  root: T.Object3D;
  joints: Set<T.Bone>;
  rigid: T.Mesh[];
  padding: number;
};
const resolution = 1024;

export class CatalogShadow {
  private subjects = new Set<Subject>();
  private box = new T.Box3();
  private scratch = new T.Box3();
  private point = new T.Vector3();
  private center = new T.Vector3();
  private size = new T.Vector3();
  private right = new T.Vector3();
  private up = new T.Vector3();
  private forward = new T.Vector3();
  private active = new Set<Subject>();
  private reset = true;
  texel = 0;

  private jointsBox(subject: Subject) {
    this.scratch.makeEmpty();
    for (const joint of subject.joints) {
      this.scratch.expandByPoint(this.point.setFromMatrixPosition(joint.matrixWorld));
    }
    return this.scratch;
  }

  track(root: T.Object3D) {
    root.updateWorldMatrix(true, true);
    const subject: Subject = { root, joints: new Set(), rigid: [], padding: 0 };
    const rest = new T.Box3();
    root.traverse((mesh) => {
      if (!(mesh instanceof T.Mesh) || !mesh.castShadow) return;
      if (mesh instanceof T.SkinnedMesh && mesh.skeleton) {
        for (const joint of mesh.skeleton.bones) subject.joints.add(joint);
        if (!mesh.boundingBox) mesh.computeBoundingBox();
        if (mesh.boundingBox)
          rest.union(this.scratch.copy(mesh.boundingBox).applyMatrix4(mesh.matrixWorld));
      } else {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        subject.rigid.push(mesh);
      }
    });
    const bones = this.jointsBox(subject);
    if (!bones.isEmpty() && !rest.isEmpty()) {
      const below = bones.min.clone().sub(rest.min);
      const above = rest.max.clone().sub(bones.max);
      subject.padding = T.MathUtils.clamp(Math.max(...below.max(above).toArray()), 0.1, 0.6);
    }
    this.subjects.add(subject);
    this.reset = true;
    return () => {
      this.subjects.delete(subject);
      this.active.delete(subject);
      this.reset = true;
    };
  }

  private bounds() {
    this.box.makeEmpty();
    for (const subject of this.subjects) {
      let visible = !!subject.root.parent;
      for (let obj: T.Object3D | null = subject.root; obj; obj = obj.parent)
        visible &&= obj.visible;
      if (visible !== this.active.has(subject)) {
        this.reset = true;
        if (visible) this.active.add(subject);
        else this.active.delete(subject);
      }
      if (!visible) continue;
      subject.root.updateWorldMatrix(true, true);
      if (subject.joints.size)
        this.box.union(this.jointsBox(subject).expandByScalar(subject.padding));
      for (const mesh of subject.rigid) {
        const bounds = mesh.geometry.boundingBox;
        if (mesh.visible && bounds)
          this.box.union(this.scratch.copy(bounds).applyMatrix4(mesh.matrixWorld));
      }
    }
    return !this.box.isEmpty();
  }

  fit(sun: T.DirectionalLight, direction: T.Vector3) {
    if (!this.bounds()) return false;
    // Hold the extents across small pose changes to keep the projected grid stable.
    const center = this.box.getCenter(this.point);
    if (this.reset || center.distanceToSquared(this.center) > 0.02 ** 2) this.center.copy(center);
    const extent = this.box.getSize(this.point);
    if (this.reset) this.size.copy(extent);
    else if (
      extent.x > this.size.x + 0.02 ||
      extent.y > this.size.y + 0.02 ||
      extent.z > this.size.z + 0.02
    )
      this.size.max(extent);
    this.reset = false;

    const shadow = sun.shadow;
    const camera = shadow.camera;
    camera.up.set(0, 1, 0);
    if (Math.abs(direction.y) > 0.99) camera.up.set(0, 0, 1);
    this.forward.copy(direction).normalize();
    this.right.crossVectors(camera.up, this.forward).normalize();
    this.up.crossVectors(this.forward, this.right);
    // Project the half-extents analytically, with ten centimeters of guard band.
    const half = (axis: T.Vector3) =>
      0.1 +
      0.5 *
        (Math.abs(axis.x) * this.size.x +
          Math.abs(axis.y) * this.size.y +
          Math.abs(axis.z) * this.size.z);
    const x = half(this.right),
      y = half(this.up);
    const diameter = this.size.length();
    this.texel = (2 * x) / resolution;
    const target = sun.target.position.copy(this.center);
    const snap = (axis: T.Vector3, step: number) => {
      const at = this.center.dot(axis);
      target.addScaledVector(axis, Math.round(at / step) * step - at);
    };
    snap(this.right, this.texel);
    snap(this.up, (2 * y) / resolution);
    sun.position.copy(target).addScaledVector(this.forward, diameter / 2 + 0.1);
    sun.target.updateMatrixWorld();
    shadow.mapSize.set(resolution, resolution);
    shadow.bias = shadow.normalBias = 0;
    Object.assign(camera, {
      left: -x,
      right: x,
      top: y,
      bottom: -y,
      near: 0,
      far: diameter + 4.1,
      zoom: 1,
    });
    camera.updateProjectionMatrix();
    return true;
  }
}
