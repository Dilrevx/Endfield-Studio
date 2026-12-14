import * as T from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { type CatalogLighting, configureCatalogMesh } from './catalogLighting';
import { catalogEffectProperties } from '../catalogEffect';
import { resolveCharacterLighting } from '../data/efmiLighting';
import {
  configureCharacterStencil,
  DEFAULT_SHADING_CONFIG,
  STENCIL_EYE,
  createEffShadowOverlayMaterial,
  createEffToonMaterial,
  updateEffToonFrame,
  type ToonRole,
} from '../effToonMaterial';
import { createMeshEffectMaterial } from '../meshEffectMaterial';

function catalogRole(material: T.MeshStandardMaterial): ToonRole | null {
  const { shader, textures } = material.userData;
  switch (shader) {
    case 'Qxkp':
      return /iris/i.test(material.name) || textures?.Qaai != null ? 'eye' : 'brow';
    case 'Qktu':
      return material.transparent ? 'hairt' : 'hair';
    case 'Qebg':
      return textures?.Qmtx != null ? 'face' : 'skin';
    case 'Qpgh':
      return 'cloth';
    default:
      return null;
  }
}

/** Catalog GLBs carry the character shader's other maps and switches in extras.
 * Only the fallback base color is bound by GLTFLoader. */
