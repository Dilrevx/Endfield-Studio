import { useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as T from 'three';
import { FolderIcon, PauseIcon, PlayIcon, RotateCcwIcon, ViewerIcon } from '../../components/Icons';
import { studioFileUrl } from '../../files/studioFileUrl';
import { call } from '../../rpc/client';
import type { CatalogCharacter, CatalogClip } from '../../rpc/schema';
import { EffScene, type StageHost } from '../../viewer/EffScene';
import { assetUrl, readModel, type Binding } from '../../viewer/cutscene/binding';
import { CatalogAttachments } from '../../viewer/cutscene/attachments';
import { CatalogPerformance, singleClip } from '../../viewer/cutscene/performance';
import type { MotionRecipe } from '../../viewer/motionProgram';
import { captioner } from '../../viewer/cutscene/captions';
import { ActionComposer } from './ActionComposer';
import { FaceControls } from './FaceControls';
import { EnvironmentControls } from './EnvironmentControls';
import { CatalogLightControls, useCatalogLighting } from './CatalogLightControls';
import './cutscene.css';
import './characters.css';

const empty: never[] = [];
const idle = (c: CatalogClip) => /_ui_overview_loop_01$/i.test(c.name);
const clean = (c: CatalogClip) => c.name.replace(/^A_actor_[^_]+_/i, '').replaceAll('_', ' ');
const alias = (c: CatalogCharacter) => c.id.replace(/^chr_\d+_/, '');

export function CharacterBrowser() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [roster, setRoster] = useState<CatalogCharacter[]>([]);
  const [character, select] = useState<CatalogCharacter>();
  const [query, search] = useState('');
  const [error, fail] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    fail('');
    void call('viewer.characters')
      .then((data) => {
        if (live && 'characters' in data) setRoster(data.characters);
      })
      .catch((e) => {
        if (live) fail(String(e));
      });
    return () => {
      live = false;
    };
  }, [retry]);
  const list = roster.filter((c) =>
    [c.name, c.localName, c.id].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <section className="cs-page">
      <header>
        <ViewerIcon size={20} />
        <strong>{t('browser.roster')}</strong>
        {character ? (
          <>
            <button onClick={() => select(undefined)}>{t('browser.choose')}</button>
            <b>
              {character.localName}　{character.name}
            </b>
          </>
        ) : (
          <input
            type="search"
            placeholder={t('browser.searchChar')}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        )}
        <span className="cs-grow" />
        <button onClick={() => void navigate({ to: '/viewer' })}>
          <FolderIcon />
          {t('browser.packages')}
        </button>
      </header>
      {character ? (
        <ModelView key={character.id} entry={character} />
      ) : (
        <div className="cb-browser">
          <p>Warfarin Studio · {t('browser.help')}</p>
          {error ? (
            <p role="alert">
              {error} <button onClick={() => setRetry(retry + 1)}>{t('cutscene.retry')}</button>
            </p>
          ) : !roster.length ? (
            <p>{t('cutscene.loading')}</p>
          ) : (
            <div className="cb-grid">
              {list.map((c) => (
                <button key={c.id} onClick={() => select(c)}>
                  <img
                    src={studioFileUrl('resource', 'assets/character_icons/' + alias(c) + '.png')}
                    alt=""
                    onError={(e) => {
                      e.currentTarget.style.visibility = 'hidden';
                    }}
                  />
                  <strong>{c.localName || c.name}</strong>
                  <small>
                    {c.name} · {(c.bytes / 1e6).toFixed(1)} MB
                  </small>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Only fetch animation files for the selected entry, including any transition and loop. */
function ModelView({ entry }: { entry: CatalogCharacter }) {
  const { t } = useTranslation();
  const [host, setHost] = useState<StageHost>();
  const rig = useCatalogLighting(host, entry.id);
  const [model, setModel] = useState<Binding>();
  const [choices, setChoices] = useState<CatalogClip[]>([]);
  const [programs, setPrograms] = useState<Record<string, MotionRecipe>>({});
  const [tab, setTab] = useState<'programs' | 'compose' | 'clips'>('programs');
  const [query, search] = useState('');
  const [error, fail] = useState('');
  const [motionError, setMotionError] = useState('');
  const [programError, setProgramError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [playback, setPlayback] = useState<CatalogPerformance>();
  const [, redraw] = useReducer((n) => n + 1, 0);
  const screen = useRef<HTMLDivElement>(null);
  const reset = useRef<(portrait?: boolean) => void>(() => {});
  const file = playback?.file;
  const player = playback?.player;
  const time = player?.time ?? 0,
    duration = player?.duration ?? 0;
  const playing = !!player && !player.paused;
  const title = (key: string) => t('viewer.motion.' + key.slice(1));
  const current = choices.find((c) => c.file === file);
  const hasPrograms = Object.keys(programs).length > 0;
  const raw = tab === 'clips' || (!hasPrograms && tab === 'programs');

  useEffect(() => {
    if (!host) return;
    let live = true;
    let instance: Binding | undefined;
    setModel(undefined);
    setPlayback(undefined);
    setChoices([]);
    setPrograms({});
    setProgramError(false);
    setMotionError('');
    fail('');
    const { camera, controls } = host;
    controls.minDistance = 0.15;
    controls.maxDistance = 24;
    // Keep the original rig transforms. Framing changes only the orbit camera.
    camera.fov = 29;
    camera.updateProjectionMatrix();
    void readModel({ model: entry.model, character: entry.id, face: entry.face }, rig)
      .then((binding) => {
        if (!live) return binding.dispose();
        instance = binding;
        host.scene.add(binding.root);
        setModel(binding);
      })
      .catch((e) => {
        if (live) fail(String(e));
      });
    void call('viewer.characters', { character: entry.id })
      .then((result) => {
        if (!live || !('clips' in result)) return;
        setChoices(result.clips);
        // Secondary data must never block the default idle or single-clip browsing.
        void call('viewer.performances', { character: entry.id })
          .then((result) => {
            if (live) setPrograms(result.programs);
          })
          .catch(() => {
            if (live) setProgramError(true);
          });
      })
      .catch((e) => {
        if (live) fail(String(e));
      });
    return () => {
      live = false;
      instance?.dispose();
    };
  }, [entry, host, retry, rig]);

  useEffect(() => {
    if (!host || !model) return;
    const { camera, controls } = host;
    const frame = (portrait = false) => {
      camera.fov = 29;
      camera.updateProjectionMatrix();
      model.root.updateMatrixWorld(true);
      const box = model.bounds();
      if (box.isEmpty()) return;
      const size = box.getSize(new T.Vector3());
      const center = box.getCenter(new T.Vector3());
      const half = Math.max(size.y, size.x / Math.max(camera.aspect, 0.1)) * 0.56;
      const distance = half / Math.tan(T.MathUtils.degToRad(camera.fov * 0.5)) + size.z * 0.4;
      if (portrait) center.y += size.y * 0.225;
      controls.target.copy(center);
      camera.position.copy(center).add(new T.Vector3(0, 0, distance * (portrait ? 0.5 : 1)));
      camera.lookAt(center);
      controls.update();
    };
    reset.current = frame;
    frame();
    return () => {
      reset.current = () => {};
    };
  }, [host, model]);

  useEffect(() => {
    if (!host || !model) return;
    let live = true;
    const ctl = new CatalogPerformance(host, model, redraw, screen.current ?? undefined);
    if (entry.deco || entry.decoEffects)
      ctl.attachments = new CatalogAttachments(model, entry, redraw);
    setPlayback(ctl);
    if (entry.camera) {
      void assetUrl('data', entry.camera)
        .then((url) => fetch(url))
        .then((r) => r.json())
        .then((data) => {
          if (live) ctl.setCameraPages(data?.pages);
        })
        .catch(() => {
          /* Free orbit is always available. */
        });
    }
    return () => {
      live = false;
      ctl.dispose();
    };
  }, [host, model, entry]);

  useEffect(() => {
    if (!playback || !choices.length) return;
    for (const c of choices) playback.cues.set(c.file, c.face);
    const initial =
      choices.find(idle) ?? choices.find((c) => c.loop && c.name.includes('idle')) ?? choices[0];
    void playback
      .select(initial.file, singleClip(initial.file, initial.duration))
      .catch((e) => setMotionError(String(e)));
  }, [playback, choices]);

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        !playback ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        (e.target instanceof Element && e.target.closest('input,select,textarea'))
      )
        return;
      if (e.code === 'KeyR') playback.followCamera();
      else if (
        e.code === 'Space' &&
        !(e.target instanceof Element && e.target.closest('button,summary'))
      )
        playback.toggle();
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [playback]);

  function choose(key: string, recipe: MotionRecipe) {
    if (!playback) return;
    if (!key.startsWith('@')) setTab('clips');
    setMotionError('');
    void playback.select(key, recipe).catch((e) => setMotionError(String(e)));
  }
  function fit(portrait = false) {
    playback?.takeCamera();
    reset.current(portrait);
  }

  const descriptions = useMemo(() => {
    const describe = captioner(t);
    return choices.map((clip) => ({ clip, ...describe(clip) }));
  }, [choices, t]);
  const filtered = useMemo(() => {
    const term = query.toLowerCase().replaceAll('_', ' ').trim();
    return descriptions.filter(({ clip, caption }) =>
      [clip.name, clip.source, caption].join(' ').toLowerCase().replaceAll('_', ' ').includes(term),
    );
  }, [descriptions, query]);
  return (
    <>
      <div className="cs-work">
        <div
          ref={screen}
          className={playback?.follow ? 'cs-screen cb-studio cb-overview' : 'cs-screen cb-studio'}
        >
          <EffScene
            parts={empty}
            materials={empty}
            onStageReady={setHost}
            onReady={(h) => {
              h.setCameraLocked(false);
              h.setStageOptions({
                studioLight: false,
                showFloorRings: false,
                showGrid: false,
                showGroundShadow: false,
                shadows: true,
              });
            }}
          />
          {!model && !error && (
            <div className="cs-load" role="status">
              {t('browser.waiting')} · {(entry.bytes / 1e6).toFixed(1)} MB
              <progress />
            </div>
          )}
          {error && (
            <div className="cs-load cb-error" role="alert">
              {error} <button onClick={() => setRetry(retry + 1)}>{t('cutscene.retry')}</button>
            </div>
          )}
          {model && <CatalogLightControls rig={rig} />}
          {host && model && (
            <EnvironmentControls initial="gallery" host={host} playback={playback} />
          )}
          {model && <FaceControls model={model} />}
          <div className="cb-tools">
            {model?.face?.head && (
              <button onClick={() => playback?.closeUp()}>{t('live.closeup')}</button>
            )}
            {playback?.hasCamera && (
              <button
                aria-pressed={playback.follow}
                title={t('browser.cameraHint')}
                onClick={() => playback.followCamera()}
              >
                {file?.startsWith('@') ? t('browser.trackCamera') : t('browser.overviewCamera')}
              </button>
            )}
            <button disabled={!model} onClick={() => fit()}>
              {t('browser.fit')}
            </button>
            <button disabled={!model} onClick={() => fit(true)}>
              {t('browser.portrait')}
            </button>
          </div>
          <span className="cb-hint">{t('browser.rosterTip')}</span>
        </div>
        <aside className="cb-clips">
          <nav className="cb-tabs">
            <button
              disabled={!hasPrograms}
              aria-pressed={!raw && tab === 'programs'}
              onClick={() => setTab('programs')}
            >
              {t('browser.programs')}
            </button>
            <button
              disabled={!playback || !choices.length}
              aria-pressed={tab === 'compose'}
              onClick={() => {
                setMotionError('');
                setTab('compose');
              }}
            >
              {t('actions.tab')}
            </button>
            <button aria-pressed={raw} onClick={() => setTab('clips')}>
              {t('browser.motions')} · {choices.length}
            </button>
          </nav>
          {programError && <small>{t('browser.menuError')}</small>}
          {motionError && <small role="alert">{motionError}</small>}
          {tab === 'compose' ? (
            <ActionComposer playback={playback} model={entry.model} catalog={choices} />
          ) : !raw ? (
            <div className="cb-programs">
              {(['menu', 'daily'] as const).map((group) => {
                const entries = Object.entries(programs).filter(
                  ([k]) =>
                    /^@(idle|relax|walk|run|sprint|sit|sitSpecial|photo|gift)$/.test(k) ===
                    (group === 'daily'),
                );
                return (
                  entries.length > 0 && (
                    <section key={group}>
                      <h3>{t('browser.' + group)}</h3>
                      {entries.map(([key, recipe]) => {
                        const parts = playback?.partsFor(key, recipe) ?? recipe.parts;
                        const last = parts[parts.length - 1];
                        const loop = file === key ? player?.loop : recipe.loop;
                        return (
                          <button
                            key={key}
                            disabled={!model}
                            aria-pressed={file === key}
                            onClick={() => choose(key, recipe)}
                          >
                            <span>{title(key)}</span>
                            <small>
                              {playback?.pending === key
                                ? t('browser.loadingClip')
                                : loop && recipe.loopTail && parts.length > 1
                                  ? t('browser.introLoop', { seconds: last.at.toFixed(1) })
                                  : (last.at + last.length).toFixed(1) + ' s'}
                            </small>
                          </button>
                        );
                      })}
                    </section>
                  )
                );
              })}
            </div>
          ) : (
            <>
              <input
                type="search"
                value={query}
                placeholder={t('captions.search')}
                onFocus={() => setTab('clips')}
                onChange={(e) => search(e.target.value)}
              />
              <div>
                {filtered.map(({ clip: c, caption, basis }) => (
                  <button
                    key={c.file}
                    aria-pressed={file === c.file}
                    title={c.name}
                    disabled={!model}
                    onClick={() => choose(c.file, singleClip(c.file, c.duration))}
                  >
                    <span>{clean(c)}</span>
                    <small
                      className="motion-caption"
                      title={t(basis === 'name' ? 'captions.derived' : 'captions.info')}
                    >
                      {caption}
                    </small>
                    <small>
                      {c.source} · {c.duration.toFixed(1)} s
                    </small>
                  </button>
                ))}
                {choices.length > 0 && !filtered.length && <small>{t('browser.none')}</small>}
              </div>
            </>
          )}
        </aside>
      </div>
      <footer>
        <button
          className="cs-primary"
          disabled={!duration}
          aria-label={t(playing ? 'cutscene.pause' : 'cutscene.play')}
          onClick={() => playback?.toggle()}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <button
          disabled={!player}
          aria-label={t('performance.rewind')}
          title={t('performance.rewind')}
          onClick={() => playback?.seek(0)}
        >
          <RotateCcwIcon />
        </button>
        <span className="cb-clip-name">
          {playback?.pending
            ? t('browser.loadingClip')
            : playback?.title || (current ? clean(current) : file ? title(file) : '')}
        </span>
        <input
          className="cs-grow"
          aria-label={t('cutscene.seek')}
          type="range"
          min={0}
          max={duration}
          step={0.001}
          value={time}
          disabled={!duration}
          onChange={(e) => playback?.seek(e.target.valueAsNumber)}
        />
        <output>
          {time.toFixed(1)} / {duration.toFixed(1)} s
        </output>
        <button
          disabled={!player}
          aria-pressed={player?.loop ?? false}
          onClick={() => {
            if (player) {
              player.loop = !player.loop;
              redraw();
            }
          }}
        >
          {t('performance.loop')}
        </button>
        <select
          aria-label={t('performance.speed')}
          value={playback?.rate ?? 1}
          onChange={(e) => playback?.speed(Number(e.target.value))}
        >
          {[0.25, 0.5, 0.75, 1, 1.5, 2].map((x) => (
            <option key={x} value={x}>
              {x}×
            </option>
          ))}
        </select>
      </footer>
    </>
  );
}
