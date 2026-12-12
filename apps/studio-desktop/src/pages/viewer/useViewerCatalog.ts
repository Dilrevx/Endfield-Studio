import { macDesktop } from '../../native/macos';
import { scanLibrary, type LocalLibrary } from '../../native/localViewer';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { call } from '../../rpc/client';
import { useAppStore } from '../../stores/appStore';
import type { DescribePackageParams, ViewerPackageItem } from './types';

export function useViewerCatalog({
  loadPackage,
  onError,
  onOpenInitialTab,
  onDropGlb,
}: {
  loadPackage: (
    params: DescribePackageParams,
    texSizeOverride?: number,
    displayLabel?: string,
  ) => Promise<unknown>;
  onError: (message: string) => void;
  onDropGlb?: (file: { path: string }) => void;
  onOpenInitialTab?: (tab: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const viewerTarget = useAppStore((s) => s.viewerTarget);
  const setViewerTarget = useAppStore((s) => s.setViewerTarget);

  const backend = useAppStore((s) => (macDesktop ? s.backendState : 'ready'));
  const [stageLibrary, setStageLibrary] = useState<LocalLibrary>();
  const [scanError, setScanError] = useState('');
  const [pathInput, setPathInput] = useState('');
  const [packages, setPackages] = useState<ViewerPackageItem[]>([]);
  const [loadingPackages, setLoadingPackages] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const refreshPackages = useCallback(() => {
    if (macDesktop && backend !== 'ready') return;
    setLoadingPackages(true);
    setScanError('');
    scanLibrary(i18n.language, macDesktop)
      .then((res) => {
        setPackages(res.packages ?? []);
        setStageLibrary(res.stage);
        setScanError(res.stage?.error ?? '');
      })
      .catch((error) => {
        setScanError(String(error));
        setPackages([]);
      })
      .finally(() => setLoadingPackages(false));
  }, [i18n.language, backend]);

  useEffect(() => {
    refreshPackages();
  }, [refreshPackages]);

  const pickFolder = useCallback(async () => {
    try {
      const res = await call<{ path: string }>('app.pickDirectory', {
        title: t('viewer.pickerTitle', '选择模组包'),
      });
      if (res.path) {
        void loadPackage({ path: res.path });
      }
    } catch (err) {
      onError(String(err));
    }
  }, [loadPackage, onError, t]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) {
      return;
    }
    let disposed = false;
    let unlisten: (() => void) | undefined;
    try {
      getCurrentWebviewWindow()
        .onDragDropEvent((event) => {
          if (disposed) return;
          if (event.payload.type === 'over') {
            setDragOver(true);
          } else if (event.payload.type === 'leave') {
            setDragOver(false);
          } else if (event.payload.type === 'drop') {
            setDragOver(false);
            const first = event.payload.paths?.[0];
            if (first && onDropGlb && /\.glb$/i.test(first)) {
              onDropGlb({ path: first });
            } else if (first) {
              void loadPackage({ path: first });
            }
          }
        })
        .then((fn) => {
          if (disposed) fn();
          else unlisten = fn;
        })
        .catch(() => undefined);
    } catch {
      // Non-Tauri context.
    }
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [loadPackage, onDropGlb]);

  useEffect(() => {
    if (!viewerTarget) {
      return;
    }
    const target = viewerTarget;
    setViewerTarget(null);
    if (target.initialTab) {
      onOpenInitialTab?.(target.initialTab);
    }
    void loadPackage(
      target.path
        ? { path: target.path, ...(target.ecosystem ? { ecosystem: target.ecosystem } : {}) }
        : { folder: target.folder, inMods: target.inMods ?? true },
    );
  }, [viewerTarget, setViewerTarget, loadPackage, onOpenInitialTab]);

  const loadPackageItem = useCallback(
    (item: ViewerPackageItem) => {
      const params: DescribePackageParams = item.npcAssembly
        ? { npcAssembly: item.npcAssembly }
        : item.prefab
          ? { prefab: item.prefab }
          : item.folderName
            ? { folder: item.folderName, inMods: item.inMods ?? true }
            : { path: item.path, ...(item.ecosystem ? { ecosystem: item.ecosystem } : {}) };
      const label = item.source === 'official' ? item.charDisplay || item.name : item.name;
      void loadPackage(params, undefined, label);
    },
    [loadPackage],
  );

  const loadManualPath = useCallback(
    (rawPath: string) => {
      void loadPackage({ path: rawPath.trim() });
    },
    [loadPackage],
  );

  return {
    packages,
    stageLibrary,
    scanError,
    loadingPackages,
    pathInput,
    setPathInput,
    dragOver,
    refreshPackages,
    pickFolder,
    pickerProps: {
      packages,
      loadingPackages,
      pathInput,
      onPathInputChange: setPathInput,
      onLoadPath: loadManualPath,
      onLoadPackageItem: loadPackageItem,
    },
  };
}
