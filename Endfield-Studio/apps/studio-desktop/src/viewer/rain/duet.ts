import * as T from 'three';
import { group, mesh } from '../stage/objects';
import { joint, type Performer } from './cast';
import { limb } from './ik';
import { current, type Action, type Rehearsal } from './script';
import { choreography, type Drag } from './plush';

const scale = 1.56;
const { lerp, smoothstep } = T.MathUtils;
type Take = Rehearsal['live'];
const emotion: Record<Action, string> = {
  cold: 'worrieda', invite: 'happys', shy: 'shya', hug: 'happys',
  warm: 'happysquinta', listen: 'normala', dance: 'happym', out: 'smile01',
};

// Articulate in the model's upright frame. Bip001's local axes differ from
// Three's, even for two adjacent joints such as the neck and head.
function tilt(bone: T.Object3D) {
  const rest = bone.quaternion.clone();
  const axes = bone.getWorldQuaternion(new T.Quaternion());
  const inverse = axes.clone().invert();
  const delta = new T.Quaternion(), angles = new T.Euler();
  return (pitch: number, yaw: number, roll: number) => {
    delta.setFromEuler(angles.set(pitch, yaw, roll, 'YXZ'));
    bone.quaternion.copy(rest).multiply(inverse).multiply(delta).multiply(axes);
  };
}

function idleLayer(clip?: T.AnimationClip) {
  const clips = new Map<string, T.AnimationClip>();
  if (clip) {
    // Preserve the authored hair, sleeves, wings and finger motion. The paired
    // performance owns the body chains, including their rest translations.
    const tracks = clip.tracks.filter(({name}) =>
      !/^(?:Root|Bip001[^.]*)\./.test(name) || name.includes('_Finger'));
    clips.set('idle', new T.AnimationClip(clip.name, clip.duration, tracks));
  }
  return clips;
}

