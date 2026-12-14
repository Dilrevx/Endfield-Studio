import * as T from 'three';
import { CatalogShadow } from './catalogShadow';
import { resolveCharacterLighting } from '../data/efmiLighting';
import {
  computeLightDirection,
  createEffOutlineMaterial,
  DEFAULT_SHADING_CONFIG,
  STENCIL_EYE,
  updateEffToonFrame,
} from '../effToonMaterial';

export const defaultCatalogLight = { shadows: true, ambient: 1, yaw: 0, rim: false };

/** A single light casts the shadow map. All actors sample the same direction,
 * even when a scene combines actors with different portrait lighting presets. */
export class CatalogLighting {
  settings = { ...defaultCatalogLight };
  readonly direction = new T.Vector3(0, 0, 1);
  private readonly profile;
  readonly shadow = new CatalogShadow();
  readonly actors = new Set<T.Object3D>();
  readonly actorBounds = new T.Box3();
  private readonly group = new T.Sphere();

  constructor(character: string) {
    this.profile = resolveCharacterLighting(character.replace(/^chr_\d+_/, ''));
  }

  update(camera: T.Camera, sun: T.DirectionalLight, target: T.Vector3) {
    const { shadows, yaw } = this.settings;
    this.direction.copy(
      computeLightDirection(camera, undefined, this.profile.yaw + yaw, this.profile.pitch),
    );
    sun.castShadow = shadows;
    if (shadows && this.shadow.fit(sun, this.direction)) return this.direction;
    // Dialogue cameras can look far beyond the orbit target. Cover the actors
    // instead of fixing the shadow frustum to a point in front of the lens.
    const center = sun.target.position;
    let radius = 0;
    if (this.actorBounds.isEmpty()) {
      center.copy(target);
    } else {
      this.actorBounds.getBoundingSphere(this.group);
      center.copy(this.group.center);
      center.y += 0.95;
      radius = this.group.radius;
    }
    const shadow = sun.shadow;
    const ortho = shadow.camera;
    const zoom = ortho.right / (ortho.right + radius);
    const far = 12 + radius * 2;
    if (ortho.zoom !== zoom || ortho.far !== far) {
      ortho.zoom = zoom;
      ortho.far = far;
      ortho.updateProjectionMatrix();
      const texel = (ortho.right - ortho.left) / (zoom * shadow.mapSize.x);
      shadow.normalBias = 6 * texel;
      shadow.bias = (-3 * texel) / (far - ortho.near);
    }
    sun.position.copy(center).addScaledVector(this.direction, 4.5 + radius);
    sun.target.updateMatrixWorld();
    return this.direction;
  }

  apply(shader: T.ShaderMaterial) {
    const { ambient, rim } = this.settings;
    const u = shader.uniforms;
    if (u.catalogWorldTexel) u.catalogWorldTexel.value = this.shadow.texel;
    u.environmentStrength.value = ambient;
    u.efmiRimStrength.value = rim ? DEFAULT_SHADING_CONFIG.rimStrength : 0;
  }
}

/** Exclude duplicate depth-only draws, opaque iris masks and translucent FX.
 * A single projected quad here otherwise casts a solid rectangular shadow. */
export function configureCatalogMesh(mesh: T.Mesh, rig?: CatalogLighting) {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const opaque = materials.filter(
    (m: T.Material) => !m.transparent && m.visible && m.colorWrite && m.userData.role,
  );
  mesh.castShadow =
    opaque.length === materials.length &&
    opaque.length > 0 &&
    opaque.every((m: T.Material) => !m.userData.noCast);
  mesh.receiveShadow = opaque.some(
    (m: T.Material) => m.userData.role !== 'eye' && m.userData.role !== 'brow',
  );
  if (mesh.castShadow) for (const material of materials) material.shadowSide = T.DoubleSide;
  const normals = mesh.geometry.getAttribute('_outline_normal');
  if (!mesh.castShadow || !normals || Array.isArray(mesh.material)) return;
  // Reuse the exported smoothed normals and the original, animated skeleton.
  const data = mesh.material.userData;
  const settings = data.catalogOutline;
  if (settings?.enabled === false) return;
  mesh.geometry.setAttribute('aOutlineNormal', normals);
  const outline = createEffOutlineMaterial({
    diffuse: data.diffuse,
    ramp: data.ramp,
    outlineMask: data.outlineMask,
    role: data.role,
    alphaCutoff: data.alphaCutoff,
    lighting: data.lighting,
    width: settings?.width,
    brightness: settings?.brightness,
    saturation: settings?.saturation,
  });
  if (settings && mesh.material instanceof T.ShaderMaterial) {
    outline.defines.CATALOG_OUTLINE = 1;
    outline.uniforms.outlineDepth = { value: 0.1 * (settings.depth ?? 0) };
    outline.uniforms.efmiShadowBrightness.value = mesh.material.uniforms.matShadowBrightness.value;
    outline.uniforms.efmiLightArea.value = mesh.material.uniforms.efmiLightArea.value;
  }
  if (data.role === 'hair' && mesh.material.stencilFunc === T.EqualStencilFunc) {
    outline.depthFunc = T.LessDepth;
    outline.stencilWrite = true;
    outline.stencilWriteMask = 0;
    outline.stencilRef = STENCIL_EYE;
    outline.stencilFuncMask = STENCIL_EYE;
    outline.stencilFunc = T.NotEqualStencilFunc;
  }
  const size = new T.Vector2();
  outline.onBeforeRender = (renderer, _scene, camera) => {
    renderer.getDrawingBufferSize(size);
    updateEffToonFrame(outline, camera, undefined, size.x, size.y, rig?.direction);
  };
  let hull: T.Mesh;
  if (mesh instanceof T.SkinnedMesh) {
    const skin = new T.SkinnedMesh(mesh.geometry, outline);
    skin.bindMode = mesh.bindMode;
    skin.bind(mesh.skeleton, mesh.bindMatrix);
    hull = skin;
  } else {
    hull = new T.Mesh(mesh.geometry, outline);
  }
  hull.name = mesh.name + '__outline';
  hull.morphTargetInfluences = mesh.morphTargetInfluences;
  hull.morphTargetDictionary = mesh.morphTargetDictionary;
  hull.frustumCulled = false;
  hull.renderOrder = mesh.renderOrder;
  mesh.add(hull);
}
