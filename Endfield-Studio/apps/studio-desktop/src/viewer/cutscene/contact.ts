import * as T from 'three';
import { disposeTree } from '../stage/objects';

/** Receiver at the set's floor height. Never project a foot onto a different level. */
export class FootContacts {
  readonly root = new T.Group();
  private anchors = new WeakMap<T.Object3D, T.Object3D[]>();
  private geometry = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private marks: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>[] = [];
  private point = new T.Vector3();

  sample(actors: Iterable<T.Object3D>, height: number) {
    let index = 0;
    for (const actor of actors) {
      let feet = this.anchors.get(actor);
      if (!feet) {
        feet = [];
        for (const side of ['L', 'R']) {
          const toe =
            actor.getObjectByName('Bip001_' + side + '_Toe0') ??
            actor.getObjectByName('Bip001_' + side + '_Foot');
          if (toe) feet.push(toe);
        }
        this.anchors.set(actor, feet);
      }
      for (const foot of feet) {
        foot.getWorldPosition(this.point);
        const rise = this.point.y - height;
        if (rise < -0.06 || rise > 0.34) continue;
        if (!this.marks[index]) {
          const mat = new T.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            uniforms: { gain: { value: 1 } },
            vertexShader:
              'varying vec2 v;void main(){v=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
            fragmentShader: `varying vec2 v;uniform float gain;
      void main(){float d=dot(v,v);gl_FragColor=vec4(.028,.022,.04,gain*exp(-18.*d)*(1.-smoothstep(.15,.25,d)));
      #include <colorspace_fragment>
      }`,
          });
          const mark = new T.Mesh(this.geometry, mat);
          this.marks.push(mark);
          this.root.add(mark);
        }
        const mesh = this.marks[index++];
        const fade = T.MathUtils.smoothstep(rise, 0.04, 0.34);
        mesh.visible = true;
        mesh.scale.setScalar(0.46 + fade * 0.25);
        mesh.material.uniforms.gain.value = 0.55 * (1 - fade);
        mesh.position.copy(this.point);
        mesh.position.y = height + 0.003;
      }
    }
    for (; index < this.marks.length; index++) this.marks[index].visible = false;
  }
  dispose() {
    if (!this.marks.length) this.geometry.dispose();
    disposeTree(this.root);
  }
}
