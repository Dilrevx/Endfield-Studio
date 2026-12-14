import * as T from 'three';
import type { ParticleDepth } from '../particleDepth';

// Work on display pixels: the catalog's custom shaders already output sRGB,
// while standard materials get their output conversion from the renderer.
export class DepthOfField {
  private color?: T.FramebufferTexture;
  private position = new T.Vector3();
  private heads = new WeakMap<T.Object3D, T.Object3D>();
  private uniforms = {
    image: { value: null as T.Texture | null },
    depth: { value: null as T.Texture | null },
    stepSize: { value: new T.Vector2() },
    nearFar: { value: new T.Vector2() },
    focus: { value: 1 },
  };
  private quad = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
      blending: T.NoBlending,
      vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `
   varying vec2 v;
   uniform sampler2D image, depth;
   uniform vec2 stepSize, nearFar;
   uniform float focus;
   float coc(vec2 at) {
     float n=nearFar.x,f=nearFar.y;
     float z=n*f/(f-texture2D(depth,at).x*(f-n));
     return smoothstep(.24, max(1.7, focus), z-focus);
   }
   void main(){
     vec4 color=texture2D(image,v);
     float radius=coc(v);
     if(radius<.02) {gl_FragColor=color;return;}
     float total=1.;
     vec2 dir=vec2(1.,0.);
     for (int i=0; i<16; ++i) {
       dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
       vec2 uv=v+stepSize*radius*dir*sqrt((float(i)+1.)/16.);
       // Ignore foreground taps rather than spreading the silhouette into the set.
       float w=smoothstep(0.,radius*.8,coc(uv));
       color+=texture2D(image,uv)*w;total+=w;
     }
     gl_FragColor=color/total;
   }`,
    }),
  );
  constructor() {
    this.quad.frustumCulled = false;
  }
  render(
    renderer: T.WebGLRenderer,
    camera: T.PerspectiveCamera,
    depth: ParticleDepth,
    actors: Iterable<T.Object3D>,
    target: T.Vector3,
    amount: number,
  ) {
    if (!depth.texture.value) return;
    const { x, y } = depth.size.value;
    if (!x || !y) return;
    if (this.color?.image.width !== x || this.color.image.height !== y) {
      this.color?.dispose();
      this.color = new T.FramebufferTexture(x, y);
      this.color.minFilter = this.color.magFilter = T.LinearFilter;
    }
    let focus = Infinity;
    for (const actor of actors) {
      let head = this.heads.get(actor);
      if (!head) {
        head = actor.getObjectByName('Bip001_Head') ?? actor;
        this.heads.set(actor, head);
      }
      head.getWorldPosition(this.position).applyMatrix4(camera.matrixWorldInverse);
      const z = -this.position.z;
      if (z > camera.near && Math.abs(this.position.applyMatrix4(camera.projectionMatrix).x) < 1.2)
        focus = Math.min(z, focus);
    }
    const u = this.uniforms;
    u.focus.value = Number.isFinite(focus) ? focus : camera.position.distanceTo(target);
    u.nearFar.value.set(camera.near, camera.far);
    u.stepSize.value.set(1 / x, 1 / y).multiplyScalar(amount * 5 * renderer.getPixelRatio());
    renderer.copyFramebufferToTexture(this.color);
    u.image.value = this.color;
    u.depth.value = depth.texture.value;
    renderer.render(this.quad, camera);
  }
  dispose() {
    this.quad.geometry.dispose();
    this.quad.material.dispose();
    this.color?.dispose();
  }
}
