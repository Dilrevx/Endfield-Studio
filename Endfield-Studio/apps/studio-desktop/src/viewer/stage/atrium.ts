import * as T from 'three';
import { mesh, randomSeries, disposeTree } from './objects';

/** A walkable ring of brass-trimmed arches. Repeat each architectural detail
 * in a single instanced draw, including the frames visible behind the camera. */
export function buildAtrium() {
  const root = new T.Group();
  const random = randomSeries(2026);
  const tau = Math.PI * 2,
    count = 14,
    radius = 5.4,
    half = radius * Math.tan(Math.PI / count);
  const stone = new T.MeshStandardMaterial({ color: 0xe6ceb0, roughness: 0.92 });
  const wood = new T.MeshStandardMaterial({ color: 0x364b50, roughness: 0.64 });
  const brass = new T.MeshStandardMaterial({ color: 0xbb8650, metalness: 0.22, roughness: 0.44 });
  const warm = new T.MeshBasicMaterial({ color: 0xffecb5 });
  const sky = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    vertexShader:
      'varying vec3 dir; void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `
 varying vec3 dir;
 void main(){
  vec3 p=normalize(dir);
  float h=p.y+.15;
  float sun=max(dot(p,normalize(vec3(-.68,.25,-1.))),0.);
  vec3 sky=mix(vec3(1.,.83,.63),vec3(.18,.51,.64),smoothstep(.02,.58,h));
  sky+=vec3(1.,.72,.38)*(.42*pow(sun,14.)+.8*pow(sun,180.)+smoothstep(.998,.999,sun));
  for(int i=0;i<4;i++){
    float t=float(i);
    float crest=.135-t*.058+.028*sin(12.*p.x+8.*p.z+t*3.)+.016*sin(23.*p.z-30.*p.x+t)+.004*sin(p.x*131.+t);
    sky=mix(sky,mix(vec3(.56,.68,.69),vec3(.11,.29,.32),t*.33),1.-smoothstep(crest,crest+.004,h));
  }
  gl_FragColor=vec4(sky,1.);
  #include <colorspace_fragment>
 }`,
  });
  mesh(root, new T.SphereGeometry(35, 64, 28), sky).renderOrder = -99;
  // A tessellated terrazzo floor with an inlaid compass and long bands of window light.
  const floor = new T.ShaderMaterial({
    vertexShader:
      'varying vec2 ground;void main(){ground=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `
 varying vec2 ground;
 float stripe(float d,float w){return 1.-smoothstep(w,w+max(.001,fwidth(d)),abs(d));}
 void main(){
  vec2 q=ground;
  float r=length(q),a=atan(q.y,q.x);
  float grain=fract(sin(dot(floor(q*320.),vec2(37.41,15.61)))*411.19);
  float marble=sin(dot(q,vec2(6.,4.))+sin(q.x*8.)*.8+sin(q.y*4.));
  vec3 base=mix(vec3(.43,.43,.38),vec3(.16,.26,.26),smoothstep(1.82,1.84,r));
  base*=.97+.03*marble+.045*grain;
  vec2 tile=abs(fract(q*.87)-.5);
  base*=1.-.13*stripe(min(tile.x,tile.y),.0015);
  float rings=max(max(stripe(r-1.8,.014),stripe(r-1.86,.006)),stripe(r-3.9,.02));
  float marks=step(1.88,r)*step(r,1.97)*stripe(sin(a*48.),.065);
  base=mix(base,vec3(.77,.49,.19),max(rings,marks));
  vec2 v=mat2(.84,.54,-.54,.84)*q;
  float panes=smoothstep(.05,.14,abs(fract(v.x*.46+.1)-.5))*smoothstep(-1.8,-.7,v.y+.45*sin(v.x*3.));
  base*=mix(vec3(.55,.64,.74),vec3(1.54,1.34,1.03),panes);
  base*=1.-.46*smoothstep(4.,5.6,r);
  gl_FragColor=vec4(base,1.);
  #include <colorspace_fragment>
 }`,
  });
  mesh(root, new T.CircleGeometry(6.5, 112), floor).rotation.x = -Math.PI / 2;
  function repeat(
    geo: T.BufferGeometry,
    mat: T.Material,
    position: [number, number, number],
    rotation = 0,
  ) {
    const inst = new T.InstancedMesh(geo, mat, count);
    const local = new T.Matrix4().makeRotationZ(rotation).setPosition(...position);
    const transform = new T.Matrix4();
    for (let i = 0; i < count; i++)
      inst.setMatrixAt(i, transform.makeRotationY(((i + 0.5) * tau) / count).multiply(local));
    root.add(inst);
  }
  const bar = (
    w: number,
    h: number,
    d: number,
    mat: T.Material,
    x: number,
    y: number,
    z = radius,
  ) => repeat(new T.BoxGeometry(w, h, d), mat, [x, y, z]);
  const arch = new T.Shape();
  const opening = half - 0.16;
  arch.moveTo(-half, 2.45);
  arch.lineTo(-opening, 2.45);
  arch.absarc(0, 2.45, opening, Math.PI, 0, true);
  arch.lineTo(half, 2.45);
  arch.lineTo(half, 4.06);
  arch.lineTo(-half, 4.06);
  arch.closePath();
  repeat(
    new T.ExtrudeGeometry(arch, { depth: 0.22, bevelEnabled: false, curveSegments: 24 }),
    stone,
    [0, 0, radius - 0.11],
  );
  repeat(new T.TorusGeometry(opening, 0.036, 8, 42, Math.PI), brass, [0, 2.45, radius - 0.12]);
  bar(0.32, 2.5, 0.32, stone, half, 1.24);
  bar(0.18, 2.24, 0.035, wood, half, 1.26, radius - 0.17);
  for (const h of [0.1, 0.24, 2.35, 2.44]) bar(0.44, 0.07, 0.48, brass, half, h);
  bar(2 * half, 0.32, 0.25, stone, 0, 0.16);
  bar(2 * half, 0.061, 0.32, brass, 0, 0.35);
  for (const h of [0.74, 2.45, 3.73, 3.95]) bar(half * 2, 0.038, 0.08, brass, 0, h, radius - 0.16);
  for (const x of [-0.56, 0, 0.56]) bar(0.026, 3.2, 0.03, wood, x, 1.91, radius + 0.1);
  bar(0.014, 1.18, 0.014, brass, half, 3.38, radius - 0.66);
  repeat(new T.SphereGeometry(0.105, 18, 12), warm, [half, 2.73, radius - 0.66]);
  repeat(new T.TorusGeometry(0.175, 0.013, 6, 36), brass, [half, 2.73, radius - 0.66]);
  bar(half * 2, 0.13, 3.15, wood, 0, 4.02, radius - 1.36);
  bar(0.055, 0.08, 3.1, brass, half, 3.93, radius - 1.35);
  const dust = new Float32Array(500 * 3);
  for (let i = 0; i < dust.length; i += 3) {
    const r = Math.sqrt(random()) * 4.7,
      a = random() * tau;
    dust.set([r * Math.sin(a), random() * 3.7, r * Math.cos(a)], i);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(dust, 3));
  const motes = new T.Points(
    geo,
    new T.PointsMaterial({
      color: 0xffedb5,
      transparent: true,
      opacity: 0.68,
      size: 0.012,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  root.add(motes);
  return {
    root,
    sample(time: number, enabled: boolean) {
      motes.visible = enabled;
      motes.rotation.y = 0.027 * time;
      motes.position.y = 0.11 * Math.sin(time * 0.59);
    },
    dispose: () => disposeTree(root),
  };
}
