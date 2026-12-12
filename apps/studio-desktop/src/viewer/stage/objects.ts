import * as T from 'three';

export function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
  const pivot = new T.Group();
  pivot.position.set(x, y, z);
  parent.add(pivot);
  return pivot;
}

export function mesh<G extends T.BufferGeometry, M extends T.Material>(
  parent: T.Object3D,
  geometry: G,
  material: M,
  x = 0,
  y = 0,
  z = 0,
) {
  const node = new T.Mesh(geometry, material);
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

export function line(parent: T.Object3D, points: number[][], thickness: number, mat: T.Material) {
  const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
  return mesh(parent, new T.TubeGeometry(path, 20, thickness, 8), mat);
}

export function disposeTree(root: T.Object3D) {
  root.removeFromParent();
  const resources = new Set<{ dispose: () => void }>();
  root.traverse((obj) => {
    if (obj instanceof T.InstancedMesh) resources.add(obj);
    if (obj instanceof T.SkinnedMesh) resources.add(obj.skeleton);
    if (
      obj instanceof T.Mesh ||
      obj instanceof T.Points ||
      obj instanceof T.Line ||
      obj instanceof T.Sprite
    ) {
      if (!(obj instanceof T.Sprite)) resources.add(obj.geometry);
      for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        resources.add(mat);
        for (const value of Object.values(mat)) {
          if (value instanceof T.Texture) resources.add(value);
        }
      }
    }
  });
  resources.forEach((r) => r.dispose());
}

export function randomSeries(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
