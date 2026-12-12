import * as T from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createEffShadowOverlayMaterial } from '../effToonMaterial';

/** Catalog GLBs include grayscale shadow masks and effect passes as ordinary opaque
 * fallback materials. Keep those passes separate from the base-color lighting. */
export async function prepareCatalogMaterials(gltf: GLTF) {
  const masks = new Set<T.Texture>();
  const prepared = new Map<T.Material, T.Material>();
  const layers: Promise<void>[] = [];

  function prepare(material: T.Material): T.Material {
    const existing = prepared.get(material);
    if (existing) return existing;
    if (!(material instanceof T.MeshStandardMaterial)) return material;
    const extra = material.userData;
    if (extra.shader === 'Q8fb' && material.map) {
      const mask = material.map;
      masks.add(mask);
      const overlay = createEffShadowOverlayMaterial({
        mask,
        baseColor: extra.colors?.Qq2o,
      });
      // The catalog's PBR base pass has no EFF stencil buffer IDs.
      overlay.stencilWrite = false;
      overlay.name = material.name;
      prepared.set(material, overlay);
      material.dispose();
      return overlay;
    }
    prepared.set(material, material);
    if (extra.shader === 'Qtqg' && !material.map) {
      const layer = extra.Qq9m?.textures?.Qxgo;
      if (/depthonly/i.test(material.name)) {
        material.colorWrite = false;
        material.depthWrite = false;
      } else if (Number.isInteger(layer?.index)) {
        layers.push(
          (async () => {
            const tex: T.Texture = await gltf.parser.getDependency('texture', layer.index);
            tex.colorSpace = layer.srgb ? T.SRGBColorSpace : T.NoColorSpace;
            material.map = tex;
            material.transparent = true;
            material.depthWrite = false;
            material.opacity = T.MathUtils.clamp(extra.floats?.Q3d1 ?? 1, 0, 1);
            material.needsUpdate = true;
          })().catch(() => {
            material.visible = false;
          }),
        );
      }
    } else if (material.map && extra.shader) {
      // Preserve albedo on the shadow side. Eye and skin textures contain baked shading.
      const fill = extra.shader === 'Qxkp' ? 0.92 : extra.shader === 'Qebg' ? 0.78 : 0.56;
      material.emissive.copy(material.color).multiplyScalar(fill);
      material.emissiveMap = material.map;
      material.color.multiplyScalar(1 - fill * 0.82);
      material.roughness = Math.max(0.7, material.roughness);
    }
    return material;
  }

  gltf.scene.traverse((node) => {
    if (!(node instanceof T.Mesh)) return;
    node.material = Array.isArray(node.material)
      ? node.material.map(prepare)
      : prepare(node.material);
  });
  await Promise.all(layers);
  return () => masks.forEach((mask) => mask.dispose());
}