export async function prepareCatalogMaterials(gltf: GLTF, character = '', rig?: CatalogLighting) {
  const lighting = resolveCharacterLighting(character.replace(/^chr_\d+_/, ''));
  const viewport = new T.Vector2();
  const head = gltf.scene.getObjectByName('Bip001_Head');
  const inverseRestHead = new T.Quaternion();
  const basis = new T.Matrix4();
  const headRotation = new T.Quaternion();
  const hairPasses = new Set<T.Texture>();
  gltf.scene.traverse((node) => {
    if (!(node instanceof T.Mesh)) return;
    for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
      if (mat.userData.shader === 'Qktu' && mat.transparent && mat.map) hairPasses.add(mat.map);
    }
  });
  if (head) head.getWorldQuaternion(inverseRestHead).invert();
  const resources = new Set<T.Texture>();
  const raw = new Map<T.Texture, T.Texture>();
  const loaded = new Map<number, Promise<T.Texture | null>>();
  const prepared = new Map<T.Material, Promise<T.Material>>();

  // The toon/effect shaders decode RGB explicitly. Never change color space on
  // the loader's shared texture, which a regular glTF material may still use.
  function rawTexture(texture: T.Texture) {
    const existing = raw.get(texture);
    if (existing) return existing;
    resources.add(texture);
    const copy = texture.colorSpace === T.NoColorSpace ? texture : texture.clone();
    if (copy !== texture) {
      copy.colorSpace = T.NoColorSpace;
      copy.needsUpdate = true;
      resources.add(copy);
    }
    raw.set(texture, copy);
    return copy;
  }

  function texture(index: number | undefined) {
    if (index == null || !Number.isInteger(index) || index < 0) return null;
    if (!loaded.has(index)) {
      loaded.set(
        index,
        gltf.parser
          .getDependency('texture', index)
          .then((tex: T.Texture | null) => tex && rawTexture(tex))
          .catch(() => null),
      );
    }
    return loaded.get(index)!;
  }

  async function convert(material: T.Material): Promise<T.Material> {
    if (!(material instanceof T.MeshStandardMaterial)) return material;
    const extra = material.userData;
    const { shader, textures = {}, floats = {}, colors = {} } = extra;
    if (shader === 'Q8fb' && material.map) {
      const overlay = createEffShadowOverlayMaterial({
        mask: rawTexture(material.map),
        shadowOverIris: floats.Q1qk,
        disableDrawUnderHair: Boolean(floats.Qk37),
        baseColor: colors.Qq2o,
      });
      overlay.userData.renderQueue = 2980;
      return overlay;
    }
    if (shader === 'Qtqg' && extra.Qq9m) {
      const source = extra.Qq9m;
      const props = catalogEffectProperties(source, floats, colors);
      // RGB-only trail masks encode coverage in R. Do not use the implicit
      // 1.0 alpha or clip the gain until the secondary mask has been applied.
      const depth = /depthonly/i.test(material.name);
      const slots = ['Qxgo', 'Qwge', 'Qi98', 'Qqh5'];
      const enabled = [1, props.floats._UseMask, props.floats._UseBlend, props.floats._UseDisturb];
      const layers = await Promise.all(
        slots.map(async (key, i) => {
          const entry = source.textures?.[key];
          const tex = enabled[i] && entry ? await texture(entry.index) : null;
          return tex ? { texture: tex, srgb: Boolean(entry.srgb) } : null;
        }),
      );
      // A missing coverage map must not turn a whole effect quad opaque.
      if (!layers[0] || (enabled[1] && !layers[1])) {
        material.visible = false;
        return material;
      }
      if (depth) {
        props.floats._ColorMask = 0;
        props.floats._ZWrite = 1;
        props.floats._ZWriteWithAlphaTest = 1;
        props.floats._ZWriteAlphaThreshold = floats.Qmbc ?? 0.5;
      }
      const effect = createMeshEffectMaterial(props, layers, true);
      effect.onBeforeRender = () => {
        effect.uniforms.clock.value = gltf.scene.userData.effectTime ?? 0;
      };
      effect.userData.renderQueue = (extra.Q91f ?? 3000) - Number(depth);
      return effect;
    }
    const role = catalogRole(material);
    if (material.map && role && extra.textures) {
      const eye = role === 'eye';
      const face = role === 'face';
      const hair = role === 'hair' || role === 'hairt';
      const slot = (key: string, flag?: string) =>
        !flag || floats[flag] === 1 ? texture(textures[key]) : null;
      const [
        ramp,
        light,
        normal,
        specRamp,
        emissionMap,
        matcap,
        lut,
        sdf,
        materialMap,
        highlightMap,
        splitNormal,
        lineMap,
        outlineMask,
      ] = await Promise.all([
        slot('Qlc8', 'Q40d'),
        slot('Qy3l', 'Qqvq'),
        slot('Qzd7'),
        slot('Qwcx', 'Q8vz'),
        slot('Q58x', 'Qhyr'),
        eye ? slot('Qaai') : null,
        slot('Qtvf', 'Qmg6'),
        face ? slot('Qmtx') : null,
        face ? slot('Q3kk') : null,
        face ? slot('Q0g0') : null,
        hair ? slot('Qkij') : null,
        hair ? slot('Q4nk') : null,
        slot('Q4v8'),
      ]);
      const size = lut?.image as { width: number; height: number } | undefined;
      const toon = createEffToonMaterial({
        role,
        lighting,
        diffuse: rawTexture(material.map),
        diffuseSrgb: true,
        ramp,
        light,
        normal,
        specRamp,
        emissionMap,
        matcap,
        sdf,
        materialMap,
        highlightMap,
        splitNormal,
        lineMap,
        outlineMask,
        lineMapScale: extra.st?.Q4nk?.slice(0, 2),
        lineMapOffset: extra.st?.Q4nk?.slice(2, 4),
        zTest: floats.Qakv,
        renderQueue: extra.Q91f,
        preZStencilRef: floats.Qkif,
        shadowLut: size && size.height > 0 && size.width === size.height ** 2 ? lut : null,
        shadowLutInvertV: true,
        baseColor: colors.Qq2o,
        bumpScale: floats.Q8oz,
        emissionColor: colors.Qea8,
        emissionBrightness: floats.Qz4u,
        eyeMatcapColor: colors.Qt8d,
        eyeMatcapScale: floats.Q7b1,
        eyeHighlightColor: colors.Qbro,
        eyeScatteringColor: colors.Q0ds,
        side: material.side,
        alphaCutoff: material.alphaTest,
        transparent: material.transparent,
        depthWrite: material.depthWrite,
      });
      // Preserve HDR tints without clipping the bright iris rim.
      toon.uniforms.exposure.value = eye ? 0.75 : 0.85;
      toon.uniforms.efmiRimStrength.value = DEFAULT_SHADING_CONFIG.rimStrength;
      if (!toon.transparent && configureCharacterStencil(toon, hairPasses.has(material.map))) {
        toon.stencilFunc = T.EqualStencilFunc;
        toon.stencilFuncMask = STENCIL_EYE;
      }
      if (rig) {
        toon.defines.CATALOG_PCF = 1;
        toon.uniforms.catalogWorldTexel = { value: 0 };
      }
      toon.onBeforeRender = (renderer, _scene, camera) => {
        if (head && (hair || face)) {
          head.getWorldQuaternion(headRotation).multiply(inverseRestHead);
          const u = toon.uniforms;
          if (face) {
            u.faceForward.value.set(0, 0, 1).applyQuaternion(headRotation);
            u.faceRight.value.set(1, 0, 0).applyQuaternion(headRotation);
          } else {
            u.hairHeadBasis.value.setFromMatrix4(basis.makeRotationFromQuaternion(headRotation));
          }
        }
        rig?.apply(toon);
        renderer.getDrawingBufferSize(viewport);
        updateEffToonFrame(toon, camera, undefined, viewport.x, viewport.y, rig?.direction);
      };
      return toon;
    }
    if (material.map && shader) {
      const fill = shader === 'Qxkp' ? 0.92 : shader === 'Qebg' ? 0.78 : 0.56;
      material.emissive.copy(material.color).multiplyScalar(fill);
      material.emissiveMap = material.map;
      material.color.multiplyScalar(1 - fill * 0.82);
      material.roughness = Math.max(0.7, material.roughness);
    }
    return material;
  }

  function prepare(material: T.Material) {
    if (!prepared.has(material)) {
      prepared.set(
        material,
        convert(material).then((result) => {
          if (result !== material) {
            result.name = material.name;
            material.dispose();
          }
          return result;
        }),
      );
    }
    return prepared.get(material)!;
  }

  const pending: Promise<void>[] = [];
  gltf.scene.traverse((node) => {
    if (!(node instanceof T.Mesh)) return;
    const original = node.material;
    pending.push(
      (async () => {
        node.material = Array.isArray(original)
          ? await Promise.all(original.map(prepare))
          : await prepare(original);
        if (!Array.isArray(node.material) && node.material.userData.renderQueue != null) {
          node.renderOrder = node.material.userData.renderQueue;
        }
        configureCatalogMesh(node, rig);
      })(),
    );
  });
  await Promise.all(pending);
  const untrack = rig?.shadow.track(gltf.scene);
  return () => {
    untrack?.();
    resources.forEach((tex) => tex.dispose());
    resources.clear();
  };
}
