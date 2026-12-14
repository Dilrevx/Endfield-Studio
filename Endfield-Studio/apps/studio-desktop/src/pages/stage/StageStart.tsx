import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { FilmIcon, FolderIcon, PlayIcon, RefreshIcon, ViewerIcon } from '../../components/Icons';
import { useAppStore } from '../../stores/appStore';
import type { useViewerCatalog } from '../viewer/useViewerCatalog';

interface Props {
  catalog: ReturnType<typeof useViewerCatalog>;
  busy: boolean;
  error: string;
  dropped?: string;
  cancelDrop: () => void;
  open: (kind: 'actor' | 'story', path?: string) => void;
  packages: () => void;
  demo: () => void;
}

export function StageStart({ catalog, busy, error, dropped, cancelDrop, open, packages, demo }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const backend = useAppStore((s) => s.backendState);
  const [path, setPath] = useState('');
  const files = catalog.stageLibrary?.files ?? [];
  const selected = dropped || files.find((f) => f.path === path)?.path;
  const fail =
    error || catalog.scanError || (backend === 'degraded' ? t('localViewer.backendError') : '');
  return (
    <section className="es-start">
      <div className="es-start-main">
        <div className="es-eyebrow">
          <span />
          {t('localViewer.badge')}
        </div>
        <h1>{t('localViewer.welcome')}</h1>
        <p>{t('localViewer.intro')}</p>
        {dropped && (
          <div className="es-start-source">
            <b>{dropped.split('/').pop()}</b>
            <button onClick={cancelDrop}>{t('localViewer.cancel')}</button>
          </div>
        )}
        {!dropped && files.length > 0 && (
          <select
            aria-label={t('localViewer.file')}
            value={selected ?? ''}
            onChange={(e) => setPath(e.target.value)}
          >
            <option value="">{t('localViewer.file')}</option>
            {files.map((f) => (
              <option key={f.path} value={f.path}>
                {f.name}
              </option>
            ))}
          </select>
        )}
        <div className="es-start-choices">
          {(['actor', 'story'] as const).map((role) => (
            <button key={role} disabled={busy} onClick={() => open(role, selected)}>
              {role === 'actor' ? <ViewerIcon size={24} /> : <FilmIcon size={24} />}
              <strong>{t('localViewer.' + role)}</strong>
              <small>{t('localViewer.' + role + 'Hint')}</small>
            </button>
          ))}
        </div>
        <div className="es-start-row">
          <button disabled={busy || backend !== 'ready'} onClick={packages}>
            <FolderIcon />
            {t('localViewer.package')}
          </button>
          <button disabled={busy} onClick={demo}>
            <PlayIcon />
            {t('localViewer.sample')}
          </button>
        </div>
        {busy && <p role="status">{t('performance.loading')}</p>}
        {fail && <div role="alert">{fail}</div>}
      </div>
      <div className="es-start-bottom">
        <div className="es-start-row">
          <button
            disabled={catalog.loadingPackages || backend !== 'ready'}
            title={t('localViewer.recheck')}
            aria-label={t('localViewer.recheck')}
            onClick={catalog.refreshPackages}
          >
            <RefreshIcon size={15} />
          </button>
          <span>
            {backend !== 'ready'
              ? t('backend.' + backend)
              : catalog.loadingPackages
                ? t('localViewer.checking')
                : t('localViewer.summary', { count: catalog.packages.length, files: files.length })}
          </span>
        </div>
        <button onClick={() => void navigate({ to: '/deps' })}>{t('localViewer.settings')} ↗</button>
      </div>
    </section>
  );
}
