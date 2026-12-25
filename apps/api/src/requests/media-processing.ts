import sharp from 'sharp';
import { detectFileType } from '../storage/file-type';

export const PHOTO_MAX_EDGE = 1600;
export const THUMB_MAX_EDGE = 400;
/** Refuses decompression bombs before decoding (≈ 50 MP). */
const MAX_INPUT_PIXELS = 50_000_000;

export interface ProcessedPhoto {
  main: Buffer;
  thumb: Buffer;
  width: number;
  height: number;
}

/**
 * Accepts JPEG/PNG/WebP (checked by content), applies the EXIF orientation, shrinks it and re-encodes it to WebP.
 * Re-encoding drops every metadata block (EXIF GPS, camera serials, ICC/XMP), so no location leaks from photos.
 * Returns null when the bytes are not an allowed image or cannot be decoded.
 */
export async function processPhoto(input: Buffer): Promise<ProcessedPhoto | null> {
  const type = detectFileType(input);
  if (!type || type.mime === 'application/pdf') return null;
  try {
    const base = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' }).rotate();
    const { data: main, info } = await base
      .clone()
      .resize({ width: PHOTO_MAX_EDGE, height: PHOTO_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 75 })
      .toBuffer({ resolveWithObject: true });
    const thumb = await base
      .clone()
      .resize({ width: THUMB_MAX_EDGE, height: THUMB_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 70 })
      .toBuffer();
    return { main, thumb, width: info.width, height: info.height };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Short videos (MP4 / QuickTime). Not transcoded in the MVP: the container is parsed to read the duration
// and every metadata box (`udta`, `meta`) is renamed to `free` (which players skip) and zero-filled. This removes the
// GPS position phones store there (©xyz / com.apple.quicktime.location) without touching the media data.
// ---------------------------------------------------------------------------

export interface ProcessedVideo {
  data: Buffer;
  mime: 'video/mp4' | 'video/quicktime';
  ext: 'mp4' | 'mov';
  durationSec: number;
}

interface Box {
  type: string;
  start: number;
  headerSize: number;
  end: number;
}

function* boxes(buf: Buffer, from: number, to: number): Generator<Box> {
  let pos = from;
  while (pos + 8 <= to) {
    let size = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    let headerSize = 8;
    if (size === 1) {
      if (pos + 16 > to) throw new Error('truncated box');
      const big = buf.readBigUInt64BE(pos + 8);
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('box too large');
      size = Number(big);
      headerSize = 16;
    } else if (size === 0) {
      size = to - pos;
    }
    if (size < headerSize || pos + size > to) throw new Error('invalid box size');
    yield { type, start: pos, headerSize, end: pos + size };
    pos += size;
  }
}

/** Turns a box into padding: players skip `free`, and zeroing the payload makes the old content unrecoverable. */
function erase(buf: Buffer, b: Box): void {
  buf.write('free', b.start + 4, 'latin1');
  buf.fill(0, b.start + b.headerSize, b.end);
}

/** Containers inside `moov` that can hold metadata boxes. */
const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'edts']);
const METADATA = new Set(['udta', 'meta']);

export function processVideo(input: Buffer, maxSeconds: number): ProcessedVideo | { error: 'video_type_not_allowed' | 'video_too_long' } {
  if (input.length < 12 || input.toString('latin1', 4, 8) !== 'ftyp') return { error: 'video_type_not_allowed' };
  const brand = input.toString('latin1', 8, 12);
  const isQuickTime = brand === 'qt  ';
  const data = Buffer.from(input); // never mutate the caller's buffer
  let duration: number | null = null;

  const walk = (from: number, to: number, depth: number): void => {
    if (depth > 6) throw new Error('nesting too deep');
    for (const b of boxes(data, from, to)) {
      if (depth > 0 && METADATA.has(b.type)) {
        erase(data, b);
        continue;
      }
      if (b.type === 'mvhd' && depth === 1) {
        const p = b.start + b.headerSize;
        const version = data[p];
        if (version === 1) {
          const timescale = data.readUInt32BE(p + 20);
          const units = Number(data.readBigUInt64BE(p + 24));
          duration = timescale ? units / timescale : null;
        } else {
          const timescale = data.readUInt32BE(p + 12);
          const units = data.readUInt32BE(p + 16);
          duration = timescale ? units / timescale : null;
        }
      }
      if (b.type === 'moov' || (depth > 0 && CONTAINERS.has(b.type))) walk(b.start + b.headerSize, b.end, depth + 1);
      else if (depth === 0 && METADATA.has(b.type)) erase(data, b);
    }
  };

  try {
    walk(0, data.length, 0);
  } catch {
    return { error: 'video_type_not_allowed' };
  }
  if (duration === null || !Number.isFinite(duration)) return { error: 'video_type_not_allowed' };
  if (duration > maxSeconds + 0.5) return { error: 'video_too_long' };
  return {
    data,
    mime: isQuickTime ? 'video/quicktime' : 'video/mp4',
    ext: isQuickTime ? 'mov' : 'mp4',
    durationSec: Math.round(duration),
  };
}
