import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { disposeTree, group } from './objects';

export type AssetKind = 'actor' | 'set' | 'story';

/** Only self-contained GLBs. Never resolve an asset author's URL against the desktop origin. */
export async function openAsset(file: File, kind: AssetKind) {
  const manager = new T.LoadingManager();
  manager.setURLModifier((url) => {
    if (/^(blob:|data:)/i.test(url)) return url;
    throw new Error('External GLB dependency');
  });
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength < 20 || new DataView(bytes).getUint32(0, true) !== 0x46546c67) {
    throw new Error('GLB 2.0');
  }
  const { scene, animations } = await new GLTFLoader(manager).parseAsync(bytes, '');
  const root = new T.Group();
  const normalized = group(root);
  normalized.add(scene);
  const cameras: T.PerspectiveCamera[] = [];
  const morphs = new Map<string, { weights: number[]; index: number; original: number }[]>();
  let override = '';
  function restore() {
    for (const entry of morphs.get(override) ?? []) entry.weights[entry.index] = entry.original;
  }
  scene.traverse((node) => {
    if (node instanceof T.PerspectiveCamera) cameras.push(node);
    if (node instanceof T.Mesh) {
      const weights = node.morphTargetInfluences;
      if (weights && kind !== 'set') {
        for (const [name, index] of Object.entries(node.morphTargetDictionary ?? {})) {
          if (!morphs.has(name)) morphs.set(name, []);
          morphs.get(name)!.push({ weights, index, original: weights[index] });
        }
      }
      node.castShadow = kind !== 'set';
      node.receiveShadow = true;
    }
  });
  // Move the container, never the animation target. Set and story imports preserve world coordinates.
  if (kind === 'actor') {
    const box = new T.Box3().setFromObject(scene);
    const size = box.getSize(new T.Vector3());
    if (box.isEmpty() || !Number.isFinite(size.y) || size.y <= 0) {
      disposeTree(root);
      throw new Error('Empty model');
    }
    const center = box.getCenter(new T.Vector3());
    normalized.position.set(-center.x, -box.min.y, -center.z);
    root.scale.setScalar(1.85 / size.y);
  }
  const mixer = new T.AnimationMixer(scene);
  let selected = -2;
  let actions: T.AnimationAction[] = [];
  const asset = {
    root,
    kind,
    name: file.name,
    cameras,
    animations,
    morphs: Array.from(morphs.keys()),
    get expression() {
      return override;
    },
    set expression(name: string) {
      restore();
      override = name;
      for (const entry of morphs.get(name) ?? []) entry.original = entry.weights[entry.index];
    },
    get selected() {
      return selected;
    },
    get duration() {
      return Math.max(0, ...actions.map((a) => a.getClip().duration));
    },
    choose(index: number) {
      asset.expression = '';
      mixer.stopAllAction();
      selected = index;
      const clips = index === -1 ? animations : animations.slice(index, index + 1);
      actions = clips.map((clip) => {
        const action = mixer.clipAction(clip);
        action.reset().setLoop(T.LoopOnce, 1).play();
        action.clampWhenFinished = true;
        action.paused = true;
        return action;
      });
    },
    sample(time: number) {
      restore();
      for (const action of actions) action.time = Math.min(time, action.getClip().duration);
      mixer.update(0);
      // Let the animation keep evaluating while a manual expression is held.
      for (const entry of morphs.get(override) ?? []) {
        entry.original = entry.weights[entry.index];
        entry.weights[entry.index] = 1;
      }
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
      disposeTree(root);
    },
  };
  asset.choose(kind === 'actor' ? 0 : -1);
  return asset;
}
export type StageAsset = Awaited<ReturnType<typeof openAsset>>;
