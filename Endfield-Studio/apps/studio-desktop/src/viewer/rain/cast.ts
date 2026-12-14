import type { AnimationClip } from 'three';
import { call } from '../../rpc/client';
import { type Binding, readModel, readMotion } from '../cutscene/binding';
import { CatalogLighting } from '../cutscene/catalogLighting';

export const roles = [
  { character: 'chr_0032_lizhiyan', idle: 'A_actor_lizhiyan_dialog_state_idle_loop' },
  { character: 'chr_0036_jsspsi', idle: 'A_actor_jsspsi_ui_overview_loop_01' },
] as const;

export type Performer = { binding: Binding; idle?: AnimationClip };
export type CastSource = (role: (typeof roles)[number], light: CatalogLighting) => Promise<Performer>;

async function fromStudio(): Promise<CastSource> {
  const roster = await call('viewer.characters');
  if (!('characters' in roster)) throw Error('No character catalog');
  return async ({ character, idle }, light) => {
    const actor = roster.characters.find((entry) => entry.id === character);
    if (!actor) throw Error('Missing actor ' + character);
    // Look up names in the installed catalog. Hashes can change with each update.
    const motion = call('viewer.characters', { character }).then((index) => {
      if (!('clips' in index)) return;
      const entry = index.clips.find((clip) => clip.name === idle);
      if (entry) return readMotion(entry.file);
    });
    const [binding, clip] = await Promise.all([
      readModel({ ...actor, character }, light),
      motion.catch(() => undefined),
    ]);
    return { binding, idle: clip };
  };
}

export function joint(binding: Binding, key: string) {
  const name = 'Bip001' + (key ? '_' + key : '');
  const bone = binding.root.getObjectByName(name);
  if (!bone) throw Error('Missing joint ' + name + ' in ' + binding.label);
  return bone;
}

function validate({ binding }: Performer) {
  for (const key of ['', 'Spine', 'Spine2', 'Head']) joint(binding, key);
  for (const side of ['L_', 'R_'])
    for (const key of ['UpperArm', 'Forearm', 'Hand', 'Thigh', 'Calf', 'Foot'])
      joint(binding, side + key);
}

// A cast is an atomic unit. A partial failure or a late completion after exit
// must also release the other actor's textures, skeleton and shadow registration.
export async function loadRainCast(customSource?: CastSource) {
  const source = customSource ?? (await fromStudio());
  const light = new CatalogLighting(roles[0].character);
  const results = await Promise.allSettled(roles.map((role) => source(role, light)));
  const actors = results.flatMap((r) => r.status === 'fulfilled' ? [r.value] : []);
  const dispose = () => actors.forEach(({ binding }) => binding.dispose());
  try {
    for (const result of results) {
      if (result.status === 'rejected') throw result.reason;
      validate(result.value);
    }
    return { actors, light, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

export type RainCast = Awaited<ReturnType<typeof loadRainCast>>;
