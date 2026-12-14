import { createInstance } from 'i18next';
import { expect, it } from 'vitest';
import en from '../../i18n/locales/en.json';
import zh from '../../i18n/locales/zh-CN.json';
import type { CatalogClip } from '../../rpc/schema';
import { groupBehaviors, segments } from './behaviors';
import { captioner } from './captions';

const i18n = createInstance();
await i18n.init({
  lng: 'zh-CN',
  fallbackLng: false,
  resources: { 'zh-CN': { translation: zh }, en: { translation: en } },
});
const describe = captioner(i18n.getFixedT('zh-CN'));
const english = captioner(i18n.getFixedT('en'));

function clip(name: string): CatalogClip {
  return {
    name,
    file: name + '.glb',
    duration: 1.25,
    source: 'dialog',
    loop: name.endsWith('_loop'),
  };
}

it('uses a localized, searchable sentence for a named gesture', () => {
  const nod = clip('A_actor_bot_dialog_virtual_single_idle_nod');
  expect(describe(nod)).toEqual({ basis: 'name', caption: expect.stringContaining('点头回应') });
  expect(english(nod).caption).toContain('Nod');
  expect(describe(clip('dialog_idle_shake')).caption).toContain('婉拒');
  expect(Object.keys(zh.captions.lines).sort()).toEqual(Object.keys(en.captions.lines).sort());
});

it('describes the whole behavior and each part of a numbered variant separately', () => {
  const clips = ['start', 'loop', 'end'].map((p) =>
    clip('A_actor_bot_dialog_virtual_state_think1_' + p),
  );
  const groups = groupBehaviors(clips);
  const parts = segments(groups);
  expect(describe(groups[0]).caption).toBe(zh.captions.lines.think);
  expect(parts.map((p) => describe(p).caption)).toEqual([
    zh.captions.lines.think_start,
    zh.captions.lines.think_loop,
    zh.captions.lines.think_end,
  ]);
  expect(parts.map(describe)).toEqual(clips.map(describe));
});

it('keeps direction, angle, and specific movement variants', () => {
  expect(describe(clip('idle_turn_l_90')).caption).toContain('向左转身 90');
  expect(describe(clip('customized_single_idle_turn_r_180')).caption).toContain('向右转身 180');
  expect(describe(clip('walk_loop_wading')).caption).toContain('涉水');
  expect(describe(clip('run_stop_l')).caption).toContain('停下');
});

it('only reports shot data for a numbered scene', () => {
  const shot = clip('01_f_cs_e11m5_1_sc015');
  expect(describe(shot)).toEqual({
    basis: 'metadata',
    caption: '剧情 E11M5_1 的第 15 镜，时长 1.25 秒。',
  });
  expect(english(shot).caption).toContain('Shot 15');
});

it('does not infer poses from a substring, a prototype key or a missing name', () => {
  for (const key of ['not_a_wave', 'constructor', '']) {
    expect(describe(clip(key))).toEqual({
      basis: 'metadata',
      caption: expect.stringContaining('1.25 秒'),
    });
  }
  const group = groupBehaviors(['start', 'loop', 'end'].map((p) => clip('unclear_' + p)));
  expect(describe(group[0]).caption).toContain('中段每轮');
  expect(describe(group[0].body).caption).toContain('动作每轮');
});
