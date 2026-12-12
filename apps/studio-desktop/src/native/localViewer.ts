import { invoke } from '@tauri-apps/api/core';
import { call } from '../rpc/client';
import type { ViewerPackageItem } from '../pages/viewer/types';

export interface LocalLibrary {
  path: string;
  files: { path: string; name: string }[];
  error: string;
}
export type LastSource = { kind: 'actor' | 'story' | 'package'; path: string };
const key = 'studio.mac.lastSource.v1';

export function scanLibrary(language: string, localOnly: boolean) {
  return call<{ packages: ViewerPackageItem[]; stage?: LocalLibrary }>('viewer.listPackages', {
    language,
    localOnly,
  });
}

export function lastSource(): LastSource | null {
  try {
    const source = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (
      !source ||
      !['actor', 'story', 'package'].includes(source.kind) ||
      typeof source.path !== 'string' ||
      !source.path.startsWith('/')
    )
      return null;
    if (source.kind !== 'package' && !/\.glb$/i.test(source.path)) return null;
    return { kind: source.kind, path: source.path };
  } catch {
    return null;
  }
}

export function rememberSource(source: LastSource | null) {
  try {
    if (source) localStorage.setItem(key, JSON.stringify(source));
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export async function localGlb(path: string) {
  const bytes = await invoke<ArrayBuffer>('stage_read_glb', { path });
  return new File([bytes], path.split('/').pop() || 'scene.glb', { type: 'model/gltf-binary' });
}
