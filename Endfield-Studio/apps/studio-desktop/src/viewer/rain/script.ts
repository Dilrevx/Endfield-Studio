// Story time only moves in the active take. Auditioning has its own clock.
export const actions = ['cold', 'invite', 'shy', 'hug', 'warm', 'listen', 'dance', 'out'] as const;
export type Action = (typeof actions)[number];
export type Beat = { action: Action; speed: number; seed: number };
type Take = { beats: readonly Beat[]; index: number; elapsed: number; offset: number };
const seconds: Record<Action, number> = {
  cold: 4.4,
  invite: 4.2,
  shy: 3.6,
  hug: 4.8,
  warm: 7,
  listen: 6,
  dance: 8,
  out: 7,
};
export const presetKey = 'studio.rain.opening.v1';
export function beat(action: Action, speed = 1, seed = 0): Beat {
  return { action, speed, seed };
}
export function opening() {
  return (['cold', 'invite', 'shy', 'hug', 'warm'] as const).map((a) => beat(a));
}
export function branch(action: Action): Beat[] {
  if (action === 'shy') return [beat('shy'), beat('hug'), beat('warm')];
  if (action === 'hug') return [beat('hug'), beat('warm')];
  if (action === 'dance') return [beat('dance'), beat('listen')];
  return [beat(action)];
}

const meanings: [Action, RegExp][] = [
  ['shy', /害羞|羞涩|扭捏|腼腆|脸红|不好意思|犹豫|羞怯|羞答答|低下?头|\b(?:shy|blush|bashful)\b/iu],
  [
    'hug',
    /抱|相拥|拥在|搂|相互依靠|靠[过近拢紧上在一]|凑[近过]|挤在|贴[紧贴在近一]|依偎|挨[近紧在]|取暖|暖和|\b(?:hug|cuddle|embrace|snuggle|closer)\b/iu,
  ],
  ['warm', /蹭|再紧一点|再紧点|窝在|\bnuzzle\b|\bwarm\b/iu],
  [
    'dance',
    /跳[^，,。！？]{0,12}舞|舞蹈|舞步|摇摆|华尔兹|转[个圈一]|踢踏|蹦迪|跳一段|\b(?:danc(?:e|ing)|waltz|twirl|sway)\b/iu,
  ],
  [
    'out',
    /出去|外面|散步|逛|溜达|出门|出发|走吧|一起走|走出去|撑[起开着把一]*伞|打伞|回家|\b(?:walk|outside|out|umbrella|stroll)\b/iu,
  ],
  ['invite', /邀请|伸手|张开|招手|挥手|\b(?:invite|wave|offer)\b/iu],
  [
    'listen',
    /听雨|听[一听下着]*雨声|安静|静静|分开|松开|放开|站[一着]|停下|歇会|看雨|等雨|\b(?:listen|rest|quiet|apart|release)\b/iu,
  ],
  ['cold', /下雨|躲雨|避雨|雨天|寒风|冷|发抖|哆嗦|打颤|\b(?:cold|chilly|shiver|shelter)\b/iu],
];
export type ParseResult = {
  beats: Beat[];
  error?: 'unknown' | 'tooLong' | 'invalid';
  part?: string;
};
const failure = (error: ParseResult['error'], part = ''): ParseResult => ({
  beats: [],
  error,
  part,
});
export function parseScript(input: string): ParseResult {
  const text = input.trim().toLowerCase();
  if (!text) return failure('unknown');
  if (text.length > 360) return failure('tooLong');
  if (text.startsWith('[')) {
    try {
      const keys: unknown = JSON.parse(text);
      if (!Array.isArray(keys) || !keys.length || !keys.every((k) => actions.includes(k)))
        return failure('invalid');
      if (keys.length > 12) return failure('tooLong');
      return { beats: keys.map((k) => beat(k)) };
    } catch {
      return failure('invalid');
    }
  }
  const beats: Beat[] = [];
  // Reject unsupported clauses atomically, especially negation. Never extract "hug" from "don't hug".
  for (const raw of text.split(
    /(?:然后|接着|最后|之后|再(?=让|一起|和|去|跳|出|靠|抱|听|躲|散|害羞|慢慢)|\bthen\b|[→，,。；;！!\n])/u,
  )) {
    const part = raw.trim();
    if (!part) continue;
    if (/别|不[要许想再能会抱跳去出靠]|禁止|\b(?:no|never|not|don't|stop)\b/.test(part)) {
      if (
        /^(?:先|让她们|她们)?(?:不要|别|不再|不想|不)(?:抱|贴|靠|搂)[在着了紧近一起抱]*$/.test(
          part,
        ) ||
        /^(?:don't hug|stop hugging)$/.test(part)
      ) {
        beats.push(beat('listen'));
        continue;
      }
      return failure('unknown', part);
    }
    const hits = meanings
      .flatMap(([action, re]) => {
        const match = re.exec(part);
        return match ? [{ action, index: match.index }] : [];
      })
      .sort((a, b) => a.index - b.index);
    if (!hits.length) return failure('unknown', part);
    const speed = /慢|轻轻|温柔|slow|gently/.test(part)
      ? 0.72
      : /快|活泼|欢快|fast|quick/.test(part)
        ? 1.28
        : 1;
    const seed = Array.from(part).reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 0);
    for (const { action } of hits) {
      if (action === 'cold' && beats.at(-1)?.action === 'cold') continue;
      beats.push(beat(action, speed, action === 'dance' ? seed : 0));
    }
  }
  if (!beats.length) return failure('unknown');
  return beats.length > 12 ? failure('tooLong') : { beats };
}

const take = (beats: readonly Beat[], offset = 0): Take => ({
  beats,
  offset,
  index: 0,
  elapsed: 0,
});
export function current(take: Take) {
  return take.beats[take.index];
}

export class Rehearsal {
  live: Take;
  preview?: Take;
  private past: Take[] = [];
  paused = false;
  constructor(beats = opening()) {
    this.live = take(beats);
  }
  get active() {
    return this.preview ?? this.live;
  }
  get canUndo() {
    return this.past.length > 0 || this.live.index > 0;
  }
  audition(action?: Action) {
    this.preview = action ? take([beat(action)], this.live.offset) : undefined;
  }
  play(beats: Beat[], offset = this.live.offset) {
    if (!beats.length) return;
    this.past.push(this.live);
    if (this.past.length > 32) this.past.shift();
    const p = this.preview;
    const usePreview = p && current(p).action === beats[0].action;
    this.live = take(beats, offset);
    if (usePreview) this.live.elapsed = Math.min(p.elapsed, seconds[beats[0].action] * 0.7);
    this.preview = undefined;
    this.paused = false;
  }
  undo() {
    this.preview = undefined;
    const last = this.past.pop();
    if (last) {
      this.live = last;
      this.paused = true;
    } else if (this.live.index > 0) {
      this.live.index--;
      this.live.elapsed = 0;
      this.paused = true;
    }
  }
  tick(dt: number) {
    if (!this.preview && this.paused) return false;
    const s = this.active;
    const index = s.index;
    // Carry the remaining wall time across cues, each of which can have a different tempo.
    while (s.index < s.beats.length - 1) {
      const b = current(s);
      const remaining = (seconds[b.action] - s.elapsed) / b.speed;
      if (dt < remaining) break;
      dt -= remaining;
      s.index++;
      s.elapsed = 0;
    }
    s.elapsed += dt * current(s).speed;
    return index !== s.index;
  }
}
