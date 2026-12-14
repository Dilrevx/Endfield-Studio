import { useEffect, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CameraIcon,
  CloseIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  SaveIcon,
  ChevronRightIcon,
} from '../../components/Icons';
import {
  Rehearsal,
  opening,
  current,
  branch,
  actions,
  parseScript,
  presetKey,
  type Action,
  type Beat,
} from '../../viewer/rain/script';
import { EffScene, type EffSceneHandle, type StageHost } from '../../viewer/EffScene';
import { loadRainCast, type CastSource } from '../../viewer/rain/cast';
import { attachRain } from '../../viewer/rain/render';
import { rainSound } from '../../viewer/rain/audio';
import type { Drag } from '../../viewer/rain/plush';
import './rain.css';

const empty: never[] = [];

function readOpening() {
  try {
    const raw = localStorage.getItem(presetKey);
    if (raw && !parseScript(raw).error) return raw;
  } catch {
    /* session only */
  }
  return '';
}
const choices = ['hug', 'shy', 'dance'] as const;
const icons = {
  sound:
    'M4 13a8 8 0 1 1 16 0M4 13v5a2 2 0 0 0 2 2h2v-8H6a2 2 0 0 0-2 2m16-1v5a2 2 0 0 1-2 2h-2v-8h2a2 2 0 0 1 2 2',
  edit: 'M3 6h7m4 0h7M3 12h13m4 0h1M3 18h2m4 0h12M10 4h4v4h-4zM16 10h4v4h-4zM5 16h4v4H5z',
  undo: 'M9 4 3 10l6 6M3 10h11a7 7 0 0 1 7 7v3',
  hug: 'M12 21S2 15 2 8.3A5.4 5.4 0 0 1 12 5.6 5.4 5.4 0 0 1 22 8.3C22 15 12 21 12 21Z',
  shy: 'M5 5a10 10 0 1 1 0 14A10 10 0 0 1 5 5M7 10q1-2 2 0m6 0q1-2 2 0M6 13l-.6 1.2m3-1.2-.6 1.2M16 13l-.6 1.2m3-1.2-.6 1.2M10.5 15.5q1.5 1.5 3 0',
  dance: 'M9 17V5l12-2v12M9 8l12-2M9 17a3.5 2.7 0 1 1 0-.1M21 15a3.5 2.7 0 1 1 0-.1',
  send: 'M12 20V4m-7 7 7-7 7 7',
};
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={icons[name]} />
    </svg>
  );
}
type Grab = Drag & { id: number; initial: number; startX: number; startY: number };
export default function RainPlay({ close, source }: { close?: () => void; source?: CastSource }) {
  const { t } = useTranslation();
  const original = () =>
    opening()
      .map((b) => t('rain.act.' + b.action))
      .join(' → ');
  const [preset, savePreset] = useState(readOpening);
  const [player] = useState(() => new Rehearsal(preset ? parseScript(preset).beats : opening()));
  const [, refresh] = useReducer((n) => n + 1, 0);
  const [cast, setCast] = useState<'loading' | 'duet' | 'plush'>('loading');
  const [host, setHost] = useState<StageHost>();
  const handle = useRef<EffSceneHandle | null>(null);
  const stage = useRef<ReturnType<typeof attachRain> | null>(null);
  const audio = useRef<ReturnType<typeof rainSound> | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const drag = useRef<Grab | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [draft, edit] = useState('');
  const [direction, write] = useState('');
  const [problem, error] = useState('');
  const [message, notify] = useState('');
  const [failure, failed] = useState(false);
  const [sound, toggle] = useState(false);
  const [grab, grabbing] = useState(false);
  const parsed = parseScript(draft);
  const describe = (beats: readonly Beat[]) =>
    beats.map((b) => t('rain.act.' + b.action)).join(' → ');
  const explain = (r: typeof parsed) =>
    r.error ? t('rain.' + r.error, { part: r.part ?? '' }) : '';

  useEffect(() => {
    if (!host || !handle.current) return;
    const scene = handle.current;
    let active = true;
    setCast('loading');
    void loadRainCast(source).catch((err) => {
      console.warn('Rain cast unavailable', err);
      return undefined;
    }).then((pair) => {
      if (!active) {
        pair?.dispose();
        return;
      }
      const view = attachRain(host, scene, pair);
      stage.current = view;
      setCast(pair ? 'duet' : 'plush');
      host.frame = (dt) => {
        if (dialog.current?.open) return;
        if (!drag.current && player.tick(dt)) refresh();
        view.update(player.active, dt, drag.current ?? undefined);
      };
    });
    return () => {
      active = false;
      host.frame = undefined;
      stage.current?.dispose();
      stage.current = null;
    };
  }, [host, player, source]);

  useEffect(() => {
    const cancelPreview = () => {
      clearTimeout(timer.current);
      if (player.preview) {
        player.audition();
        refresh();
      }
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelPreview();
    };
    window.addEventListener('blur', cancelPreview);
    window.addEventListener('keydown', escape);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener('blur', cancelPreview);
      window.removeEventListener('keydown', escape);
      audio.current?.dispose();
      audio.current = null;
    };
  }, [player]);

  function preview(action?: Action) {
    clearTimeout(timer.current);
    if (!action) {
      if (player.preview) {
        player.audition();
        refresh();
      }
      return;
    }
    timer.current = window.setTimeout(() => {
      if (!drag.current && !dialog.current?.open) {
        player.audition(action);
        notify('');
        refresh();
      }
    }, 120);
  }
  function run(beats: Beat[], x?: number) {
    clearTimeout(timer.current);
    notify('');
    error('');
    player.play(beats, x);
    refresh();
  }
  function finish(e: React.PointerEvent, commit: boolean) {
    const held = drag.current;
    if (!held || held.id !== e.pointerId) return;
    drag.current = null;
    grabbing(false);
    if (!commit || Math.hypot(e.clientX - held.startX, e.clientY - held.startY) < 5) return;
    const gap = held.side * (held.x - player.live.offset);
    const action = gap < (cast === 'duet' ? 0.47 : 0.81) ? 'hug' : 'listen';
    run(
      branch(action),
      Math.max(-0.48, Math.min(0.48, player.live.offset + (held.x - held.initial) * 0.42)),
    );
  }
  async function toggleRain() {
    if (audio.current) {
      audio.current.dispose();
      audio.current = null;
      toggle(false);
      return;
    }
    try {
      const rain = rainSound();
      audio.current = rain;
      await rain.start();
      if (audio.current === rain) toggle(true);
    } catch {
      audio.current?.dispose();
      audio.current = null;
      notify(t('rain.noAudio'));
    }
  }
  const now = current(player.active).action;
  const story = cast === 'plush' ? 'rain.' : 'rain.duet.';
  const status = grab
    ? 'moved'
    : player.preview
      ? 'preview'
      : player.paused
        ? 'restored'
        : 'playing';
  return (
    <section className="rain-play" aria-label={t('rain.entry')}>
      <header>
        {close && (
          <button
            className="rp-back"
            aria-label={t('rain.back')}
            title={t('rain.back')}
            onClick={close}
          >
            <ChevronRightIcon />
          </button>
        )}
        <strong>{t('rain.entry')}</strong>
        <span className="rp-status" data-on={status}>
          {t('rain.' + (cast === 'loading' ? 'loading' : status))}
        </span>
        <div className="rp-space" />
        <button aria-pressed={sound} onClick={() => void toggleRain()}>
          <Icon name="sound" />
          {t('rain.sound')}
        </button>
        <button
          onClick={() => {
            preview();
            edit(preset || original());
            notify('');
            dialog.current?.showModal();
          }}
        >
          <Icon name="edit" />
          {t('rain.edit')}
        </button>
      </header>
      <div
        className="rp-scene"
        role="group"
        aria-label={t(story + 'drag')}
        data-grab={grab}
        onPointerDownCapture={(e) => {
          if (drag.current || e.button !== 0 || !stage.current) return;
          const hit = stage.current.hit(e.clientX, e.clientY);
          if (!hit) return;
          // OrbitControls listens on the canvas. Only intercept a press on an actor.
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          preview();
          drag.current = {
            ...hit,
            initial: hit.x,
            startX: e.clientX,
            startY: e.clientY,
            id: e.pointerId,
          };
          grabbing(true);
        }}
        onPointerMove={(e) => {
          const held = drag.current,
            view = stage.current;
          if (!view) return;
          if (!held) {
            e.currentTarget.style.cursor = view.hit(e.clientX, e.clientY) ? 'grab' : 'default';
            return;
          }
          if (held.id !== e.pointerId) return;
          const x =
            held.initial +
            view.worldX(e.clientX, e.clientY) -
            view.worldX(held.startX, held.startY);
          held.x =
            player.live.offset +
            held.side * Math.max(cast === 'duet' ? .22 : 0.31, Math.min(1.77, held.side * (x - player.live.offset)));
        }}
        onPointerCancel={(e) => finish(e, false)}
        onLostPointerCapture={(e) => finish(e, false)}
        onPointerUp={(e) => finish(e, true)}
      >
        <EffScene
          parts={empty}
          materials={empty}
          onStageReady={setHost}
          onReady={(scene) => {
            handle.current = scene;
          }}
          onRendererError={() => failed(true)}
        />
        {!failure && cast === 'loading' && <div className="rp-loading" role="status">{t('rain.loading')}</div>}
        {failure && <div role="alert">{t('rain.failed')}</div>}
      </div>
      <div className="rp-controls">
        <div className="rp-story">
          <div className="rp-buttons">
            <button
              aria-label={t(player.paused ? 'rain.resume' : 'rain.pause')}
              title={t(player.paused ? 'rain.resume' : 'rain.pause')}
              onClick={() => {
                preview();
                player.paused = !player.paused;
                refresh();
              }}
            >
              {player.paused ? <PlayIcon /> : <PauseIcon />}
            </button>
            <button
              title={t('rain.replay')}
              aria-label={t('rain.replay')}
              onClick={() => run(preset ? parseScript(preset).beats : opening(), 0)}
            >
              <RotateCcwIcon />
            </button>
            <button
              title={t('rain.resetCamera')}
              aria-label={t('rain.resetCamera')}
              onClick={() => stage.current?.resetCamera()}
            >
              <CameraIcon />
            </button>
          </div>
          <div className="rp-caption" aria-live={player.preview ? 'off' : 'polite'}>
            <b>{t(story + 'by.' + now)}</b>
            <span>{t(story + 'line.' + now)}</span>
          </div>
          <button
            disabled={!player.canUndo}
            onClick={() => {
              preview();
              player.undo();
              error('');
              notify('');
              refresh();
            }}
          >
            <Icon name="undo" />
            {t('rain.undo')}
          </button>
        </div>
        <div className="rp-actions">
          <div className="rp-choices">
            {choices.map((action) => (
              <button
                key={action}
                aria-pressed={action === now}
                data-preview={!!player.preview && action === now}
                onPointerEnter={(e) => {
                  if (e.pointerType !== 'touch') preview(action);
                }}
                onPointerLeave={() => preview()}
                onFocus={(e) => {
                  if (e.currentTarget.matches(':focus-visible')) preview(action);
                }}
                onBlur={() => preview()}
                onClick={() => run(branch(action))}
              >
                <Icon name={action} />
                {t('rain.act.' + action)}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const result = parseScript(direction);
              if (result.error) {
                error(explain(result));
                return;
              }
              run(result.beats);
              write('');
              notify(describe(result.beats));
            }}
          >
            <input
              maxLength={360}
              placeholder={t('rain.input')}
              aria-label={t('rain.local')}
              value={direction}
              onChange={(e) => {
                write(e.target.value);
                error('');
                notify('');
              }}
            />
            <button
              disabled={!direction.trim()}
              type="submit"
              title={t('rain.send')}
              aria-label={t('rain.send')}
            >
              <Icon name="send" />
            </button>
          </form>
        </div>
        <div className="rp-note" role="status" data-error={!!problem}>
          {problem || message || t(cast === 'plush' ? 'rain.fallback' : 'rain.hint')}
        </div>
      </div>
      <dialog ref={dialog} aria-label={t('rain.edit')} onClose={() => notify('')}>
        <div className="rp-title">
          <strong>{t('rain.edit')}</strong>
          <button aria-label={t('rain.close')} onClick={() => dialog.current?.close()}>
            <CloseIcon />
          </button>
        </div>
        <p>{t('rain.script')}</p>
        <textarea
          aria-label={t('rain.sequence')}
          maxLength={360}
          rows={3}
          value={draft}
          onChange={(e) => {
            edit(e.target.value);
            notify('');
          }}
        />
        <div className="rp-shortcuts" role="group" aria-label={t('rain.insert')}>
          {actions.map((a) => (
            <button
              key={a}
              title={a}
              onClick={() => {
                if (draft.trim().startsWith('[') && !parsed.error)
                  edit(JSON.stringify([...parsed.beats.map((b) => b.action), a]));
                else edit((draft ? draft + ' → ' : '') + t('rain.act.' + a));
                notify('');
              }}
            >
              {t('rain.act.' + a)}
            </button>
          ))}
        </div>
        <p>
          {t('rain.example')} <code>["shy","hug","warm"]</code>
        </p>
        <div role="status" data-error={!!parsed.error}>
          {message ||
            (!draft.trim() ? t('rain.nothing') : explain(parsed) || describe(parsed.beats))}
        </div>
        <div className="rp-footer">
          <button
            onClick={() => {
              edit(original());
              notify('');
            }}
          >
            {t('rain.factory')}
          </button>
          <button
            onClick={() => {
              edit('');
              notify('');
            }}
          >
            {t('rain.clear')}
          </button>
          <div className="rp-space" />
          <button
            disabled={!!parsed.error}
            onClick={() => {
              run(parsed.beats, 0);
              dialog.current?.close();
            }}
          >
            <PlayIcon />
            {t('rain.try')}
          </button>
          <button
            className="rp-save"
            disabled={!!parsed.error}
            onClick={() => {
              try {
                localStorage.setItem(presetKey, draft);
                savePreset(draft);
                notify(t('rain.saved'));
              } catch {
                notify(t('rain.noStorage'));
              }
            }}
          >
            <SaveIcon />
            {t('rain.save')}
          </button>
        </div>
      </dialog>
    </section>
  );
}
