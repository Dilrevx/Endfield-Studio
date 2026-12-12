import * as T from 'three';
import type { EffSceneHandle, StageHost } from '../EffScene';
import type { StageAsset } from './assets';
import { makeCourier } from './courier';
import { buildWorld } from './world';
import { disposeTree } from './objects';
import { Score } from './score';
import {
  isIdle,
  presets,
  sample,
  Transport,
  type Gesture,
  type Mode,
  type Mood,
  type Setting,
} from './sequence';

/** Runs inside EffScene's render pass. Never creates a second renderer or animation loop. */
export class StageDirector {
  readonly clock = new Transport();
  readonly score = new Score();
  readonly courier;
  private world;
  private position = new T.Vector3();
  private target = new T.Vector3();
  private rotation = new T.Quaternion();
  private returnRemaining = 0;
  private updateTime = 0;
  private dailyTime = 0;
  private oneShot?: { action: Gesture; time: number };
  private wasActive = false;
  private disposed = false;
  private audioOn = false;
  private initialFov = 34;
  setting: Setting = 'night';
  auto = true;
  effects = true;
  mood: Mood = 'auto';
  native = false;
  waiting = false;
  actor?: StageAsset;
  set?: StageAsset;
  cameraIndex = 0;
  nextIdle?: () => void;

  private selectIdle(initial = false) {
    if (this.native) {
      this.nextIdle?.();
      return;
    }
    const asset = this.actor;
    if (asset?.kind !== 'actor') return;
    const choices = asset.animations.flatMap((a, i) => (isIdle(a.name) ? [i] : []));
    if (!choices.length) return;
    const index = initial ? 0 : (choices.indexOf(asset.selected) + 1) % choices.length;
    if (asset.selected !== choices[index]) {
      asset.choose(choices[index]);
      this.resetTime();
    }
  }

  constructor(
    readonly host: StageHost,
    readonly handle: EffSceneHandle,
    private invalidate: () => void,
  ) {
    this.courier = makeCourier(host.scene);
    this.world = buildWorld(host.scene, this.setting);
    handle.setAudio(true, 'CN', 0.72);
    handle.setCameraFrozen(false);
    handle.setTurntable(false);
    handle.setOrthographic(false);
    handle.setUseCameraTracks(true);
    handle.setCameraLocked(true);
    handle.setResolution(Math.min(1, 1.45 / (window.devicePixelRatio || 1)));
    host.controls.minDistance = 0.35;
    host.controls.maxDistance = 42;
    host.camera.far = 100;
    host.camera.updateProjectionMatrix();
    host.controls.addEventListener('start', this.takeOver);
    // StudioCamera handles wheel in capture phase on the canvas.
    handle.renderer.domElement.parentElement?.addEventListener('wheel', this.takeOver, true);
    host.frame = (dt, state, authoredCamera) => {
      if (this.waiting) {
        host.camera.position.set(0,1.7,5.7);
        host.controls.target.set(-1.55,1.22,0);
        host.camera.lookAt(host.controls.target);
        if (host.camera.fov !== 36) {
          host.camera.fov = 36;
          host.camera.updateProjectionMatrix();
        }
        return;
      }
      const c = this.clock;
      if (this.native && state.active) {
        if (!this.wasActive) handle.setTimeScale(c.speed);
        this.wasActive = true;
        c.playing = !state.paused;
        c.duration = Math.max(0.001, state.duration);
        c.seek(state.currentTime);
        c.loop = state.loop;
      } else c.advance(dt);
      if (c.playing) {
        this.dailyTime += dt * c.speed;
        if (this.oneShot) {
          this.oneShot.time += dt * c.speed;
          if (this.oneShot.time >= 5) this.oneShot = undefined;
        }
        if (c.mode === 'daily' && c.loop && this.dailyTime >= 12) {
          this.dailyTime = 0;
          this.selectIdle();
        }
      }
      const cue = sample(c.mode, c.time);
      if (this.courier.root.visible) {
        const over = this.oneShot;
        const weight = over ? Math.min(1, over.time * 3, (5 - over.time) * 3) : cue.weight;
        this.courier.pose(
          c.time,
          over?.action ?? cue.action,
          over?.time ?? cue.local,
          weight,
          this.mood,
          c.mode === 'daily',
        );
      }
      this.actor?.sample(c.time);
      if (this.set) this.set.sample(c.time % (this.set.duration || 1));
      if (this.world.root.visible) this.world.update(c.time, c.mode === 'show', this.effects);
      this.score.sync(c.mode, c.time, c.playing, c.speed, this.native || this.actor?.kind === 'story');
      if (this.auto && !authoredCamera) this.shot(cue, dt);
      this.updateTime += dt;
      if (this.updateTime >= 0.085) {
        this.updateTime = 0;
        this.invalidate();
      }
    };
  }

