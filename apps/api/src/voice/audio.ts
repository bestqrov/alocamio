import { AUDIO_MAX_SECONDS } from '@alocamio/shared';
import { processVideo } from '../requests/media-processing';

export interface CheckedAudio {
  data: Buffer;
  mime: 'audio/webm' | 'audio/ogg' | 'audio/mp4';
  ext: 'webm' | 'ogg' | 'm4a';
  durationSec: number | null;
}
export type AudioError = 'audio_type_not_allowed' | 'audio_too_long';

/** Duration of an Ogg Opus stream: the last page's granule position counts 48 kHz samples. Null for other codecs. */
function oggOpusSeconds(buf: Buffer): number | null {
  if (buf.length < 36 || buf.toString('latin1', 28, 36) !== 'OpusHead') return null;
  const preSkip = buf.readUInt16LE(28 + 10);
  const last = buf.lastIndexOf('OggS', buf.length - 27, 'latin1');
  if (last < 0 || buf[last + 4] !== 0) return null;
  const granule = buf.readBigInt64LE(last + 6);
  if (granule <= 0n) return null;
  return Math.max(0, Number(granule) - preSkip) / 48_000;
}

/**
 * Accepts what browsers' MediaRecorder and phone recorders produce: WebM, Ogg, and MP4/M4A (checked by content).
 * MP4 metadata boxes (where phones may store a location) are erased. WebM/Ogg from a recorder carry no location,
 * and their duration is read when possible, else taken from the recorder's own report.
 */
export function checkAudio(input: Buffer, reportedSeconds: number | undefined): CheckedAudio | { error: AudioError } {
  if (input.length < 12) return { error: 'audio_type_not_allowed' };
  const tooLong = (s: number | null) => s !== null && s > AUDIO_MAX_SECONDS + 0.5;

  if (input.toString('latin1', 4, 8) === 'ftyp') {
    const v = processVideo(input, AUDIO_MAX_SECONDS);
    if ('error' in v) return { error: v.error === 'video_too_long' ? 'audio_too_long' : 'audio_type_not_allowed' };
    return { data: v.data, mime: 'audio/mp4', ext: 'm4a', durationSec: Math.max(1, v.durationSec) };
  }
  if (input[0] === 0x1a && input[1] === 0x45 && input[2] === 0xdf && input[3] === 0xa3) {
    const d = reportedSeconds ?? null;
    if (tooLong(d)) return { error: 'audio_too_long' };
    return { data: input, mime: 'audio/webm', ext: 'webm', durationSec: d };
  }
  if (input.toString('latin1', 0, 4) === 'OggS') {
    const measured = oggOpusSeconds(input);
    const d = measured ?? reportedSeconds ?? null;
    if (tooLong(d)) return { error: 'audio_too_long' };
    return { data: input, mime: 'audio/ogg', ext: 'ogg', durationSec: d === null ? null : Math.max(1, Math.round(d)) };
  }
  return { error: 'audio_type_not_allowed' };
}
