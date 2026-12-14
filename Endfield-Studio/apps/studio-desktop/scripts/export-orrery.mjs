// Run with Node 24+ which can import the TypeScript example directly.
import { writeFile } from 'node:fs/promises';
import { orrery } from './orrery.ts';

globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
await writeFile(process.argv[2] ?? 'Orrery.glb', new Uint8Array(await orrery()));
