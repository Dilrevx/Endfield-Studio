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
  unityColorChannelToLinear,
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
      return material.userData.floats?.Qamu !== 0 && textures?.Qmtx != null ? 'face' : 'skin';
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
      // The glTF fallback can be OPAQUE even for a One / OneMinusSrcAlpha
      // overlay. Its base layer is premultiplied before additive highlights.
      const premultiplied = floats.Qfu4 === 1 && floats.Qaok === 1 && floats.Q5q2 === 10;
      const transparent = premultiplied || material.transparent;
      const eye = role === 'eye';
      const eyeLayer = eye || role === 'brow';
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
        parallaxMap,
      ] = await Promise.all([
        slot('Qlc8', 'Q40d'),
        slot('Qy3l', 'Qqvq'),
        slot('Qzd7'),
        role === 'cloth' && floats.Q5di === 1 && !floats.Qqly ? null : slot('Qwcx', 'Q8vz'),
        role === 'cloth' ? slot('Q58x', 'Qhyr') : null,
        eye && floats.Qyaa !== 0 && floats.Qmnj !== 0 ? slot('Qaai') : null,
        slot('Qtvf', 'Qmg6'),
        face ? slot('Qmtx') : null,
        face ? slot('Q3kk') : null,
        face ? slot('Q0g0') : null,
        hair ? slot('Qkij') : null,
        hair ? slot('Q4nk') : null,
        !eye && floats.Qfcj !== 0 && floats.Qiqc !== 0 ? slot('Q4v8') : null,
        role === 'cloth' ? slot('Q588', 'Qiex') : null,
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
        shadowBrightness: floats.Queh ?? 0.5,
        shadowSaturation: floats.Q7u8,
        specRampIridescence: floats.Ql17,
        specBumpScale: floats.Q0cm,
        sdfRimColor: colors.Qdng ?? [1, 1, 1, 1],
        anisotropyValue: floats.Q6zv,
        anisotropyValue2: floats.Qp1t,
        anisotropyIntensity: floats.Quo5,
        anisotropyEdgeFade: floats.Qp5x,
        anisotropyDirectionX: floats.Qjyo,
        anisotropyRange2: floats.Qwtn,
        anisotropyColor2: colors.Qnsb,
        useLineTexture: floats.Qy3e !== 0,
        lineAmount: floats.Qt59,
        lineValue: floats.Qoi8,
        lineIntensity: floats.Qv90,
        lineRange: floats.Q1hg,
        lineSaturation: floats.Qck6,
        silkStockings: role === 'cloth' && floats.Q6lo === 1,
        stockingDryColor: colors.Q1l9,
        stockingColor: colors.Qpya,
        stockingMin: floats.Qxl9,
        stockingMax: floats.Q26k,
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
        transparent,
        depthWrite: transparent && floats.Qero != null ? floats.Qero !== 0 : material.depthWrite,
      });
      if (premultiplied) {
        toon.premultipliedAlpha = true;
        if (floats.Qena === 1) toon.defines.CATALOG_PREMULTIPLY = 1;
      }
      toon.userData.catalogOutline = {
        enabled: floats.Qfcj !== 0,
        width: floats.Qs6f,
        brightness: floats.Q2m7,
        saturation: floats.Qtl8,
        depth: floats.Q83f,
      };
      toon.defines.CATALOG_MATERIAL = 1;
      // Some textiles use a thresholded highlight instead of GGX. They
      // still read the specular ramp when the plain GGX variant skips it.
      if (role === 'cloth' && floats.Qqly === 1 && light) toon.defines.CATALOG_BAND_SPECULAR = 1;
      toon.uniforms.surfaceParams = {
        value: new T.Vector4(
          unityColorChannelToLinear(floats.Qcrw ?? 0),
          floats.Qj88 ?? 1,
          1,
          floats.Qove ?? 0.5,
        ),
      };
      toon.uniforms.skinResponse = {
        value: new T.Vector3(floats.Qhiy ?? 1, floats.Qw8e ?? 1, colors.Qoc9?.[0] ?? 0),
      };
      if (eyeLayer) {
        toon.defines.CATALOG_EYE = 1;
        toon.uniforms.headUp = { value: new T.Vector3(0, 1, 0) };
      }
      if (eye && matcap) {
        toon.defines.CATALOG_IRIS = 1;
        toon.uniforms.irisDepth = { value: floats.Qffu ?? 0 };
      }
      // The cloth glow uses a separate height field. Its transform can
      // intentionally be all zeroes, leaving just the view-dependent offset.
      if (parallaxMap) {
        toon.defines.CATALOG_PARALLAX = 1;
        if (floats.Qy70 === 1) toon.defines.HEIGHT_MAPPED_NORMAL = 1;
        if (extra.srgb?.includes('Q588')) toon.defines.HEIGHT_SRGB = 1;
        toon.uniforms.heightMap = { value: parallaxMap };
        toon.uniforms.heightST = {
          value: new T.Vector4().fromArray(extra.st?.Q588 ?? [1, 1, 0, 0]),
        };
        toon.uniforms.heightTint = {
          value: new T.Vector3().fromArray(
            (colors.Qcjt ?? [0, 0, 0]).map(unityColorChannelToLinear),
          ),
        };
        toon.uniforms.heightParams = {
          value: new T.Vector3(
            floats.Qffu ?? 0.5,
            T.MathUtils.clamp(Math.round(floats.Qzbe ?? 3), 1, 20),
            floats.Qena ?? 0,
          ),
        };
      }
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
        if (head && (hair || face || eyeLayer)) {
          head.getWorldQuaternion(headRotation).multiply(inverseRestHead);
          const u = toon.uniforms;
          if (eyeLayer) {
            u.headUp.value.set(0, 1, 0).applyQuaternion(headRotation);
          } else if (face) {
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
