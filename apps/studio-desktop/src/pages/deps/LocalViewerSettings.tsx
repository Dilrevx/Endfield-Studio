import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { Button, Text } from '@fluentui/react-components';
import { invoke } from '@tauri-apps/api/core';
import { StatusPill, StudioCard } from '../../components/StudioPrimitives';
import { lastSource, rememberSource, scanLibrary, type LocalLibrary } from '../../native/localViewer';
import { useAppStore } from '../../stores/appStore';

function testWebGL() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2');
  if (!gl) return false;
  const ok = !gl.isContextLost();
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return ok;
}

export function LocalViewerSettings() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const backend = useAppStore((s) => s.backendState);
  const info = useAppStore((s) => s.info);
  const [source, setSource] = useState(lastSource);
  const [refresh, setRefresh] = useState(0);
  const [library, setLibrary] = useState<LocalLibrary>();
  const [count, setCount] = useState(0);
  const [webgl, setWebgl] = useState<boolean>();
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  useEffect(() => {
    setActionError('');
    setWebgl(testWebGL());
    if (backend !== 'ready') return;
    let live = true;
    setLibrary(undefined);
    setError('');
    scanLibrary(i18n.language, true)
      .then(({ packages, stage }) => {
        if (!live) return;
        setCount(packages.length);
        setLibrary(stage);
        setError(stage?.error ?? '');
      })
      .catch((err) => {
        if (live) setError(String(err));
      });
    return () => {
      live = false;
    };
  }, [refresh, i18n.language, backend]);
  const row = (title: string, detail: string, ok: boolean | undefined) => (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 16,
        padding: '15px 0',
        borderTop: '1px solid var(--studio-border)',
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <strong>{title}</strong>
        {detail && (
          <div
            style={{
              marginTop: 5,
              color: 'var(--studio-text-muted)',
              overflowWrap: 'anywhere',
              userSelect: 'text',
            }}
          >
            {detail}
          </div>
        )}
      </div>
      <StatusPill tone={ok === undefined ? 'neutral' : ok ? 'success' : 'warning'}>
        {t(ok === undefined ? 'localViewer.checking' : ok ? 'localViewer.ready' : 'localViewer.issue')}
      </StatusPill>
    </div>
  );
  const available = backend === 'ready' && !!library && !error;
  return (
    <>
      {actionError && <div role="alert">{actionError}</div>}
      <StudioCard padding="20px 24px">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
          <div style={{ flex: 1 }}>
            <Text as="h2" size={500} weight="semibold" style={{ margin: 0 }}>
              {t('localViewer.title')}
            </Text>
            <div style={{ marginTop: 6, color: 'var(--studio-text-muted)' }}>
              {t('localViewer.note')}
            </div>
          </div>
          <Button onClick={() => setRefresh((i) => i + 1)}>{t('localViewer.recheck')}</Button>
          <Button appearance="primary" onClick={() => void navigate({ to: '/stage' })}>
            {t('localViewer.toStage')}
          </Button>
        </div>
        {row(
          t('localViewer.graphics'),
          webgl ? 'WebGL 2 · WKWebView' : t('localViewer.glError'),
          webgl,
        )}
        {row(
          t('localViewer.service'),
          info ? 'Studio ' + info.version + ' · Python ' + info.python : t('backend.' + backend),
          backend === 'connecting' ? undefined : backend === 'ready',
        )}
        {row(
          t('localViewer.library'),
          error || library?.path || t('backend.' + backend),
          error || backend === 'degraded' ? false : available || undefined,
        )}
        {available && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ flex: 1 }}>
              <div>{t('localViewer.summary', { count, files: library.files.length })}</div>
              <div style={{ marginTop: 6, color: 'var(--studio-text-muted)' }}>
                {t('localViewer.folderHint')}
              </div>
            </div>
            <Button
              onClick={() =>
                void invoke('open_path', { path: library.path }).catch((e) => setActionError(String(e)))
              }
            >
              {t('localViewer.folder')}
            </Button>
          </div>
        )}
      </StudioCard>
      <StudioCard padding="18px 24px" style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <strong>{t('localViewer.startup')}</strong>
          <div style={{ marginTop: 7, overflowWrap: 'anywhere', color: 'var(--studio-text-muted)' }}>
            {source?.path ?? t('localViewer.startEmpty')}
          </div>
          <div style={{ marginTop: 4, color: 'var(--studio-text-muted)' }}>
            {t('localViewer.remember')}
          </div>
        </div>
        {source && (
          <Button
            onClick={() => {
              if (rememberSource(null)) setSource(null);
              else setActionError(t('localViewer.saveError'));
            }}
          >
            {t('localViewer.forget')}
          </Button>
        )}
      </StudioCard>
    </>
  );
}
