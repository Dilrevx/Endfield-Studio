import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CameraIcon,
  CloseIcon,
  EyeIcon,
  EyeOffIcon,
  FilmIcon,
  FolderIcon,
  ImageIcon,
  MoonIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RepeatIcon,
  RotateCcwIcon,
  SlidersIcon,
  SparklesIcon,
  SunIcon,
  VoiceIcon,
} from '../../components/Icons';
import type { EffSceneHandle, StageHost } from '../../viewer/EffScene';
import { openAsset, type AssetKind } from '../../viewer/stage/assets';
import { StageDirector } from '../../viewer/stage/director';
import { idleSet, presets, type Mood } from '../../viewer/stage/sequence';
import type { useViewerPackage } from '../viewer/useViewerPackage';
import type { useViewerPlayback } from '../viewer/useViewerPlayback';
import { useAppStore } from '../../stores/appStore';
import './stage.css';

type Props = {
  host: StageHost;
  handle: EffSceneHandle;
  playback: ReturnType<typeof useViewerPlayback>;
  pkg: ReturnType<typeof useViewerPackage>;
  openPicker: () => void;
  pickerOpen: boolean;
};

function timecode(t: number) {
  return [Math.floor(t / 60), Math.floor(t % 60)].map((v) => String(v).padStart(2, '0')).join(':');
}

function Tool({
  title,
  active,
  click,
  children,
}: {
  title: string;
  active?: boolean;
  click: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" aria-label={title} title={title} aria-pressed={active} onClick={click}>
      {children}
    </button>
  );
}

