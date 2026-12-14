import type { TFunction } from 'i18next';
import type { CatalogClip } from '../../rpc/schema';
import { actionName, type Behavior } from './behaviors';

export interface ActionDescription {
  caption: string;
  basis: 'name' | 'metadata';
}

// Match whole names or explicit variant families. A word buried inside an
// unrelated file name is not enough evidence to describe the pose.
const variants: [RegExp, string][] = [
  [/^idle_loop_hurt$/, 'hurt'],
  [/^idle_loop_hurt_additive_pose$/, 'hurt_add'],
  [/^chesthugging\d*_talk$/, 'chesthugging_talk'],
  [/^chesthugging\d+_derived_tail$/, 'chesthugging_tail'],
  [/^akimbo\d+_talk(start)?$/, 'akimbo_talk'],
  [/^sit\d+pose$/, 'sit'],
  [/^sit_derived_think$/, 'sit_think'],
  [/^think\d+_derived_cough$/, 'cough'],
  [/^agonyholdwallthenseeghosts$/, 'wall'],
  [/^riseandfighttotheend$/, 'rise'],
  [/^holdhand$/, 'hand'],
  [/^castspell\d*(_hide)?$/, 'spell'],
  [/^battle_air$/, 'air'],
  [/^battle_walk_loop_/, 'walk'],
  [/^battle_walk_switch_/, 'walkingTurn'],
  [/^(readyfight|idle_to_battle)$/, 'idle_to_battle'],
  [/^zipline_startup_/, 'zipline_startup'],
  [/^(sprint_dash|dash_sp)/, 'dash'],
  [/^idle_avoid_[fblr]$/, 'avoid'],
  [/^(idle|walk|run|sprint)_bump_/, 'bump'],
  [/^(idle|walk|run|sprint)_jump_land_heavy_/, 'heavy'],
  [/^(idle|walk|run|sprint)_jump_land_/, 'land'],
  [/^(idle|walk|run|sprint)_jump_start_/, 'jump'],
  [/^fall_loop_[lr]$/, 'fall'],
  [/^(walk|run|sprint)_stepon_u_/, 'stepup'],
  [/^(walk|run|sprint)_stepon_d_/, 'stepdown'],
  [/^(walk|run|sprint)_pivot_/, 'pivot'],
  [/^(walk|run)_loop_wading$/, 'wade'],
  [/^walk_quickstop_/, 'walk_quickstop'],
  [/^run_to_walk_/, 'run_to_walk'],
  [/^sprint_to_run_/, 'sprint_to_run'],
  [/^ui_overview_start_/, 'ui_entry'],
  [/^ui_overview_(\w+_)?loop_/, 'ui_idle'],
  [/^ui_\w+_to_\w+_\d+$/, 'ui_transition'],
  [/^uiteam_idle_/, 'ui_team'],
  [/^battle_(hit|blown)(_|$)/, 'reaction'],
  [/^battle_stun$/, 'stun'],
  [/^battle_(normal_)?dodge_/, 'dodge'],
];

function concept(name: string) {
  const key = name.replace(
    /^(customized_(virtual_)?(single_|state_)|interact_|ui_(?=relax|idle_to_relax))/,
    '',
  );
  const variant = variants.find(([pattern]) => pattern.test(key));
  if (variant) return variant[1];
  const motion = /^(walk|run|sprint)_(start|stop|loop)_/.exec(key);
  if (motion) return motion[2] === 'loop' ? motion[1] : motion[1] + '_' + motion[2];
  // A few terminal numbers indicate semantic choices, e.g. the turn angle.
  return key.replace(/_?\d+$/, '');
}

/** Captions are generated locally from the current index, without loading or
 * rendering clips. Retain the evidence type for consumers of the action list. */
export function captioner(t: TFunction) {
  const lines = t('captions.lines', { returnObjects: true }) as Record<string, string>;

  const named = (caption: string): ActionDescription => ({ caption, basis: 'name' });
  const metadata = (caption: string): ActionDescription => ({ caption, basis: 'metadata' });
  return (entry: CatalogClip | Behavior): ActionDescription => {
    const item = 'body' in entry ? entry : undefined;
    const clip = 'body' in entry ? entry.body : entry;
    const name = actionName(item?.name ?? clip.name).replace(/ \(\d+\)$/, '');
    const time = clip.duration.toFixed(2).replace(/0$/, '');
    const shot = /^(?:\d+_)?(?:[fm]_)?cs_([a-z0-9_]+)_sc(\d+)(?:_\d+)?$/.exec(name);
    if (shot)
      return metadata(
        t('captions.shot', { scene: shot[1].toUpperCase(), shot: Number(shot[2]), time }),
      );
    const turn = /^(?:customized_single_)?idle_turn_([lr])_(90|180)$/.exec(name);
    if (turn)
      return named(
        t(turn[1] === 'l' ? 'captions.turnLeft' : 'captions.turnRight', { angle: turn[2] }),
      );
    const phase = /_(start|loop|end)$/.exec(name);
    const key = concept(phase ? name.slice(0, phase.index) : name);
    if (phase && Object.hasOwn(lines, key + phase[0])) return named(lines[key + phase[0]]);
    if (Object.hasOwn(lines, key)) return named(lines[key]);
    if (item?.start && item.end) return metadata(t('captions.trio', { time }));
    return metadata(t(clip.loop ? 'captions.cycle' : 'captions.single', { time }));
  };
}
