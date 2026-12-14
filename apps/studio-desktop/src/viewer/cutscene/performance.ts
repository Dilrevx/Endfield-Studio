import * as T from 'three';
import type { StageHost } from '../EffScene';
import { MotionPlayer, type MotionRecipe, type CameraCue } from '../motionProgram';
import { sampleCameraCue } from '../studioCamera';
import { type Binding, readMotion } from './binding';

export type CameraPages = {
  rate: number;
  poses: Record<string, number[]>;
  moves: Record<string, number[]>;
};

/** Ignore malformed optional tracks without losing body animation. */
export function cameraPages(raw: unknown): CameraPages {
  function read(value: unknown, single: boolean) {
    const result: Record<string, number[]> = Object.create(null);
    if (value && typeof value === 'object') {
      for (const [key, samples] of Object.entries(value)) {
        if (
          !Array.isArray(samples) ||
          !samples.length ||
          samples.length % 8 ||
          (single && samples.length !== 8)
        )
          continue;
        if (!samples.every(Number.isFinite)) continue;
        let valid = true;
        for (let i = 0; i < samples.length; i += 8) {
          const fov = samples[i + 7];
          if (fov <= 0 || fov >= 155 || Math.hypot(...samples.slice(i + 3, i + 7)) < 1e-5)
            valid = false;
        }
        if (valid) result[key] = samples;
      }
    }
    return result;
  }
  const data = raw as Partial<CameraPages> | null;
  const rate = data?.rate;
  return {
    rate: rate && Number.isFinite(rate) && rate > 0 ? rate : 30,
    poses: read(data?.poses, true),
    moves: read(data?.moves, false),
  };
}

export function singleClip(file: string, duration: number): MotionRecipe {
  return {
    parts: [{ file, at: 0, length: duration, fade: 0, speed: 1, offset: 0, camera: [] }],
    loop: true,
  };
}

/** Keep playback alive during downloads. Only the most recent selection can
 * replace it, and the previous mixer must release its pose before the new one samples. */
export class CatalogPerformance {
  player?: MotionPlayer;
  file = '';
  pending = '';
  rate = 1;
  follow = false;
  private manual = false;
  private from = 'overview';
  private page = 'overview';
  private request = 0;
  private elapsed = 0;
  private sceneTime = 0;
  private pages = cameraPages(null);
  private cue?: CameraCue;
  private scratch = new T.Vector3();
  private rotation = new T.Quaternion();

  constructor(
    private host: StageHost,
    private model: Binding,
    private redraw: () => void,
    private canvas?: HTMLElement,
    private load = readMotion,
  ) {
    host.frame = this.tick;
    host.controls.addEventListener('start', this.takeCamera);
    canvas?.addEventListener('wheel', this.takeCamera, true);
  }

  setCameraPages(data: unknown) {
    this.pages = cameraPages(data);
    this.resolveCue();
  }

  get hasCamera() {
    return !!this.cue;
  }

  private resolveCue() {
    const { poses, moves, rate } = this.pages;
    const frames = moves[this.from + '_' + this.page] ?? poses[this.page] ?? poses.overview;
    this.cue = frames ? { at: 0, duration: Infinity, frames, rate } : undefined;
    this.follow = !this.manual && !!this.cue && this.file.startsWith('@');
    this.redraw();
  }

  private transition(file: string, recipe: MotionRecipe) {
    const page = file.startsWith('@') ? file.slice(1) : 'overview';
    // Replaying an entrance at its destination should include the entrance again.
    const route = this.page !== page ? recipe.routes?.[this.page] : undefined;
    return { page, from: route ? this.page : 'overview', parts: route ?? recipe.parts };
  }

  /** The current row describes the active timeline. Other rows preview their next transition. */
  partsFor(file: string, recipe: MotionRecipe) {
    if (this.file === file && this.player) return this.player.program.parts;
    return this.transition(file, recipe).parts;
  }

  async select(file: string, recipe: MotionRecipe) {
    const id = ++this.request;
    const { page, from, parts } = this.transition(file, recipe);
    this.pending = file;
    this.redraw();
    try {
      if (!parts.length) throw new Error('Empty motion');
      const downloads = new Map<string, Promise<T.AnimationClip>>();
      const prepared = await Promise.all(
        parts.map(async (part) => {
          if (!downloads.has(part.file)) downloads.set(part.file, this.load(part.file));
          const source = await downloads.get(part.file)!;
          const body = this.model.compatible(source);
          if (!body) throw new Error('No matching animation tracks');
          return { ...part, body, length: part.length > 0 ? part.length : body.duration };
        }),
      );
      if (this.request !== id) return;
      this.player?.dispose();
      const player = new MotionPlayer(
        {
          parts: prepared,
          loop: recipe.loop,
          loopTail: !!recipe.loopTail && parts.length > 1,
        },
        this.model.root,
      );
      this.player = player;
      this.file = file;
      this.from = from;
      this.page = page;
      player.speed = this.rate;
      player.seek(0);
      this.resolveCue();
    } catch (error) {
      if (id === this.request) throw error;
    } finally {
      if (id === this.request) {
        this.pending = '';
        this.redraw();
      }
    }
  }

  takeCamera = () => {
    this.manual = true;
    if (!this.follow) return;
    this.follow = false;
    this.redraw();
  };
  followCamera() {
    if (!this.cue) return;
    this.manual = false;
    this.follow = true;
    this.applyCamera();
    this.redraw();
  }
  private applyCamera() {
    if (!this.follow || !this.cue) return;
    const { camera, controls } = this.host;
    sampleCameraCue(
      this.cue,
      this.player?.time ?? 0,
      camera,
      camera.aspect,
      this.scratch,
      this.rotation,
    );
    camera.updateProjectionMatrix();
    const distance = T.MathUtils.clamp(camera.position.length(), 0.5, 10);
    controls.target
      .copy(camera.position)
      .addScaledVector(camera.getWorldDirection(this.scratch), distance);
  }
  toggle() {
    const p = this.player;
    if (!p) return;
    if (p.paused && p.time >= p.duration) p.seek(0);
    p.paused = !p.paused;
    this.redraw();
  }
  seek(t: number) {
    this.player?.seek(t);
    this.sceneTime = this.player?.time ?? 0;
    this.host.environment?.sample(this.sceneTime);
    this.applyCamera();
    this.redraw();
  }
  speed(value: number) {
    this.rate = value;
    if (this.player) this.player.speed = value;
    this.redraw();
  }
  private tick = (dt: number) => {
    const p = this.player;
    if (!p) return;
    if (!p.paused) {
      const step = p.loop ? dt * p.speed : Math.min(dt * p.speed, p.duration - p.time);
      this.model.advanceEffects(step);
      this.sceneTime += step;
      p.tick(dt);
      this.elapsed += dt;
      if (this.elapsed >= 0.08 || p.paused) {
        this.elapsed = 0;
        this.redraw();
      }
    }
    this.applyCamera();
    this.host.environment?.sample(this.sceneTime);
  };
  dispose() {
    this.request++;
    if (this.host.frame === this.tick) this.host.frame = undefined;
    this.host.controls.removeEventListener('start', this.takeCamera);
    this.canvas?.removeEventListener('wheel', this.takeCamera, true);
    this.player?.dispose();
  }
}
