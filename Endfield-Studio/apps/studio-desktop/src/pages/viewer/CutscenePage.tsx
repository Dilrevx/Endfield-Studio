import { useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CameraIcon,
  FilmIcon,
  FolderIcon,
  PauseIcon,
  PlayIcon,
  SkipNextIcon,
  SkipPrevIcon,
} from '../../components/Icons';
import { localGlb } from '../../native/localViewer';
import { macDesktop } from '../../native/macos';
import { pickFile } from '../../native/pickers';
import { call } from '../../rpc/client';
import { EffScene, type EffSceneHandle, type StageHost } from '../../viewer/EffScene';
import { CutsceneController } from '../../viewer/cutscene/controller';
import { readReplacement } from '../../viewer/cutscene/binding';
import type { SceneDocument } from '../../viewer/cutscene/timeline';
import { StoryActions } from './ActionComposer';
import { FaceControls } from './FaceControls';
import { EnvironmentControls } from './EnvironmentControls';
import { CatalogLightControls, useCatalogLighting } from './CatalogLightControls';
import './cutscene.css';

const empty: never[] = [];
const stamp = (s: number) =>
  [Math.floor(s / 60), Math.floor(s % 60)].map((n) => String(n).padStart(2, '0')).join(':');

const RainPlay = lazy(() => import('./RainPlay'));

export function CutscenePage() {
  const { t } = useTranslation();
  const [rain, setRain] = useState(false);
  if (rain) {
    return (
      <Suspense fallback={<div role="status">{t('cutscene.loading')}</div>}>
        <RainPlay close={() => setRain(false)} />
      </Suspense>
    );
  }
  return <Catalog openRain={() => setRain(true)} />;
}

