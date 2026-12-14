import * as T from 'three';
import { FaceExpressionRig, type WarfarinFaceRigData } from '../faceRig';
import type { CatalogClip } from '../../rpc/schema';

type Cue = NonNullable<CatalogClip['face']>;

const { clamp, degToRad } = T.MathUtils;
function smooth(a: number, b: number, dt: number) {
  const next = T.MathUtils.damp(a, b, 16, dt);
  return Math.abs(next - b) < 0.001 ? b : next;
}

function rotation(q: T.Quaternion, pose: ArrayLike<number>, start: number, euler: T.Euler) {
  return q.setFromEuler(
    euler.set(
      degToRad(pose[start + 3]),
      degToRad(pose[start + 4]),
      degToRad(pose[start + 5]),
      'ZYX',
    ),
  );
}
function capture(bone: T.Object3D) {
  const p = bone.position.clone(),
    q = bone.quaternion.clone(),
    s = bone.scale.clone();
  return {
    save() {
      p.copy(bone.position);
      q.copy(bone.quaternion);
      s.copy(bone.scale);
    },
    restore() {
      bone.position.copy(p);
      bone.quaternion.copy(q);
      bone.scale.copy(s);
    },
  };
}

/** A reversible layer on top of the motion mixer. Save the authored frame, never
 * the previous overlay, even while the mixer is paused or skips identical keys. */
export class LiveFace {
  expression = '';
  strength = 1;
  blink = true;
  gaze: 'auto' | 'lens' | 'manual' = 'auto';
  x = 0;
  y = 0;
  turn = 0.35;
  mouth = 0;
  vowel = 'a';
  readonly names: string[];
  readonly vowels: string[];
  readonly head;
  readonly hasGaze;
  private readonly rig;
  private readonly bones;
  private readonly headPose;
  private readonly eyes;
  private readonly inverseRest = new T.Quaternion();
  private readonly frame = new T.Quaternion();
  private readonly q = new T.Quaternion();
  private readonly euler = new T.Euler();
  private readonly pos = new T.Vector3();
  private readonly scale = new T.Vector3();
  private readonly offsets: Float32Array;
  private readonly embedded = new WeakMap<T.AnimationClip, boolean>();
  private readonly targets;
  private weight = 0;
  private look = new T.Vector2();
  private turnAmount = 0;
  private opening = 0;
  private applied = false;
  private first = true;

  constructor(
    root: T.Object3D,
    private data: WarfarinFaceRigData,
  ) {
    if (
      !Array.isArray(data?.bones) ||
      !data.bones.length ||
      data.bones.length > 2048 ||
      data.base?.length !== data.bones.length ||
      !data.base.every(
        (row) => Array.isArray(row) && row.length === 9 && row.every(Number.isFinite),
      )
    )
      throw Error('Invalid face data');
    this.rig = new FaceExpressionRig(data, root);
    this.names = this.rig.emotionNames;
    this.targets = new Set(data.bones);
    this.offsets = new Float32Array(data.bones.length * 9);
    this.bones = data.bones.flatMap((name, i) => {
      const bone = root.getObjectByName(name);
      if (!bone) return [];
      const base = data.base[i];
      // The GLB has already converted handedness. Bone-local X is mirrored,
      // ZYX angles are in degrees. Preserve per-model corrections (notably jaw).
      const correction = rotation(new T.Quaternion(), base, 0, this.euler)
        .invert()
        .multiply(bone.quaternion);
      return [
        {
          bone,
          start: i * 9,
          base,
          rest: bone.position.clone(),
          scale: bone.scale.clone(),
          correction,
          pose: capture(bone),
        },
      ];
    });
    if (!this.bones.length || !this.names.length) throw Error('No matching facial rig');
    this.eyes = ['faceLfIrisJoint', 'faceRtIrisJoint'].map((name) => root.getObjectByName(name));
    this.head = root.getObjectByName('Bip001_Head');
    if (this.head) {
      this.head.getWorldQuaternion(this.inverseRest).invert();
      this.headPose = capture(this.head);
    }
    this.vowels = ['a', 'i', 'u', 'e', 'o'].filter(
      (v) => data.ctrls['mouth_' + v + '_normal_ctrl']?.length,
    );
    this.vowel = this.vowels[0] ?? '';
    this.hasGaze = ['l', 'r', 'u', 'd'].every((d) =>
      ['L', 'R'].every((side) => data.ctrls['eye_offset_' + d + '_' + side + '_ctrl']?.length),
    );
  }

