// Safari can't make WebP pictures. It gives a PNG instead, which is nearly 20 times bigger for a photo.
// This encoder (libwebp as WebAssembly, 280 KB) is loaded only there, the first time it is needed.
import { Asset } from 'expo-asset';
import { toBase64 } from './boxes';

type Encoder = { encode: (rgba: Uint8ClampedArray, w: number, h: number, options: object) => Uint8Array | null };

const QUALITY = 85;
// Every field must be there. These are the encoder's own defaults, apart from the quality.
const OPTIONS = {
  quality: QUALITY, target_size: 0, target_PSNR: 0, method: 4, sns_strength: 50, filter_strength: 60, filter_sharpness: 0,
  filter_type: 1, partitions: 0, segments: 4, pass: 1, show_compressed: 0, preprocessing: 0, autofilter: 0, partition_limit: 0,
  alpha_compression: 1, alpha_filtering: 1, alpha_quality: 100, lossless: 0, exact: 0, image_hint: 0, emulate_jpeg_size: 0,
  thread_level: 0, low_memory: 0, near_lossless: 100, use_delta_palette: 0, use_sharp_yuv: 0,
};

let encoder: Promise<Encoder> | null = null;
const loadEncoder = () =>
  (encoder ??= (async () => {
    const { default: factory } = await import('@jsquash/webp/codec/enc/webp_enc.js');
    const file = await fetch(Asset.fromModule(require('@jsquash/webp/codec/enc/webp_enc.wasm')).uri);
    const module = await WebAssembly.compile(await file.arrayBuffer());
    return (await factory({
      noInitialRun: true,
      instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) => {
        const instance = new WebAssembly.Instance(module, imports);
        done(instance);
        return instance.exports;
      },
    })) as unknown as Encoder;
  })().catch((e) => {
    encoder = null;
    throw e;
  }));

/** A small data: URI with see-through parts. If nothing can make a WebP, it is a PNG. */
export async function canvasToWebp(canvas: HTMLCanvasElement): Promise<string> {
  const own = canvas.toDataURL('image/webp', QUALITY / 100);
  if (own.startsWith('data:image/webp')) return own;
  try {
    const { encode } = await loadEncoder();
    const px = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    const out = encode(px.data, px.width, px.height, OPTIONS);
    if (out?.length) return `data:image/webp;base64,${toBase64(out)}`;
  } catch (e) {
    console.warn('qpid: the WebP encoder failed, using a PNG', e);
  }
  return own;
}