function Catalog({ openRain }: { openRain: () => void }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const language = i18n.language.startsWith('zh') ? 'CN' : 'EN';
  const [ids, setIds] = useState<string[]>([]);
  const [selected, select] = useState('');
  const [doc, setDoc] = useState<SceneDocument>();
  const [started, start] = useState(false);
  const [revision, reload] = useReducer((n) => n + 1, 0);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setError('');
    void call('viewer.cutscenes')
      .then(({ ids }) => {
        if (!live) return;
        setIds(ids);
        select((id) => (ids.includes(id) ? id : (ids[0] ?? '')));
        if (!ids.length) setError(t('cutscene.empty'));
      })
      .catch((e) => {
        if (live) setError(String(e));
      });
    return () => {
      live = false;
    };
  }, [revision, t]);
  useEffect(() => {
    if (!selected) return;
    let live = true;
    start(false);
    setDoc(undefined);
    setError('');
    void call('viewer.cutscene', { id: selected, language })
      .then((d) => {
        if (live) setDoc(d);
      })
      .catch((e) => {
        if (live) setError(String(e));
      });
    return () => {
      live = false;
    };
  }, [selected, language, revision]);

  return (
    <section className="cs-page">
      <header>
        <FilmIcon size={20} />
        <strong>{t('nav.cutscene')}</strong>
        {ids.length > 0 && (
          <select
            value={selected}
            aria-label={t('nav.cutscene')}
            onChange={(e) => {
              start(false);
              select(e.target.value);
            }}
          >
            {ids.map((id) => (
              <option key={id}>{id}</option>
            ))}
          </select>
        )}
        <span className="cs-grow" />
        {!started && (
          <button className="cs-primary" onClick={openRain}>
            <PlayIcon />
            {t('rain.entry')}
          </button>
        )}
        <button onClick={() => void navigate({ to: '/characters' })}>{t('browser.roster')}</button>
        <button onClick={() => void navigate({ to: '/stage' })}>
          <FolderIcon />
          {t('cutscene.local')}
        </button>
      </header>
      {started && doc ? (
        <Player key={doc.id} doc={doc} close={() => start(false)} />
      ) : (
        <div className="cs-empty">
          <div>
            <small>Warfarin Studio</small>
            <h2>{t('cutscene.preview')}</h2>
            {error ? (
              <>
                <p role="alert">{error}</p>
                <button onClick={reload}>{t('cutscene.retry')}</button>
              </>
            ) : doc ? (
              <>
                <p>{doc.actors.map((a) => a.character.replace(/^chr_\d+_/, '')).join('  ·  ')}</p>
                <p>
                  {t('cutscene.summary', {
                    count: doc.nodes.length,
                    time: stamp(doc.nodes.reduce((sum, n) => sum + n.duration, 0)),
                  })}
                </p>
                <p>{t('cutscene.data')}</p>
                <button className="cs-primary" onClick={() => start(true)}>
                  <PlayIcon />
                  {t('cutscene.load')}
                </button>
              </>
            ) : (
              <p role="status">{t('cutscene.loading')}</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function Player({ doc, close }: { doc: SceneDocument; close: () => void }) {
  const { t } = useTranslation();
  const [host, setHost] = useState<StageHost>();
  const rig = useCatalogLighting(host, doc.actors[0].character);
  const handle = useRef<EffSceneHandle | null>(null);
  const [player, setPlayer] = useState<CutsceneController>();
  const [, redraw] = useReducer((n) => n + 1, 0);
  const [index, setIndex] = useState(doc.actors[0].index);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const slot = player?.slots.get(index);
  const role = player?.timeline.roles.find((r) => r.actor.index === index);

  useEffect(() => {
    const scene = handle.current;
    if (!host || !scene) return;
    scene.setCameraLocked(false);
    scene.setUseCameraTracks(false);
    scene.setStageOptions({
      studioLight: false,
      showFloorRings: false,
      showGroundShadow: false,
      showGrid: false,
      shadows: true,
    });
    const ctl = new CutsceneController(
      host,
      doc,
      redraw,
      scene.renderer.domElement.parentElement ?? undefined,
    );
    setPlayer(ctl);
    void ctl
      .load()
      .then(() => {
        if (!ctl.disposed && [...ctl.slots.values()].some((s) => s.active)) ctl.toggle();
      })
      .catch((e) => {
        if (!ctl.disposed) setError(String(e));
      });
    return () => ctl.dispose();
  }, [host, doc, rig]);

  useEffect(() => {
    if (!player) return;
    function key(e: KeyboardEvent) {
      if (
        !player?.ready ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        (e.target instanceof Element && e.target.closest('input,select,textarea'))
      )
        return;
      if (e.code === 'Space' && !(e.target instanceof Element && e.target.closest('button')))
        player.toggle();
      else if (e.code === 'KeyR') player.follow();
      else if (e.code === 'ArrowRight') player.seek(player.time + 1);
      else if (e.code === 'ArrowLeft') player.seek(player.time - 1);
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [player]);

  async function replace(file?: File) {
    if (!player || !slot || busy) return;
    setBusy(true);
    setError('');
    try {
      if (!file) {
        const { path } = await pickFile({
          title: t('cutscene.replace'),
          filter: 'GLB (*.glb)|*.glb',
        });
        if (!path || player.disposed) return;
        file = await localGlb(path);
      }
      const binding = await readReplacement(file);
      if (player.disposed) binding.dispose();
      else slot.bind(binding);
    } catch (e) {
      if (!player.disposed) setError(String(e));
    } finally {
      if (!player.disposed) setBusy(false);
    }
  }

  const node = player?.node;
  const pose = slot?.group;
  const ready = player?.ready;
  return (
    <>
      <div className="cs-work">
        <div className="cs-screen">
          <EffScene
            onStageReady={setHost}
            parts={empty}
            materials={empty}
            onReady={(h) => {
              handle.current = h;
            }}
          />
          {ready && <CatalogLightControls rig={rig} />}
          {ready && host && <EnvironmentControls host={host} />}
          {ready && slot?.active && (
            <FaceControls model={slot.active} story={player} index={index} />
          )}
          {!ready && (
            <div className="cs-load" role="status">
              {t('cutscene.loading')} {Math.round((player?.progress ?? 0) * 100)}%
              <progress max={1} value={player?.progress ?? 0} />
            </div>
          )}
          {ready && node && (
            <div className="cs-caption">
              {node.speaker && <strong>{node.speaker}</strong>}
              {node.text || node.options.join('　/　')}
            </div>
          )}
        </div>
        <aside>
          <div className="cs-row">
            <strong>{t('cutscene.cast')}</strong>
            <span className="cs-grow" />
            <button onClick={close}>{t('cutscene.back')}</button>
          </div>
          {doc.actors.map((a) => (
            <button
              key={a.index}
              className="cs-role"
              aria-pressed={index === a.index}
              onClick={() => setIndex(a.index)}
              disabled={busy}
            >
              <span>{String(a.index + 1).padStart(2, '0')}</span>
              {a.character.replace(/^chr_\d+_/, '')}
              {player?.slots.get(a.index)?.active?.insertion && <small>{t('actions.live')}</small>}
              {player?.slots.get(a.index)?.replacement && <small>GLB</small>}
            </button>
          ))}
          {player && slot && pose && ready && (
            <>
              <hr />
              {slot.active && <StoryActions key={index} story={player} index={index} />}
              <small>{slot.active?.label ?? t('cutscene.missing')}</small>
              <div className="cs-row">
                <button
                  disabled={busy}
                  onClick={() => (macDesktop ? void replace() : input.current?.click())}
                >
                  <FolderIcon />
                  {t('cutscene.replace')}
                </button>
                <input
                  ref={input}
                  type="file"
                  hidden
                  accept=".glb"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void replace(file);
                  }}
                />
                {slot.replacement && (
                  <button disabled={busy} onClick={() => slot.bind()}>
                    {t('cutscene.original')}
                  </button>
                )}
              </div>
              <div className="cs-row">
                <button onClick={() => player.focus(index)}>{t('cutscene.focus')}</button>
                <button
                  aria-pressed={slot.manual}
                  onClick={() => {
                    if (slot.manual) slot.release();
                    else slot.manual = true;
                    redraw();
                  }}
                >
                  {t(slot.manual ? 'cutscene.release' : 'cutscene.hold')}
                </button>
              </div>
              {slot.manual && (
                <>
                  {(['x', 'y', 'z'] as const).map((axis) => (
                    <div className="cs-row" key={axis}>
                      <span>{axis.toUpperCase()}</span>
                      <output className="cs-grow">{pose.position[axis].toFixed(2)} m</output>
                      {[-1, 1].map((sign) => (
                        <button
                          key={sign}
                          aria-label={axis + (sign === 1 ? '+' : '-')}
                          onClick={() => {
                            pose.position[axis] += sign * 0.1;
                            redraw();
                          }}
                        >
                          {sign === 1 ? '+' : '−'}
                        </button>
                      ))}
                    </div>
                  ))}
                  <div className="cs-row">
                    {[-15, 15].map((v) => (
                      <button
                        key={v}
                        onClick={() => {
                          pose.rotateY((v * Math.PI) / 180);
                          redraw();
                        }}
                      >
                        {t('cutscene.turn')} {v}°
                      </button>
                    ))}
                  </div>
                </>
              )}
              {role && role.motions.size > 0 && (
                <select
                  aria-label={t('cutscene.motion')}
                  value={slot.motion?.file ?? ''}
                  onChange={(e) => player.overrideMotion(index, e.target.value)}
                >
                  <option value="">{t('cutscene.motion')}</option>
                  {Array.from(role.motions, ([file, label]) => (
                    <option key={file} value={file} disabled={!player.clips.has(file)}>
                      {label || t('cutscene.idle')}
                    </option>
                  ))}
                </select>
              )}
              {Boolean(slot.active?.expressions.length) && (
                <select
                  aria-label={t('cutscene.expression')}
                  value={slot.expression}
                  onChange={(e) => {
                    slot.expression = e.target.value;
                    redraw();
                  }}
                >
                  <option value="">{t('cutscene.expression')}</option>
                  {slot.active!.expressions.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              )}
              <small>{t('cutscene.hint')}</small>
              {!!player.failures.length && (
                <details>
                  <summary>{t('cutscene.failed', { count: player.failures.length })}</summary>
                  {player.failures.join(' · ')}
                </details>
              )}
              {player.voice.failed && <small>{t('cutscene.audioError')}</small>}
            </>
          )}
          {error && <small role="alert">{error}</small>}
        </aside>
      </div>
      {player && (
        <footer>
          <button
            disabled={!ready || !player.nodeIndex}
            aria-label={t('cutscene.prev')}
            onClick={() => player.seek(player.timeline.nodes[player.nodeIndex - 1].start)}
          >
            <SkipPrevIcon />
          </button>
          <button
            disabled={!ready}
            className="cs-primary"
            aria-label={t(player.playing ? 'cutscene.pause' : 'cutscene.play')}
            onClick={() => player.toggle()}
          >
            {player.playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button
            disabled={!ready || player.nodeIndex + 1 >= player.timeline.nodes.length}
            aria-label={t('cutscene.next')}
            onClick={() => player.seek(player.timeline.nodes[player.nodeIndex + 1].start)}
          >
            <SkipNextIcon />
          </button>
          <input
            className="cs-grow"
            type="range"
            min={0}
            max={player.timeline.duration}
            step={0.01}
            value={player.time}
            disabled={!ready}
            aria-label={t('cutscene.seek')}
            onChange={(e) => player.seek(e.target.valueAsNumber)}
          />
          <output>
            {stamp(player.time)} / {stamp(player.timeline.duration)}
          </output>
          <button
            disabled={!ready}
            aria-pressed={player.voice.enabled}
            onClick={() => {
              player.voice.toggle();
              redraw();
            }}
          >
            {t('cutscene.voice')}
          </button>
          <button
            disabled={!ready}
            aria-pressed={!player.auto}
            onClick={() => (player.auto ? player.takeCamera() : player.follow())}
          >
            <CameraIcon />
            {t(player.auto ? 'cutscene.free' : 'cutscene.follow')}
          </button>
        </footer>
      )}
    </>
  );
}