  get cameras() {
    return this.actor?.cameras.length ? this.actor.cameras : (this.set?.cameras ?? []);
  }
  get gesture() {
    return this.oneShot?.action ?? sample(this.clock.mode, this.clock.time).action;
  }
  get audible() {
    return this.audioOn;
  }
  get active() {
    return !this.disposed;
  }
  private shot(cue: ReturnType<typeof sample>, dt: number) {
    const { camera, controls } = this.host;
    const authored = this.cameras[this.cameraIndex];
    // Finish even if a moving target travels faster than the easing can catch it.
    this.returnRemaining = Math.max(0, this.returnRemaining - dt);
    const blend = this.returnRemaining > 0 ? 1 - Math.exp(-dt * 7) : 1;
    const dest = this.position;
    let fov = this.initialFov;
    if (authored) {
      authored.getWorldPosition(dest);
      authored.getWorldQuaternion(this.rotation);
      this.target.set(0, 0, -3).applyQuaternion(this.rotation).add(dest);
      fov = authored.getEffectiveFOV();
    } else {
      const { distance, yaw, height } = cue;
      const focus = this.native || this.actor ? 0.99 : 1.105;
      const d = distance * Math.max(1, 1.35 / Math.max(0.2, camera.aspect));
      dest.set(d * Math.sin(yaw), focus + height, d * Math.cos(yaw));
      this.target.set(0, focus + 0.15 * Math.max(0, 3.3 - d), 0);
    }
    camera.position.lerp(dest, blend);
    controls.target.lerp(this.target, blend);
    if (authored) camera.quaternion.slerp(this.rotation, blend);
    else camera.lookAt(controls.target);
    const far = authored?.far ?? 100;
    const near = authored?.near ?? 0.018;
    if (camera.fov !== fov || camera.far !== far || camera.near !== near) {
      camera.fov = T.MathUtils.lerp(camera.fov, fov, blend);
      camera.far = far;
      camera.near = near;
      camera.updateProjectionMatrix();
    }
  }
  takeOver = () => {
    if (!this.auto) return;
    this.auto = false;
    this.handle.setCameraLocked(false);
    this.handle.setUseCameraTracks(false);
    this.invalidate();
  };
  follow(transition = true) {
    this.auto = true;
    this.returnRemaining = transition ? 0.65 : 0;
    this.handle.setCameraLocked(true);
    this.handle.setUseCameraTracks(true);
    this.invalidate();
  }
  chooseMode(mode: Mode) {
    this.clock.mode = mode;
    if (!this.set && this.actor?.kind !== 'story') this.setWorld(mode === 'daily' ? 'day' : 'night');
    this.dailyTime = 0;
    this.oneShot = undefined;
    this.resetTime();
    this.follow();
    if (!this.native && mode === 'daily') this.selectIdle(true);
    if (this.native && mode === 'daily') this.handle.setLoop(true);
  }
  setWorld(setting: Setting) {
    this.set?.dispose();
    this.set = undefined;
    if (this.actor?.kind === 'story') this.replaceActor();
    if (this.setting !== setting) {
      this.world.dispose();
      this.setting = setting;
      this.world = buildWorld(this.host.scene, setting);
    }
    this.world.root.visible = true;
  }
  replaceSet(asset: StageAsset) {
    if (this.actor?.kind === 'story') this.replaceActor();
    this.set?.dispose();
    this.set = asset;
    this.host.scene.add(asset.root);
    this.world.root.visible = false;
    this.cameraIndex = 0;
    this.follow(false);
  }
  showSelection() {
    this.waiting = true;
    this.clock.playing = false;
    this.courier.root.visible = false;
    this.world.update(2, false, false);
    this.score.stop();
    this.invalidate();
  }
  replaceActor(asset?: StageAsset, native = false) {
    this.waiting = false;
    this.actor?.dispose();
    this.actor = asset;
    this.native = native;
    this.wasActive = false;
    this.courier.root.visible = !native && !asset;
    if (asset) this.host.scene.add(asset.root);
    if (asset?.kind === 'story') {
      this.set?.dispose();
      this.set = undefined;
    }
    this.world.root.visible = !this.set && asset?.kind !== 'story';
    this.cameraIndex = 0;
    this.resetTime();
    if (!native && this.clock.mode === 'daily') this.selectIdle(true);
    this.follow(false);
  }
  resetTime() {
    this.dailyTime = 0;
    this.clock.duration = this.actor?.duration || presets[this.clock.mode].duration;
    this.clock.loop = true;
    this.seek(0);
    this.play(true);
  }
  play(value: boolean) {
    if (value && this.clock.time >= this.clock.duration) this.seek(0);
    this.clock.playing = value;
    if (this.native) this.handle.setPaused(!value);
    if (!value) this.score.stop();
    this.invalidate();
  }
  seek(time: number) {
    this.oneShot = undefined;
    this.score.stop();
    this.clock.seek(time);
    if (this.native) this.handle.seekClip(this.clock.time);
    this.invalidate();
  }
  speed(speed: number) {
    this.clock.speed = speed;
    if (this.native) this.handle.setTimeScale(speed);
  }
  repeat() {
    this.clock.loop = !this.clock.loop;
    if (this.native) this.handle.setLoop(this.clock.loop);
  }
  perform(action: Gesture) {
    this.oneShot = { action, time: 0 };
    this.play(true);
  }
  sound(enabled: boolean) {
    if (enabled) this.score.unlock();
    this.score.enabled = this.audioOn = enabled;
    this.handle.setAudio(!enabled, 'CN', 0.72);
    this.invalidate();
  }
  dispose() {
    this.disposed = true;
    this.host.frame = undefined;
    this.host.controls.removeEventListener('start', this.takeOver);
    this.handle.renderer.domElement.parentElement?.removeEventListener('wheel', this.takeOver, true);
    this.score.dispose();
    this.actor?.dispose();
    this.set?.dispose();
    disposeTree(this.courier.root);
    this.world.dispose();
  }
}