  center() {
    const [l, r] = this.eyes;
    if (l && r)
      return l.getWorldPosition(new T.Vector3()).lerp(r.getWorldPosition(new T.Vector3()), 0.5);
    return this.head!.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, 0.075, 0));
  }
  forward() {
    return new T.Vector3(0, 0, 1).applyQuaternion(
      this.head!.getWorldQuaternion(new T.Quaternion()).multiply(this.inverseRest),
    );
  }
  get active() {
    return !!this.expression || this.gaze !== 'auto' || this.mouth > 0 || !this.blink;
  }

  release() {
    this.expression = '';
    this.gaze = 'auto';
    this.mouth = 0;
    this.blink = true;
    this.strength = 1;
  }

  restore() {
    if (!this.applied) return;
    this.headPose?.restore();
    for (const { pose } of this.bones) pose.restore();
    this.applied = false;
  }

  hasTracks(clip?: T.AnimationClip) {
    if (!clip) return false;
    if (!this.embedded.has(clip)) {
      this.embedded.set(
        clip,
        clip.tracks.some((track) =>
          this.targets.has(T.PropertyBinding.parseTrackName(track.name).nodeName ?? ''),
        ),
      );
    }
    return !!this.embedded.get(clip);
  }

  private offset(name: string, weight: number) {
    if (!weight) return;
    for (const row of this.data.ctrls[name] ?? []) {
      for (let i = 1; i < row.length && i <= 9; i++)
        this.offsets[row[0] * 9 + i - 1] += weight * row[i];
    }
  }

  private aim(camera: T.Camera, dt: number) {
    const head = this.head;
    let x = this.x,
      y = this.y;
    if (this.gaze === 'auto') x = y = 0;
    if (head && this.gaze === 'lens') {
      head.getWorldQuaternion(this.frame).multiply(this.inverseRest).invert();
      head.getWorldPosition(this.pos);
      camera.getWorldPosition(this.scale).sub(this.pos).applyQuaternion(this.frame);
      const { x: dx, y: dy, z: dz } = this.scale;
      const behind = clamp((dz / Math.max(0.001, this.scale.length())) * 4, 0, 1);
      x = clamp(Math.atan2(dx, dz) / 0.58, -1, 1) * behind;
      y = clamp(Math.atan2(dy, Math.hypot(dx, dz)) / 0.4, -1, 1) * behind;
    }
    this.look.set(smooth(this.look.x, x, dt), smooth(this.look.y, y, dt));
    this.turnAmount = smooth(this.turnAmount, head ? this.turn : 0, dt);
    const turn = this.turnAmount;
    if (head && turn && this.look.lengthSq() > 0) {
      this.q.setFromEuler(
        this.euler.set(-this.look.y * 0.28 * turn, this.look.x * 0.46 * turn, 0, 'YXZ'),
      );
      head.quaternion
        .multiply(this.inverseRest)
        .multiply(this.q)
        .multiply(this.frame.copy(this.inverseRest).invert());
    }
    for (const side of ['L', 'R']) {
      this.offset(
        'eye_offset_' + (this.look.x > 0 ? 'l' : 'r') + '_' + side + '_ctrl',
        Math.abs(this.look.x) * (1 - 0.65 * turn),
      );
      this.offset(
        'eye_offset_' + (this.look.y > 0 ? 'u' : 'd') + '_' + side + '_ctrl',
        Math.abs(this.look.y) * (1 - 0.55 * turn),
      );
    }
  }

  sample(
    dt: number,
    advance: number,
    camera: T.Camera,
    clip: T.AnimationClip | undefined,
    time: number,
    cue?: Cue,
    strength = 1,
    voice = 0,
  ) {
    const baked = this.hasTracks(clip);
    const expression = cue?.emotion?.toLowerCase();
    const scripted = expression && this.names.includes(expression) ? expression : null;
    const anim = cue?.anim && Object.hasOwn(this.data.anims ?? {}, cue.anim) ? cue.anim : null;
    const auto = baked && !scripted && !anim ? 0 : clamp(strength, 0, 1);
    const desired = this.expression ? this.strength : auto;
    this.weight = this.first && !this.expression ? auto : smooth(this.weight, desired, dt);
    this.first = false;
    this.opening = smooth(this.opening, this.mouth || voice, dt);
    // When the whole face is baked into the body clip, leave the mixer alone.
    if (!this.weight && !this.opening && this.gaze === 'auto' && !this.look.lengthSq()) return;
    const fading = !this.expression && !auto && this.weight > 0;
    if (!fading) {
      this.rig.setPickedExpression(this.expression || (anim ? null : scripted));
      this.rig.setClipFaceAnim(anim);
    }
    this.rig.setAutoBlink(this.blink);
    const pose = this.rig.evaluate(advance, time, dt, this.gaze === 'auto');
    this.headPose?.save();
    this.applied = true;
    this.offsets.fill(0);
    this.aim(camera, dt);
    if (this.opening)
      this.offset('mouth_' + (this.mouth ? this.vowel : 'a') + '_normal_ctrl', this.opening);
    const offset = this.offsets;
    for (const b of this.bones) {
      b.pose.save();
      const { start: i, bone, base } = b;
      if (this.weight) {
        this.pos.set(base[0] - pose[i], pose[i + 1] - base[1], pose[i + 2] - base[2]).add(b.rest);
        this.scale
          .set(pose[i + 6] - base[6], pose[i + 7] - base[7], pose[i + 8] - base[8])
          .add(b.scale);
        rotation(this.q, pose, i, this.euler).multiply(b.correction);
        bone.position.lerp(this.pos, this.weight);
        bone.scale.lerp(this.scale, this.weight);
        bone.quaternion.slerp(this.q, this.weight);
      }
      bone.position.x -= offset[i];
      bone.position.y += offset[i + 1];
      bone.position.z += offset[i + 2];
      if (offset[i + 3] || offset[i + 4] || offset[i + 5])
        bone.quaternion.multiply(rotation(this.q, offset, i, this.euler));
      bone.scale.x += offset[i + 6];
      bone.scale.y += offset[i + 7];
      bone.scale.z += offset[i + 8];
    }
  }
}
