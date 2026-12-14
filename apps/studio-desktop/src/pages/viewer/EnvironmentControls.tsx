import { useEffect, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { localGlb } from '../../native/localViewer';
import { macDesktop } from '../../native/macos';
import { pickFile } from '../../native/pickers';
import type { StageHost } from '../../viewer/EffScene';
import { CatalogEnvironment, type SetChoice } from '../../viewer/cutscene/environment';

export function EnvironmentControls({ host }: { host: StageHost }) {
  const { t } = useTranslation();
  const [stage, setStage] = useState<CatalogEnvironment>();
  const [error, setError] = useState('');
  const [, redraw] = useReducer((n) => n + 1, 0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const set = new CatalogEnvironment(host);
    setStage(set);
    return () => set.dispose();
  }, [host]);
  const pick = useRef(0);
  useEffect(
    () => () => {
      pick.current++;
    },
    [host],
  );
  if (!stage) return null;
  const change = (choice: SetChoice) => {
    pick.current++;
    setError('');
    void stage
      .change(choice)
      .catch((e) => setError(String(e)))
      .finally(redraw);
    redraw();
  };
  const importSet = async () => {
    if (!macDesktop) return input.current?.click();
    const id = ++pick.current;
    try {
      const { path } = await pickFile({
        title: t('browser.localSet'),
        filter: 'GLB (*.glb)|*.glb',
      });
      if (!path || id !== pick.current) return;
      const file = await localGlb(path);
      if (id === pick.current) change(file);
    } catch (e) {
      if (id === pick.current) setError(String(e));
    }
  };
  const presets = ['plain', 'studio', 'day', 'night'] as const;
  const active = stage.choice;
  return (
    <details name="catalog-tools" className="cs-light cs-environment">
      <summary>{t('browser.environment')}</summary>
      <div>
        {presets.map((choice) => (
          <button key={choice} aria-pressed={active === choice} onClick={() => change(choice)}>
            {t('browser.sets.' + choice)}
          </button>
        ))}
        <input
          hidden
          type="file"
          accept=".glb"
          ref={input}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) change(file);
          }}
        />
        <button
          className="cs-wide"
          onClick={() => void importSet()}
          aria-pressed={typeof active !== 'string'}
        >
          {typeof active === 'string' ? t('browser.localSet') : active.name}
        </button>
        {stage.pending && <progress className="cs-wide" aria-label={t('cutscene.loading')} />}
        {error && (
          <small className="cs-wide" role="alert">
            {t('browser.setError')} {error}
          </small>
        )}
        {(active === 'day' || active === 'night') && (
          <label className="cs-wide">
            <input
              type="checkbox"
              checked={stage.effects}
              onChange={(e) => {
                stage.effects = e.target.checked;
                stage.sample(stage.time);
                redraw();
              }}
            />
            {t('browser.ambientFx')}
          </label>
        )}
        {active !== 'plain' && (
          <>
            {(
              [
                ['yaw', -180, 180, 1],
                ['height', -3, 3, 0.01],
                ['scale', 0.1, 5, 0.05],
              ] as const
            ).map(([field, min, max, step]) => (
              <label key={field}>
                {t('browser.sets.' + field)}
                <output>{field === 'yaw' ? stage[field] + '°' : stage[field].toFixed(2)}</output>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={stage[field]}
                  onChange={(e) => {
                    stage[field] = e.target.valueAsNumber;
                    stage.place();
                    redraw();
                  }}
                />
              </label>
            ))}
            <button
              className="cs-wide"
              onClick={() => {
                stage.height = stage.yaw = 0;
                stage.scale = 1;
                stage.center();
                redraw();
              }}
            >
              {t('browser.alignSet')}
            </button>
          </>
        )}
      </div>
    </details>
  );
}