export function StageConsole({ host, handle, playback, pkg, openPicker, pickerOpen }: Props) {
  const { t, i18n } = useTranslation();
  const tr = (key: string) => t('performance.' + key);
  const [, draw] = useReducer((i: number) => i + 1, 0);
  const [rig, setRig] = useState<StageDirector>();
  const [panel, setPanel] = useState(false);
  const hidden = useAppStore((s) => s.viewerFullscreen);
  const setHidden = useAppStore((s) => s.setViewerFullscreen);
  useEffect(() => () => setHidden(false), [setHidden]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const upload = useRef<HTMLInputElement>(null);
  const kind = useRef<AssetKind | 'audio'>('actor');
  const request = useRef(0);
  const backend = useAppStore((s) => s.backendState);
  const idle = useMemo(() => idleSet(playback.clips), [playback.clips]);

  useEffect(() => {
    const director = new StageDirector(host, handle, draw);
    setRig(director);
    return () => {
      director.dispose();
      ++request.current;
    };
  }, [host, handle]);

  useEffect(() => {
    if (!rig) return;
    if (pkg.model) {
      ++request.current;
      setBusy(false);
      rig.replaceActor(undefined, true);
      setError('');
      setPanel(false);
    } else if (rig.native) rig.replaceActor();
  }, [rig, pkg.model]);

  const dailyPackage = rig?.native && rig.clock.mode === 'daily' ? pkg.model : null;
  const ready =
    !!dailyPackage && idle.length > 0 && !playback.loadingClips && !playback.loadingClipFile;
  const initialized = useRef<typeof pkg.model>(null);
  useEffect(() => {
    if (!rig) return;
    if (!dailyPackage) initialized.current = null;
    const playIdle = (file: string) => {
      const repeated = rig.clock.loop || initialized.current !== dailyPackage;
      void playback.playClipFile(file).then(() => {
        if (rig.active && rig.native && rig.clock.mode === 'daily' && repeated) {
          handle.setLoop(true);
          handle.setTimeScale(rig.clock.speed);
        }
      });
    };
    if (ready && initialized.current !== dailyPackage) {
      if (idle[0] !== playback.selectedClip) playIdle(idle[0]);
      else handle.setLoop(true);
      initialized.current = dailyPackage;
    }
    rig.nextIdle = () => {
      if (!ready) return;
      const next = idle[(idle.indexOf(playback.selectedClip) + 1) % idle.length];
      if (next !== playback.selectedClip) playIdle(next);
    };
  }, [rig, playback, idle, ready, dailyPackage, handle]);

  useEffect(() => {
    if (!rig || pickerOpen) return;
    const keys = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.key === 'Escape') {
        setPanel(false);
        setHidden(false);
        return;
      }
      if (
        e.target instanceof HTMLElement &&
        (e.target.matches('select,input:not([type="range"]),textarea,[contenteditable]') ||
          (e.target.matches('input[type="range"]') && e.code.startsWith('Arrow')))
      )
        return;
      if (e.code === 'Space') {
        e.preventDefault();
        rig.play(!rig.clock.playing);
      }
      if (e.code === 'KeyH') setHidden(!hidden);
      if (e.code === 'KeyR') rig.follow();
      if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
        e.preventDefault();
        rig.seek(rig.clock.time + (e.code === 'ArrowRight' ? 1 : -1));
      }
    };
    const onVisibility = () => {
      if (document.hidden) rig.play(false);
    };
    window.addEventListener('keydown', keys);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', keys);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [rig, pickerOpen, hidden, setHidden]);

  if (!rig) return null;
  const { clock, actor, cameras } = rig;
  const demo = !rig.native && !actor;
  const day = rig.setting === 'day';
  const chooseFile = (role: AssetKind | 'audio') => {
    const input = upload.current;
    if (!input) return;
    kind.current = role;
    input.accept = role === 'audio' ? 'audio/*' : '.glb';
    input.value = '';
    input.click();
  };
  const read = async (file: File, role: AssetKind | 'audio') => {
    const id = ++request.current;
    setBusy(true);
    setError('');
    try {
      if (role === 'audio') {
        await rig.score.replace(file);
        if (id === request.current) rig.sound(true);
      } else {
        const asset = await openAsset(file, role);
        if (id !== request.current) {
          asset.dispose();
          return;
        }
        if (role === 'set') rig.replaceSet(asset);
        else {
          pkg.clearPackage();
          rig.replaceActor(asset);
        }
        setPanel(false);
      }
    } catch (err) {
      if (id === request.current) setError(tr('importError') + ' · ' + String(err).slice(0, 120));
    } finally {
      if (id === request.current) setBusy(false);
    }
  };
  function resetDemo() {
    if (!rig) return;
    ++request.current;
    setBusy(false);
    setError('');
    pkg.clearPackage();
    rig.replaceActor();
    rig.setWorld(rig.clock.mode === 'daily' ? 'day' : 'night');
    rig.mood = 'auto';
    rig.speed(1);
    rig.effects = true;
    handle.setDecorVisibility(true, true, true);
    void rig.score.replace();
    rig.chooseMode(rig.clock.mode);
    setPanel(false);
  }

  const title =
    actor?.name ??
    pkg.model?.charDisplay ??
    pkg.model?.actor ??
    rig.set?.name ??
    (pkg.model?.id || tr(day ? 'orchard' : 'observatory'));
  const action = rig.native
    ? (playback.clips.find((c) => c.file === playback.selectedClip)?.name ?? playback.selectedClip)
    : actor
      ? actor.selected < 0
        ? tr('together')
        : actor.animations[actor.selected]?.name
      : tr(rig.gesture);
  const hide = () => {
    setPanel(false);
    setHidden(!hidden);
  };
  const pct = Math.min(100, (clock.time / clock.duration) * 100);
  return (
    <div className="es-stage" data-hidden={hidden}>
      <input
        type="file"
        hidden
        ref={upload}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void read(f, kind.current);
        }}
      />
      {hidden ? (
        <div className="es-reveal">
          <Tool title={tr('reveal')} click={hide}>
            <EyeIcon />
          </Tool>
        </div>
      ) : (
        <>
          <div className="es-top">
            <div className="es-modes">
              <Tool
                title={tr('show')}
                active={clock.mode === 'show'}
                click={() => rig.chooseMode('show')}
              >
                <FilmIcon />
                {tr('show')}
              </Tool>
              <Tool
                title={tr('daily')}
                active={clock.mode === 'daily'}
                click={() => rig.chooseMode('daily')}
              >
                <SunIcon />
                {tr('daily')}
              </Tool>
            </div>
            <div className="es-tools">
              <Tool
                title={tr('camera')}
                active={rig.auto}
                click={() => (rig.auto ? rig.takeOver() : rig.follow())}
              >
                <CameraIcon />
                {tr(rig.auto ? 'autoCamera' : 'return')}
              </Tool>
              <Tool title={tr('assets')} active={panel} click={() => setPanel((v) => !v)}>
                <SlidersIcon />
                {tr('assets')}
              </Tool>
              <Tool title={tr('hide')} click={hide}>
                <EyeOffIcon />
              </Tool>
            </div>
          </div>
          {error && (
            <div className="es-alert" role="alert">
              {error}
              <Tool title={t('common.close')} click={() => setError('')}>
                <CloseIcon />
              </Tool>
            </div>
          )}
          {panel && (
            <aside className="es-panel">
              <header>
                {tr('assets')}
                <Tool title={t('common.close')} click={() => setPanel(false)}>
                  <CloseIcon />
                </Tool>
              </header>
              <fieldset disabled={busy || pkg.loading}>
                <legend>{tr('source')}</legend>
                <div className="es-grid">
                  <button onClick={() => chooseFile('story')}>
                    <FilmIcon />
                    {tr('story')}
                  </button>
                  <button onClick={() => chooseFile('actor')}>
                    <PlusIcon />
                    {tr('actor')}
                  </button>
                  <button onClick={() => chooseFile('set')}>
                    <ImageIcon />
                    {tr('set')}
                  </button>
                  <button onClick={() => chooseFile('audio')}>
                    <VoiceIcon />
                    {tr('audio')}
                  </button>
                </div>
                <small>{busy ? tr('loading') : tr('hint')}</small>
                <button
                  className="es-wide"
                  disabled={backend !== 'ready'}
                  onClick={() => {
                    setPanel(false);
                    openPicker();
                  }}
                >
                  <FolderIcon />
                  {tr('packages')}
                  <i data-ready={backend === 'ready'} title={t('backend.' + backend)} />
                </button>
                {backend !== 'ready' && <small>{t('backend.' + backend)}</small>}
                {rig.score.label && (
                  <button onClick={() => void rig.score.replace()}>
                    <CloseIcon />
                    {rig.score.label}
                  </button>
                )}
              </fieldset>
              {actor?.kind !== 'story' && (
                <fieldset>
                  <legend>{tr('world')}</legend>
                  <div className="es-grid">
                    <button aria-pressed={!rig.set && !day} onClick={() => rig.setWorld('night')}>
                      <MoonIcon />
                      {tr('observatory')}
                    </button>
                    <button aria-pressed={!rig.set && day} onClick={() => rig.setWorld('day')}>
                      <SunIcon />
                      {tr('orchard')}
                    </button>
                  </div>
                  {rig.set && <small>{rig.set.name}</small>}
                </fieldset>
              )}
              <fieldset>
                <legend>{tr('motion')}</legend>
                {demo && (
                  <>
                    <div className="es-grid">
                      {(['greet', 'spin', 'doze', 'reach'] as const).map((a) => (
                        <button key={a} onClick={() => rig.perform(a)}>
                          {tr(a)}
                        </button>
                      ))}
                    </div>
                    <label>
                      {tr('expression')}
                      <select
                        value={rig.mood}
                        onChange={(e) => {
                          rig.mood = e.target.value as Mood;
                          draw();
                        }}
                      >
                        {['auto', 'smile', 'wonder', 'sleep'].map((m) => (
                          <option key={m} value={m}>
                            {tr(m)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                {actor &&
                  (actor.animations.length > 0 ? (
                    <select
                      aria-label={tr('motion')}
                      value={actor.selected}
                      onChange={(e) => {
                        actor.choose(Number(e.target.value));
                        rig.resetTime();
                      }}
                    >
                      <option value={-1}>{tr('together')}</option>
                      {actor.animations.map((a, i) => (
                        <option key={i} value={i}>
                          {a.name || '#' + (i + 1)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <small>{tr('static')}</small>
                  ))}
                {!!actor?.morphs.length && (
                  <label>
                    {tr('shape')}
                    <select
                      value={actor.expression}
                      onChange={(e) => {
                        actor.expression = e.target.value;
                        draw();
                      }}
                    >
                      <option value="">{tr('auto')}</option>
                      {actor.morphs.map((name) => (
                        <option key={name}>{name}</option>
                      ))}
                    </select>
                  </label>
                )}
                {rig.native && (
                  <>
                    <select
                      aria-label={tr('motion')}
                      value={playback.selectedClip}
                      onChange={(e) => void playback.playClipFile(e.target.value)}
                    >
                      <option disabled value="">
                        {tr('motion')}
                      </option>
                      {playback.featuredClips.map((g) => (
                        <optgroup key={g.id} label={t(g.labelKey, g.id)}>
                          {g.items.map((c) => (
                            <option key={c.id} value={c.file}>
                              {t(c.labelKey, c.name)}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                      {playback.clips.map((c) => (
                        <option key={c.file} value={c.file}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <small>
                      {playback.clipStatus ||
                        (playback.loadingClips
                          ? tr('loading')
                          : !playback.clips.length
                            ? tr('static')
                            : '')}
                    </small>
                    {playback.faceEmotionNames.length > 0 && (
                      <label>
                        {tr('expression')}
                        <select
                          value={playback.selectedExpression ?? ''}
                          onChange={(e) => playback.setSelectedExpression(e.target.value || null)}
                        >
                          <option value="">{tr('auto')}</option>
                          {playback.faceEmotionNames.map((m) => (
                            <option key={m}>{m}</option>
                          ))}
                        </select>
                      </label>
                    )}
                  </>
                )}
                {cameras.length > 0 && (
                  <label>
                    {tr('cameraLabel')}
                    <select
                      value={rig.cameraIndex}
                      onChange={(e) => {
                        rig.cameraIndex = Number(e.target.value);
                        rig.follow();
                      }}
                    >
                      {cameras.map((c, i) => (
                        <option key={i} value={i}>
                          {c.name || '#' + (i + 1)}
                        </option>
                      ))}
                      <option value={-1}>{tr('default')}</option>
                    </select>
                  </label>
                )}
                <button className="es-wide" onClick={resetDemo}>
                  <RotateCcwIcon />
                  {tr('reset')}
                </button>
              </fieldset>
              <small>{tr('keys')}</small>
            </aside>
          )}
          <footer>
            <div className="es-caption">
              <div>
                <div className="es-eyebrow">
                  <span />
                  {tr(clock.mode)}　/　{action || tr('static')}
                </div>
                <h1>{title}</h1>
              </div>
              <span className="es-hint">{tr(rig.auto ? 'drag' : 'free')}</span>
            </div>
            <div className="es-track">
              <div style={{ width: pct + '%' }} />
              {demo &&
                presets[clock.mode].cues
                  .slice(1)
                  .map((c) => <i key={c.at} style={{ left: (c.at / clock.duration) * 100 + '%' }} />)}
              <input
                aria-label={tr('scrub')}
                type="range"
                step=".01"
                min="0"
                max={clock.duration}
                value={clock.time}
                onChange={(e) => rig.seek(+e.target.value)}
              />
            </div>
            <div className="es-controls">
              <Tool title={tr(clock.playing ? 'pause' : 'play')} click={() => rig.play(!clock.playing)}>
                {clock.playing ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
              </Tool>
              <Tool title={tr('rewind')} click={() => rig.seek(0)}>
                <RotateCcwIcon size={18} />
              </Tool>
              <span className="es-time">
                {timecode(clock.time)} <em>/　{timecode(clock.duration)}</em>
              </span>
              <div className="es-spacer" />
              <Tool
                title={tr('loop')}
                active={clock.loop}
                click={() => {
                  rig.repeat();
                  draw();
                }}
              >
                <RepeatIcon size={18} />
              </Tool>
              <select
                aria-label={tr('speed')}
                value={clock.speed}
                onChange={(e) => {
                  rig.speed(+e.target.value);
                  draw();
                }}
              >
                {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2].map((v) => (
                  <option key={v} value={v}>
                    {v}×
                  </option>
                ))}
              </select>
              <Tool
                title={tr('fx')}
                active={rig.effects}
                click={() => {
                  rig.effects = !rig.effects;
                  handle.setDecorVisibility(true, rig.effects, rig.effects);
                  draw();
                }}
              >
                <SparklesIcon />
                {tr('fx')}
              </Tool>
              <Tool
                title={tr(rig.audible ? 'mute' : 'unmute')}
                active={rig.audible}
                click={() => rig.sound(!rig.audible)}
              >
                <VoiceIcon />
                {tr(rig.audible ? 'sound' : 'muted')}
              </Tool>
              <Tool
                title={tr('language')}
                click={() => void i18n.changeLanguage(i18n.language.startsWith('zh') ? 'en' : 'zh-CN')}
              >
                {i18n.language.startsWith('zh') ? 'EN' : '中'}
              </Tool>
            </div>
          </footer>
        </>
      )}
    </div>
  );
}
