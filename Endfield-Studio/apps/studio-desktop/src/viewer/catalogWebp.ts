import decode, { init } from '@jsquash/webp/decode.js';
import decoderUrl from '@jsquash/webp/codec/dec/webp_dec.wasm?url';
import { DataTexture, Loader } from 'three';
import type { GLTFLoaderPlugin, GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js';

let ready: Promise<void> | undefined;

/** WebKit's image upload can premultiply and destroy RGB under zero alpha.
 * The catalog uses all four channels independently (iris, matcap, hair, etc.).
 * Decode straight RGBA into a byte texture without going through a canvas. */
export function packedTexture(image: ImageData) {
  const bytes = new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength);
  const texture = new DataTexture(bytes, image.width, image.height);
  texture.needsUpdate = true;
  return texture;
}

class PackedWebpLoader extends Loader<DataTexture> {
  override load(
    url: string,
    onLoad: (texture: DataTexture) => void,
    _onProgress?: (event: ProgressEvent) => void,
    onError?: (err: unknown) => void,
  ) {
    ready ??= fetch(decoderUrl)
      .then((r) => r.arrayBuffer())
      .then((wasmBinary) => init({ wasmBinary }))
      .catch((err) => {
        ready = undefined;
        throw err;
      });
    void Promise.all([ready, fetch(url).then((r) => r.arrayBuffer())])
      .then(([, bytes]) => decode(bytes))
      .then(packedTexture)
      .then(onLoad, onError);
  }
}

/** Keep GLTFLoader's sampler, cache, buffer-view and URI handling intact. */
export function catalogWebp(parser: GLTFParser): GLTFLoaderPlugin {
  const name = 'EXT_texture_webp';
  const loader = new PackedWebpLoader(parser.options.manager);
  return {
    name,
    loadTexture(index) {
      const source = parser.json.textures[index]?.extensions?.[name]?.source;
      if (source == null) return null;
      const embedded = parser.json.images[source]?.bufferView != null;
      return parser.loadTextureImage(index, source, embedded ? loader : parser.textureLoader);
    },
  };
}
