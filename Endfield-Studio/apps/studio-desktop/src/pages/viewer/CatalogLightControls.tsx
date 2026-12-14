import { useLayoutEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { StageHost } from '../../viewer/EffScene';
import { CatalogLighting, defaultCatalogLight } from '../../viewer/cutscene/catalogLighting';

export function useCatalogLighting(host: StageHost | undefined, character: string) {
  const rig = useMemo(() => new CatalogLighting(character), [character]);
  useLayoutEffect(() => {
    if (!host) return;
    host.catalogLighting = rig;
    return () => {
      if (host.catalogLighting === rig) delete host.catalogLighting;
    };
  }, [host, rig]);
  return rig;
}

export function CatalogLightControls({ rig }: { rig: CatalogLighting }) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState(rig.settings);
  const change = (next: Partial<typeof settings>) => {
    rig.settings = { ...rig.settings, ...next };
    setSettings(rig.settings);
  };
  return (
    <details name="catalog-tools" className="cs-light">
      <summary>{t('browser.lighting')}</summary>
      <div>
        <label>
          <input
            type="checkbox"
            checked={settings.shadows}
            onChange={(e) => change({ shadows: e.target.checked })}
          />
          {t('browser.selfShadows')}
        </label>
        <label>
          <input
            type="checkbox"
            checked={settings.rim}
            onChange={(e) => change({ rim: e.target.checked })}
          />
          {t('browser.rimLight')}
        </label>
        <label>
          {t('browser.ambient')}
          <output>{Math.round(settings.ambient * 100)}%</output>
          <input
            type="range"
            min="0"
            max="2"
            step="0.05"
            value={settings.ambient}
            onChange={(e) => change({ ambient: e.target.valueAsNumber })}
          />
        </label>
        <label>
          {t('browser.lightYaw')}
          <output>{settings.yaw}°</output>
          <input
            type="range"
            min="-180"
            max="180"
            step="1"
            value={settings.yaw}
            onChange={(e) => change({ yaw: e.target.valueAsNumber })}
          />
        </label>
        <button onClick={() => change(defaultCatalogLight)}>{t('browser.resetLight')}</button>
      </div>
    </details>
  );
}
