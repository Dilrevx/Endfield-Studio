// Build a private, offline rehearsal from the same two cached catalog entries.
// Never ship the resulting HTML in desktop resources or version control.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const [cache, target] = process.argv.slice(2);
if (!cache || !target) throw Error('Usage: node scripts/export-rain.mjs <warfarin-cache> <output.html>');
const root = fileURLToPath(new URL('../', import.meta.url));
const catalog = JSON.parse(await readFile(resolve(cache, 'catalog-v8.json'), 'utf8'));
function asset(kind, file) {
  if (!/^[0-9a-f]{16}\.(?:bin|json)$/.test(file)) throw Error('Invalid catalog entry');
  return readFile(resolve(cache, kind, file));
}
const entry = resolve(root, 'src/rain-local.tsx');
const assets = { textures: {} };
for (const id of ['chr_0032_lizhiyan','chr_0036_jsspsi']) {
  const record = catalog.models[id];
  const clips = JSON.parse(await asset('data',record.clips));
  const { file } = clips.find(({name})=> name === (id.endsWith('lizhiyan')
    ? 'A_actor_lizhiyan_dialog_state_idle_loop' : 'A_actor_jsspsi_ui_overview_loop_01'));
  const model = await asset('models',record.model.glb);
  const { buffers } = JSON.parse(model.subarray(20,20 + model.readUInt32LE(12)));
  for (const { uri, byteLength } of buffers) {
    if (!uri || assets.textures[uri]) continue;
    const match = /^\.\.\/textures\/([a-f0-9]{16})(?:\.bin)?$/.exec(uri);
    if (!match) throw Error('Unsupported buffer ' + uri);
    const data = await asset('textures', match[1]+'.bin');
    if (data.length !== byteLength) throw Error('Incomplete texture ' + uri);
    assets.textures[uri] = data.toString('base64');
  }
  assets[id] = {
    model:model.toString('base64'),
    idle:(await asset('clips',file)).toString('base64'),
    face: JSON.parse(await asset('data', record.face)),
  };
}
const result = await build({
  root, configFile: false, logLevel:'error', esbuild:{jsx:'automatic'},
  define:{'process.env.NODE_ENV':'"production"'},
  build:{write:false, lib:{entry,formats:['es']}, target:'es2022',
    rollupOptions:{output:{inlineDynamicImports:true}}},
  plugins:[{name:'rain-local',
    resolveId(id) {if(id === entry) return id},
    load(id) {
      if (id !== entry) return;
      return `
        import { createRoot } from 'react-dom/client';
        import { LoadingManager } from 'three';
        import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
        import { catalogWebp } from './viewer/catalogWebp';
        import { bindCatalogModel } from './viewer/cutscene/binding';
        import { i18n } from './i18n';
        import RainPlay from './pages/viewer/RainPlay';
        const content = document.getElementById('actors');
        const assets = JSON.parse(content.textContent);
        content.remove();
        const manager = new LoadingManager().setURLModifier(uri => {
          const tex = assets.textures[uri];
          return tex ? 'data:application/octet-stream;base64,' + tex : uri;
        });
        const parse = (data) => new GLTFLoader(manager).register(catalogWebp)
          .parseAsync(Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer, '');
        async function source({character},light) {
          const {model, idle, face} = assets[character];
          const [gltf, motion] = await Promise.all([parse(model), parse(idle)]);
          const binding = await bindCatalogModel(gltf, {character,face:'embedded'}, face, light);
          return {binding, idle: motion.animations[0]};
        }
        i18n.changeLanguage('zh-CN');
        createRoot(document.getElementById('app')).render(<RainPlay source={source}/>);
      `;
    }
  }]
});
const {output} = result[0];
const code = output.find(o=>o.type==='chunk').code.replaceAll('</script','<\\/script');
const css = output.filter(o=>o.fileName.endsWith('.css')).map(o=>o.source).join('\n');
await writeFile(target, `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>雨停之前 · 诀与祀 | Endfield Studio</title>
<style>${css}body{margin:0}#app{height:100vh;height:100dvh;overflow:hidden}</style>
<body><div id="app"></div><script type="application/json" id="actors">${JSON.stringify(assets).replaceAll('<','\\u003c')}</script>
<script type="module">${code}</script></body></html>`);
