import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as T from 'three';
import { FolderIcon, PauseIcon, PlayIcon, ViewerIcon } from '../../components/Icons';
import { studioFileUrl } from '../../files/studioFileUrl';
import { call } from '../../rpc/client';
import type { CatalogCharacter, CatalogClip } from '../../rpc/schema';
import { EffScene, type StageHost } from '../../viewer/EffScene';
import { assetUrl, readModel, readMotion, type Binding } from '../../viewer/cutscene/binding';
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

/** Inspect a source model and its existing clips, fetching just the selected clip. */
function ModelView({ entry }: { entry: CatalogCharacter }) {
  const { t } = useTranslation();
  const [host, setHost] = useState<StageHost>();
  const rig = useCatalogLighting(host, entry.id);
  const [overview, setOverview] = useState<number[]>();
  const [reference, setReference] = useState(false);
  const [model, setModel] = useState<Binding>();
  const [choices, setChoices] = useState<CatalogClip[]>([]);
  const [file, choose] = useState('');
  const [query, search] = useState('');
  const [error, fail] = useState('');
  const [loadingClip, setLoading] = useState(false);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [retry, setRetry] = useState(0);
  const clock = useRef({ time: 0, playing: false });
  const reset = useRef<(portrait?: boolean) => void>(() => {});
  const current = choices.find((c) => c.file === file);

  useEffect(() => {
    if (!host) return;
    let live = true;
    let instance: Binding | undefined;
    setModel(undefined);
    setChoices([]);
    setDuration(0);
    fail('');
    const { camera, controls } = host;
    controls.minDistance = 0.15;
    controls.maxDistance = 24;
    // Keep the original rig transforms. Framing changes only the orbit camera.
    camera.fov = 29;
    camera.updateProjectionMatrix();
    // The overview pose is optional. Missing metadata must never block the model.
    if (entry.camera) {
      void assetUrl('data', entry.camera)
        .then((url) => fetch(url))
        .then((response) => response.json())
        .then((metadata) => {
          const pose = metadata?.pages?.poses?.overview;
          if (
            live &&
            Array.isArray(pose) &&
            pose.length === 8 &&
            pose.every(Number.isFinite) &&
            pose[7] > 0 &&
            pose[7] < 155 &&
            Math.hypot(...pose.slice(3, 7)) > 0
          ) {
            setOverview(pose);
          }
        })
        .catch(() => {
          if (live) setOverview(undefined);
        });
    }
    void readModel({ model: entry.model, character: entry.id }, rig)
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
        const clips = result.clips;
        setChoices(clips);
        choose(
          (clips.find(idle) ?? clips.find((c) => c.loop && c.name.includes('idle')) ?? clips[0])
            ?.file ?? '',
        );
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
      setReference(false);
      camera.fov = 29;
      camera.updateProjectionMatrix();
      model.root.updateMatrixWorld(true);
      const box = new T.Box3().setFromObject(model.root, true);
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
    if (!host || !model || !file) return;
    let live = true;
    setLoading(true);
    setTime(0);
    setDuration(0);
    setPlaying(false);
    void readMotion(file)
      .then((clip) => {
        if (!live) return;
        const clips = new Map([[file, clip]]);
        const state = { time: 0, playing: true };
        clock.current = state;
        const actor = { idle: file };
        model.sample(0, clips, actor, undefined, '', 0);
        reset.current();
        setDuration(clip.duration);
        setPlaying(true);
        let delta = 0;
        host.frame = (dt) => {
          if (state.playing) {
            state.time = (state.time + dt) % (clip.duration || 1);
            model.advanceEffects(dt);
          }
          model.sample(state.time, clips, actor, undefined, '', 0);
          delta += dt;
          if (delta > 0.08) {
            setTime(state.time);
            delta = 0;
          }
        };
      })
      .catch((e) => {
        if (live) fail(String(e));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
      host.frame = undefined;
    };
  }, [host, model, file]);

  const useOverviewPose = () => {
    if (!host || !overview) return;
    const { camera, controls } = host;
    camera.position.fromArray(overview);
    camera.quaternion.fromArray(overview, 3).normalize();
    const half = T.MathUtils.degToRad(overview[7] / 2);
    camera.fov = T.MathUtils.radToDeg(
      2 * Math.atan(Math.tan(half) * Math.max(1, 16 / 9 / camera.aspect)),
    );
    camera.updateProjectionMatrix();
    const forward = camera.getWorldDirection(new T.Vector3());
    controls.target.copy(camera.position).addScaledVector(forward, camera.position.length());
    controls.update();
    setReference(true);
  };

  const filtered = choices.filter((c) =>
    (c.name + ' ' + c.source)
      .toLowerCase()
      .replaceAll('_', ' ')
      .includes(query.toLowerCase().replaceAll('_', ' ').trim()),
  );
  return (
    <>
      <div className="cs-work">
        <div className={reference ? 'cs-screen cb-studio cb-overview' : 'cs-screen cb-studio'}>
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
          <div className="cb-tools">
            {overview && (
              <button
                disabled={!model || loadingClip}
                aria-pressed={reference}
                onClick={useOverviewPose}
              >
                {t('browser.overviewCamera')}
              </button>
            )}
            <button disabled={!model} onClick={() => reset.current()}>
              {t('browser.fit')}
            </button>
            <button disabled={!model} onClick={() => reset.current(true)}>
              {t('browser.portrait')}
            </button>
          </div>
          <span className="cb-hint">{t('browser.rosterTip')}</span>
        </div>
        <aside className="cb-clips">
          <strong>
            {t('browser.motions')} · {choices.length}
          </strong>
          <input
            type="search"
            value={query}
            placeholder={t('browser.search')}
            onChange={(e) => search(e.target.value)}
          />
          <div>
            {filtered.map((c) => (
              <button
                key={c.file}
                aria-pressed={file === c.file}
                title={c.name}
                onClick={() => {
                  fail('');
                  choose(c.file);
                }}
              >
                <span>{clean(c)}</span>
                <small>
                  {c.source} · {c.duration.toFixed(1)} s
                </small>
              </button>
            ))}
            {choices.length > 0 && !filtered.length && <small>{t('browser.none')}</small>}
          </div>
        </aside>
      </div>
      <footer>
        <button
          className="cs-primary"
          disabled={!duration}
          aria-label={t(playing ? 'cutscene.pause' : 'cutscene.play')}
          onClick={() => {
            clock.current.playing = !playing;
            setPlaying(!playing);
          }}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <span className="cb-clip-name">
          {loadingClip ? t('browser.loadingClip') : current && clean(current)}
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
          onChange={(e) => {
            const value = Math.min(e.target.valueAsNumber, duration - 0.0001);
            clock.current.time = value;
            setTime(value);
          }}
        />
        <output>
          {time.toFixed(1)} / {duration.toFixed(1)} s
        </output>
      </footer>
    </>
  );
}
