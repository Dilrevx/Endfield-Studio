import { expect, it, vi } from 'vitest';
import type { GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { TextureLoader } from 'three';
import { catalogWebp, packedTexture } from './catalogWebp';

it('preserves hidden RGB and nonzero offsets in packed WebP image data', () => {
  const bytes = new Uint8ClampedArray([0, 177, 31, 255, 0, 93, 117, 64, 7, 0]);
  const texture = packedTexture({ data: bytes.subarray(1, 9), width: 2, height: 1 } as ImageData);
  expect(Array.from(texture.image.data ?? [])).toEqual([177, 31, 255, 0, 93, 117, 64, 7]);
  expect(texture.premultiplyAlpha).toBe(false);
  expect(texture.flipY).toBe(false);
  texture.dispose();
});

it('uses the byte decoder for embedded WebP while preserving normal glTF routing', () => {
  const webp = (source: number) => ({ extensions: { EXT_texture_webp: { source } } });
  const parser = {
    options: {},
    json: {
      textures: [webp(0), webp(1), { source: 2 }],
      images: [{ bufferView: 0 }, { uri: 'external.webp' }, { bufferView: 1 }],
    },
    textureLoader: new TextureLoader(),
    loadTextureImage: vi.fn(),
  };
  const plugin = catalogWebp(parser as unknown as GLTFParser);
  plugin.loadTexture!(0);
  expect(parser.loadTextureImage.mock.calls[0][2]).not.toBe(parser.textureLoader);
  plugin.loadTexture!(1);
  expect(parser.loadTextureImage).toHaveBeenLastCalledWith(1, 1, parser.textureLoader);
  expect(plugin.loadTexture!(2)).toBeNull();
  expect(parser.loadTextureImage).toHaveBeenCalledTimes(2);
});
