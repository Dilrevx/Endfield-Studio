import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { call } from '../../rpc/client';
import type { CatalogClip } from '../../rpc/schema';
import type { CutsceneController } from '../../viewer/cutscene/controller';
import type { CatalogPerformance } from '../../viewer/cutscene/performance';
import {
  compose,
  groupBehaviors,
  segments,
  restoreChoices,
  sceneBehaviors,
  type Behavior,
  type Choice,
  type SavedSequence,
} from '../../viewer/cutscene/behaviors';
import { captioner } from '../../viewer/cutscene/captions';
import { PlayIcon } from '../../components/Icons';
import './actions.css';

// Drafts live only as long as the loaded model. Switching slots or tabs
// restores the queue, while named sequences survive closing the application.
type Draft = { choices: Choice[]; freeze: boolean; loop: boolean };
const drafts = new WeakMap<object, Draft>();
type Source = {
  catalog: CatalogClip[];
  local?: Behavior[];
  model: string;
  playback?: CatalogPerformance;
  story?: CutsceneController;
  index?: number;
};
function stored(key: string): SavedSequence[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(stored)
      ? stored.filter((s) => s && typeof s.name === 'string' && Array.isArray(s.choices))
      : [];
  } catch {
    return [];
  }
}

export function ActionComposer({ catalog, local, model, playback, story, index }: Source) {
  const { t } = useTranslation();
  const all = useMemo(() => {
    const grouped = groupBehaviors(catalog);
    return [...(local ?? []), ...grouped, ...segments(grouped)];
  }, [catalog, local]);
  const items = useMemo(() => new Map(all.map((item) => [item.key, item])), [all]);
  const key = 'studio.actionSets.v1.' + model;
  const [saved, setSaved] = useState(() => stored(key));
  const slot = story?.slots.get(index!);
  const owner = slot?.active ?? playback;
  const draft = owner && drafts.get(owner);
  const [choices, setChoices] = useState<Choice[]>(() => draft?.choices ?? []);
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Behavior['kind'] | 'all'>(local?.length ? 'scene' : 'dialog');
  const [freeze, setFreeze] = useState(() => draft?.freeze ?? false);
  const [loop, setLoop] = useState(() => draft?.loop ?? false);
  const currentLoop = playback?.sequence ? playback.player?.loop : undefined;
  useEffect(() => {
    if (currentLoop !== undefined) setLoop(currentLoop);
  }, [currentLoop]);
  useEffect(() => {
    if (owner) drafts.set(owner, { choices, freeze, loop });
  }, [owner, choices, freeze, loop]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState('');
  const [confirm, setConfirm] = useState(false);
  const live = slot?.active?.insertion;
  const pending = story ? slot?.pending : !!playback?.pending;
  const active = live?.sequence ?? playback?.sequence;
  const currentPart = live?.partIndex ?? playback?.player?.partIndex ?? 0;
  const activeFile = active?.parts[currentPart]?.file;
  const activeStep = active?.steps[currentPart];

  const input = query.trim().toLowerCase().replaceAll('_', ' ');
  const labels = useMemo(() => {
    const result = new Map<string, string>();
    for (const item of all) {
      const phase = item.kind === 'parts' ? /_(start|loop|end)$/.exec(item.name) : null;
      const name = phase ? item.name.slice(0, phase.index) : item.name;
      const text = t('actions.names.' + name, { defaultValue: name.replaceAll('_', ' ') });
      result.set(item.key, phase ? text + ' · ' + t('actions.phase.' + phase[1]) : text);
    }
    return result;
  }, [all, t]);
  const descriptions = useMemo(() => {
    const describe = captioner(t);
    return new Map(all.map((item) => [item.key, describe(item)]));
  }, [all, t]);
  const label = (a: Behavior) => labels.get(a.key) ?? a.name;
  const groups = (['scene', 'dialog', 'other', 'parts'] as const).filter((g) =>
    all.some((a) => a.kind === g),
  );
  const group = kind === 'all' || groups.includes(kind) ? kind : (groups[0] ?? 'all');
  const [limit, setLimit] = useState(50);
  const filtered = useMemo(
    () =>
      all.filter(
        (a) =>
          (group === 'all' || a.kind === group) &&
          [labels.get(a.key), a.body.name, a.body.source, descriptions.get(a.key)?.caption]
            .join(' ')
            .toLowerCase()
            .replaceAll('_', ' ')
            .includes(input),
      ),
    [group, all, input, labels, descriptions],
  );
  const resolved = restoreChoices(choices, items);
  const current = useMemo(() => {
    const steps = restoreChoices(choices, items);
    return steps ? compose(items, steps, loop) : undefined;
  }, [items, choices, loop]);
  const end = current?.parts.at(-1);
  const update = (next: Choice[]) => {
    setChoices(next);
    setError('');
    setSelected('');
    setConfirm(false);
  };
  const move = (i: number, by: number) => {
    const next = [...choices];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    update(next);
  };
  const persist = (next: SavedSequence[]) => {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setSaved(next);
      setError('');
      return true;
    } catch {
      setError(t('actions.storageError'));
      return false;
    }
  };
  const save = () => {
    if (!resolved || !name.trim()) return;
    if (saved.some((s) => s.name === name.trim())) {
      setError(t('actions.duplicate'));
      return;
    }
    if (persist([...saved, { name: name.trim(), choices: resolved }])) {
      setSelected(name.trim());
      setName('');
      setSaving(false);
    }
  };
  const run = (steps: Choice[]) => {
    const list = restoreChoices(steps, items);
    if (!list) return;
    const sequence = compose(items, list, loop);
    const title = list.map((c) => label(items.get(c.key)!)).join(' → ');
    setError('');
    const request = story
      ? story.insert(index!, sequence, freeze, title)
      : playback?.select('#sequence', sequence, title);
    void request?.catch(() => setError(t('actions.failed')));
  };
  const highlight =
    current &&
    active &&
    current.parts.length === active.parts.length &&
    current.parts.every(
      (p, i) => p.file === active.parts[i].file && current.steps[i] === active.steps[i],
    );
  return (
    <section className="ac-composer">
      <div className="ac-heading">
        <strong>{t('actions.queue')}</strong>
        <small>{end ? (end.at + end.length).toFixed(1) + ' s' : ''}</small>
        <span className="cs-grow" />
        {choices.length > 0 && <button onClick={() => update([])}>{t('actions.clear')}</button>}
      </div>
      {!!saved.length && (
        <div className="ac-row">
          <select
            aria-label={t('actions.saved')}
            value={selected}
            onChange={(e) => {
              const savedItem = saved.find((s) => s.name === e.target.value);
              if (!savedItem) {
                setSelected('');
                setConfirm(false);
                return;
              }
              const restored = restoreChoices(savedItem.choices, items);
              if (restored) update(restored);
              else setError(t('actions.unavailable'));
              setSelected(savedItem.name);
              setConfirm(false);
            }}
          >
            <option value="">{t('actions.saved')}</option>
            {saved.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
          {selected && (
            <button
              onClick={() => {
                if (!confirm) {
                  setConfirm(true);
                  return;
                }
                if (persist(saved.filter((s) => s.name !== selected))) {
                  setSelected('');
                  setConfirm(false);
                }
              }}
            >
              {t(confirm ? 'actions.confirm' : 'actions.delete')}
            </button>
          )}
        </div>
      )}
      {choices.length > 0 && !resolved ? (
        <small>{t('actions.unavailable')}</small>
      ) : !choices.length ? (
        <small className="ac-tip">{t('actions.hint')}</small>
      ) : (
        <div className="ac-queue">
          {choices.map(({ key, count }, i) => {
            const item = items.get(key);
            if (!item) return null;
            const text = label(item);
            return (
              <div className="ac-item" key={i} data-on={highlight && activeStep === i}>
                <small>{i + 1}</small>
                <span title={descriptions.get(key)?.caption}>{text}</span>
                <select
                  title={t(item.start || item.end ? 'actions.middle' : 'actions.repeats')}
                  aria-label={text + ' ' + t('actions.repeats')}
                  value={count}
                  onChange={(e) =>
                    update(
                      choices.map((c, j) => (i === j ? { key, count: Number(e.target.value) } : c)),
                    )
                  }
                >
                  {Array.from({ length: 8 }, (_, n) => (
                    <option key={n} value={n + 1}>
                      ×{n + 1}
                    </option>
                  ))}
                </select>
                <button
                  title={t('actions.up')}
                  aria-label={t('actions.up') + ' ' + text}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                >
                  ↑
                </button>
                <button
                  title={t('actions.down')}
                  aria-label={t('actions.down') + ' ' + text}
                  disabled={i === choices.length - 1}
                  onClick={() => move(i, 1)}
                >
                  ↓
                </button>
                <button
                  title={t('actions.remove')}
                  aria-label={t('actions.remove') + ' ' + text}
                  onClick={() => update(choices.filter((_, j) => i !== j))}
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}
      {choices.some((c) => items.get(c.key)?.start || items.get(c.key)?.end) && (
        <small>{t('actions.middle')}</small>
      )}
      <div className="ac-row ac-settings">
        {story && (
          <label>
            <input type="checkbox" checked={freeze} onChange={(e) => setFreeze(e.target.checked)} />
            {t('actions.freeze')}
          </label>
        )}
        <label>
          <input
            type="checkbox"
            checked={loop}
            onChange={(e) => {
              const next = e.target.checked;
              setLoop(next);
              if (live) live.sequence.loop = next;
              if (playback?.sequence && playback.player) playback.player.loop = next;
            }}
          />
          {t('actions.loop')}
        </label>
        <span className="cs-grow" />
        <button disabled={!resolved} onClick={() => setSaving(!saving)}>
          {t(saving ? 'actions.cancel' : 'actions.save')}
        </button>
      </div>
      {saving && (
        <form
          className="ac-row"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <input
            aria-label={t('actions.name')}
            placeholder={t('actions.name')}
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" disabled={!name.trim() || !resolved}>
            {t('actions.save')}
          </button>
        </form>
      )}
      <button
        className="cs-primary"
        disabled={pending || !resolved || !(slot?.active || playback)}
        onClick={() => run(choices)}
      >
        <PlayIcon />
        {t(pending ? 'browser.loadingClip' : story ? 'actions.insert' : 'actions.play')}
      </button>
      {error && <small role="alert">{error}</small>}
      <div className="ac-search">
        <select
          aria-label={t('actions.filter')}
          value={group}
          onChange={(e) => setKind(e.target.value as typeof group)}
        >
          {[...groups, 'all'].map((g) => (
            <option key={g} value={g}>
              {t('actions.' + g)}
            </option>
          ))}
        </select>
        <input
          type="search"
          placeholder={t('captions.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="ac-library" key={group + input}>
        {!filtered.length && <small>{t('browser.none')}</small>}
        {filtered.slice(0, limit).map((item) => {
          const description = descriptions.get(item.key)!;
          const text = label(item),
            duration = item.body.duration + (item.start?.duration ?? 0) + (item.end?.duration ?? 0);
          return (
            <div className="ac-row" key={item.key}>
              <button
                className="ac-try"
                title={item.body.name}
                aria-description={description.caption}
                aria-label={t('actions.try') + ' ' + text}
                aria-pressed={
                  !!activeFile &&
                  [item.body.file, item.start?.file, item.end?.file].includes(activeFile)
                }
                onClick={() => run([{ key: item.key, count: 1 }])}
              >
                <span className="ac-name">{text}</span>
                <small>
                  {item.start && item.end ? t('actions.three') + ' · ' : ''}
                  {duration.toFixed(1)} s
                </small>
                <small
                  className="motion-caption"
                  title={t(description.basis === 'name' ? 'captions.derived' : 'captions.info')}
                >
                  {description.caption}
                </small>
              </button>
              <button
                className="ac-add"
                title={t('actions.add')}
                aria-label={t('actions.add') + ' ' + text}
                disabled={choices.length >= 32}
                onClick={() => update([...choices, { key: item.key, count: 1 }])}
              >
                +
              </button>
            </div>
          );
        })}
        {filtered.length > limit && (
          <button onClick={() => setLimit(limit + 50)}>
            {t('actions.more')} · {filtered.length - limit}
          </button>
        )}
      </div>
    </section>
  );
}

export function StoryActions({ story, index }: { story: CutsceneController; index: number }) {
  const { t } = useTranslation();
  const [open, toggle] = useState(false);
  const [clips, setClips] = useState<CatalogClip[]>([]);
  const [status, setStatus] = useState('');
  const slot = story.slots.get(index)!;
  const role = story.timeline.roles.find((r) => r.actor.index === index)!;
  const local = useMemo(() => sceneBehaviors(role, story.clips), [role, story]);
  const { character, model } = role.actor;
  const run = slot.active?.insertion;
  const replacement = !!slot.replacement;
  useEffect(() => {
    if (!open || replacement || clips.length) return;
    let active = true;
    setStatus('browser.loadingClip');
    void call('viewer.characters')
      .then(async (roster) => {
        if (!active) return;
        if (
          !('characters' in roster) ||
          !roster.characters.some((c) => c.id === character && c.model === model)
        ) {
          setStatus('actions.localOnly');
          return;
        }
        const r = await call('viewer.characters', { character });
        if (active && 'clips' in r) {
          setClips(r.clips);
          setStatus('');
        }
      })
      .catch(() => {
        if (active) setStatus('actions.localOnly');
      });
    return () => {
      active = false;
    };
  }, [open, character, model, replacement, clips.length]);
  return (
    <section className="ac-story">
      <button
        aria-label={t('actions.take')}
        aria-expanded={open}
        aria-pressed={open}
        onClick={() => toggle(!open)}
      >
        {t('actions.take')}
        <span className="cs-grow" />
        {open ? '−' : '+'}
      </button>
      {(run || slot.pending) && (
        <div className="ac-live">
          <strong>{slot.pending ? t('browser.loadingClip') : run?.title}</strong>
          {run && (
            <>
              <input
                type="range"
                aria-label={t('actions.scrub')}
                min="0"
                max={run.duration}
                value={run.time}
                step=".01"
                disabled={run.returning}
                onChange={(e) => story.seekInsertion(index, e.target.valueAsNumber)}
              />
              <small>
                {t(
                  run.returning
                    ? 'actions.returning'
                    : story.frozen
                      ? 'actions.frozen'
                      : 'actions.moving',
                )}{' '}
                · {run.time.toFixed(1)} / {run.duration.toFixed(1)} s
              </small>
            </>
          )}
          <button onClick={() => story.releaseInsertion(index)}>{t('actions.return')}</button>
        </div>
      )}
      {open && (
        <>
          <small>{t('actions.storyHint')}</small>
          {(replacement || status) && (
            <small>{t(replacement ? 'actions.localOnly' : status)}</small>
          )}
          <ActionComposer
            key={slot.active?.root.uuid}
            story={story}
            index={index}
            model={model}
            catalog={replacement ? [] : clips}
            local={local}
          />
        </>
      )}
    </section>
  );
}
