import * as T from 'three';
import type { StageHost } from '../EffScene';
import { openAsset } from '../stage/assets';
import { buildAtrium } from '../stage/atrium';
import { FootContacts } from './contact';
import { buildWorld } from '../stage/world';
import { loadStudioStage } from '../studioStage';

export type SetChoice = 'plain' | 'studio' | 'day' | 'night' | 'gallery' | File;
export interface EnvironmentAsset {
  root: T.Object3D;
  sample?: (seconds: number, effects: boolean) => void;
  dispose: () => void;
}

export async function createEnvironment(choice: SetChoice): Promise<EnvironmentAsset | undefined> {
  if (choice === 'plain') return;
  if (choice === 'gallery') return buildAtrium();
  if (choice === 'studio') {
    const studio = await loadStudioStage();
    if (!studio) throw new Error('Studio stage unavailable');
    studio.configure(true, true, true);
    return { root: studio.model, dispose: studio.dispose };
  }
  if (typeof choice === 'string') {
    const world = buildWorld(new T.Group(), choice);
    return {
      root: world.root,
      sample: (time, fx) => world.update(time, false, fx),
      dispose: world.dispose,
    };
  }
  const set = await openAsset(choice, 'set');
  return {
    root: set.root,
    sample: (time) => {
      if (set.duration > 0) set.sample(time % set.duration);
    },
    dispose: set.dispose,
  };
}

/** One fixed set per viewer. Changing the set never resets the actor, clock or camera. */
export class CatalogEnvironment {
  private request = 0;
  private asset?: EnvironmentAsset;
  private origin = new T.Vector3();
  choice: SetChoice = 'plain';
  pending?: SetChoice;
  effects = true;
  contact = true;
  aperture = 0;
  get blur() {
    return this.asset ? this.aperture : 0;
  }
  private contacts = new FootContacts();
  height = 0;
  yaw = 0;
  scale = 1;
  time = 0;

  constructor(
    private host: StageHost,
    private load = createEnvironment,
  ) {
    host.environment = this;
  }

  center() {
    const bounds = this.host.catalogLighting?.actorBounds;
    if (bounds && !bounds.isEmpty()) {
      bounds.getCenter(this.origin);
      this.origin.y = bounds.min.y;
    }
    this.place();
  }

  place() {
    if (!this.asset) return;
    const root = this.asset.root;
    root.position.copy(this.origin);
    root.position.y += this.height;
    root.rotation.y = T.MathUtils.degToRad(this.yaw);
    root.scale.setScalar(this.scale);
  }

  sample(time: number) {
    this.time = time;
    if (this.asset && this.contact && this.host.catalogLighting) {
      if (!this.contacts.root.parent) this.host.scene.add(this.contacts.root);
      this.contacts.sample(this.host.catalogLighting.actors, this.origin.y + this.height);
    } else this.contacts.root.removeFromParent();
    this.asset?.sample?.(time, this.effects);
  }

  async change(choice: SetChoice) {
    const request = ++this.request;
    this.pending = choice;
    try {
      const next = await this.load(choice);
      if (request !== this.request) {
        next?.dispose();
        return;
      }
      this.asset?.dispose();
      this.asset = next;
      this.choice = choice;
      this.height = this.yaw = 0;
      this.scale = 1;
      if (!next) this.contacts.root.removeFromParent();
      if (next) {
        this.host.scene.add(next.root);
        this.center();
        this.sample(this.time);
      }
    } catch (error) {
      if (request === this.request) throw error;
    } finally {
      if (request === this.request) this.pending = undefined;
    }
  }

  dispose() {
    this.request++;
    this.asset?.dispose();
    this.contacts.dispose();
    this.asset = undefined;
    if (this.host.environment === this) this.host.environment = undefined;
  }
}