export function makePerformer(
  scene: T.Object3D, side: -1 | 1, shadow: T.Material,
  {binding, idle}: Performer, camera: T.Camera,
) {
  const root = group(scene);
  root.name = binding.label;
  root.add(binding.root);
  const get = (key: string) => joint(binding, key);
  const pelvis = get(''), chest = get('Spine2');
  const waist = tilt(get('Spine')), shoulders = tilt(chest), head = tilt(get('Head'));
  const rest = pelvis.position.clone();
  const limbs = (['L_', 'R_'] as const).map((prefix, i) => ({
    sign: i ? -1 : 1,
    arm: limb(root, get(prefix+'UpperArm'), get(prefix+'Forearm'), get(prefix+'Hand')),
    leg: limb(root, get(prefix+'Thigh'), get(prefix+'Calf'), get(prefix+'Foot')),
    foot: get(prefix+'Foot').getWorldPosition(new T.Vector3()),
  }));
  root.scale.setScalar(scale);
  const shadowPlane = mesh(scene, new T.PlaneGeometry(1.19, 0.76), shadow);
  shadowPlane.rotation.x = -Math.PI / 2;
  const toward = -side;
  const clips = idleLayer(idle);
  const idleCue = { idle: 'idle' };
  const weights = { cold: 0, invite: 0, shy: 0, hug: 0, warm: 0, listen: 0, dance: 0, out: 0 };
  let first = true;
  let lastTime = 0;
  const wrist = new T.Vector3(), pole = new T.Vector3(), ankle = new T.Vector3();
  const anchor = new T.Vector3();
  const yAxis = new T.Vector3(0, 1, 0);
  const face = binding.face;
  if (face) {
    face.gaze = 'manual';
    face.turn = 0;
  }
  function update(take: Take, k: number, drag: Drag | undefined, dt: number) {
    const { action, seed } = current(take);
    const t = take.elapsed;
    const advance = t === lastTime ? 0 : dt;
    lastTime = t;
    const cue = drag ? 'listen' : action;
    for (const key of Object.keys(weights) as Action[])
      weights[key] = lerp(weights[key], Number(cue === key), first ? 1 : k);
    const { cold, invite, shy, warm, dance, out } = weights;
    const hold = weights.hug + warm;
    const breath = Math.sin(2.7*t + side*0.7);
    const shiver = cold * Math.sin(34*t+side) * (0.5+0.5*Math.cos(4.2*t));
    const step = Math.sin(t*5.5);
    const rhythm = Math.sin(t * 2 * Math.PI);
    const move = choreography(seed, Math.floor(t));
    const sway = Math.sin(t*Math.PI);
    const bounce = rhythm*rhythm;
    const squeeze = warm * (0.5 + 0.5*Math.sin(t*2.1));
    const gap = .41 - .105*invite - .182*shy - .26*hold - .194*out - .061*dance;
    const x = take.offset + scale*(side*gap + .095*dance*sway + .39*out*Math.sin(t*.82));
    const held = drag?.side === side;
    const dest = held ? drag.x : x;
    const dx = dest - root.position.x;
    const approach = first || drag ? 0 : Math.min(1, Math.abs(dx)*4.5);
    root.position.x = lerp(root.position.x, dest, first ? 1 : held ? Math.max(k,.53) : k*.79);
    root.position.z = scale*(side*.036*hold - .18*out + side*.076*dance*rhythm);
    shadowPlane.position.set(root.position.x,.009,root.position.z);
    const spin = cue === 'dance' && move%4 === 3 ? 2*Math.PI*smoothstep(t%1,.02,.98) : 0;
    const yaw = toward*(.24+.49*invite+.38*shy+.66*hold-.24*out+spin)
      + .33*dance*rhythm + .34*out*Math.cos(t*.82);
    const diff = yaw - root.rotation.y;
    root.rotation.y += Math.atan2(Math.sin(diff),Math.cos(diff)) * (first ? 1 : Math.min(1,k*2));
    first = false;

    binding.sample(t + (side > 0 ? .62 : 0), clips, idleCue, undefined, '', 0);
    binding.advanceEffects(advance);
    pelvis.position.copy(rest);
    pelvis.position.x += .004*shiver + .021*dance*sway;
    pelvis.position.y -= .005 + .006*cold + .009*shy + .014*dance*bounce + .017*out*(1-step*step);
    waist(.043*cold+.060*shy+.061*hold+.009*breath, toward*.11*invite,
      side*(.054*hold+.019*shy) + .027*dance*sway);
    shoulders(.098*cold+.057*shy+.022*hold+.013*shiver,
      toward*(.10*hold+.075*invite+.042*shy)+.13*dance*rhythm,
      side*(.018*hold+.011*breath)+.068*dance*sway);
    head(.015+.086*shy+.043*cold+.057*hold+.047*squeeze-.06*out+.016*breath,
      toward*(.16+.22*invite-.46*shy-.49*hold-.2*out+.08*cold),
      side*(.05+.13*shy-.08*invite+.099*hold+.056*squeeze)+.028*breath+.09*dance*rhythm);
    if (face) {
      face.x = toward*(.22+.39*invite-.49*shy-.30*hold);
      face.y = -.47*shy-.23*cold+.12*out;
      binding.sampleFace(dt, advance, camera, emotion[cue], .86, 0);
    }

    // Sample both torsos before resolving either partner's reach.
    for (const { sign, leg, foot } of limbs) {
      const lift = Math.max(0, sign*step);
      const lead = sign === toward ? 1 : -1;
      ankle.copy(foot);
      ankle.x += sign*(.027-.017*hold) + .052*lead*dance*bounce;
      ankle.y += .072*out*lift + .117*dance*Math.max(0, sign*rhythm) +
        .052*approach*Math.max(0,lead*Math.sin(t*9));
      ankle.z += sign*(.031+.027*hold) + .128*sign*out*Math.cos(t*5.5) + .055*sign*dance*sway;
      leg(ankle,pole.set(sign*.09,0,1),true);
    }
  }
  function reach(other: T.Object3D, take: Take, umbrella: T.Object3D) {
    const t = take.elapsed;
    const {cold,invite,shy,warm,dance,out} = weights;
    const hold = weights.hug+warm;
    const rhythm = Math.sin(2*Math.PI*t);
    const flourish = choreography(current(take).seed, Math.floor(t))%2 ? -1 : 1;
    const bob = Math.sin(t*2.7+side*.7);
    for (const {sign,arm} of limbs) {
      const inside = sign === toward;
      // All end points below are wrists, leaving the fingers free to follow
      // the cached clip. Use different heights for the four overlapping arms.
      wrist.set(sign*.191,.904,.081);
      const aim = (w: number, x: number, y: number, z: number) => {
        wrist.x += w*(x-sign*.191);
        wrist.y += w*(y-.904);
        wrist.z += w*(z-.081);
      };
      aim(cold,sign*.056,1.24+sign*.033+.009*bob,.202);
      aim(shy,sign*.054,1.142+sign*.017,.214);
      if (inside) aim(invite,sign*.208,1.137+.029*bob,.316);
      else aim(invite,sign*.263,1.023,.193);
      const raised = .5+.5*sign*rhythm*flourish;
      aim(dance, sign*(.32+.098*raised),1.091+.453*raised,.184+.086*rhythm);
      if (inside && out > 0) {
        umbrella.localToWorld(anchor.set(side*.035, -1.04+side*.104, -.049));
        root.worldToLocal(anchor);
        aim(out,anchor.x,anchor.y,anchor.z);
      } else aim(out,sign*.218,.963,.141+.154*Math.cos(5.5*t));
      if (hold > 0) {
        other.getWorldPosition(anchor);
        // +Z faces the audience. The inner arm goes behind the partner;
        // the outer arm wraps in front. Reach constraints limit early contact.
        anchor.x += side*.052*scale;
        anchor.y += scale*((inside ? .036 : -.077)+side*.067 + .011*warm*bob);
        anchor.z += scale*(inside ? -.168 : .158);
        root.worldToLocal(anchor);
        aim(hold,anchor.x,anchor.y,anchor.z);
      }
      pole.set(sign*.63,-1,-.55);
      if (hold) pole.lerp(anchor.set(0,-1,inside ? -.71 : .71).applyAxisAngle(yAxis,-root.rotation.y),hold);
      arm(wrist, pole);
    }
  }
  return { root, chest, update, reach };
}
