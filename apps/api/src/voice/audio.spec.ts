import { checkAudio } from './audio';

const box = (type: string, ...payload: Buffer[]) => {
  const body = Buffer.concat(payload);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.length, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, body]);
};

/** Minimal Ogg page: header (27 bytes) + one segment. */
function oggPage(granule: bigint, payload: Buffer) {
  const h = Buffer.alloc(27);
  h.write('OggS', 0, 'latin1');
  h[4] = 0;
  h.writeBigInt64LE(granule, 6);
  h[26] = 1;
  return Buffer.concat([h, Buffer.from([payload.length]), payload]);
}
function oggOpus(seconds: number) {
  const head = Buffer.alloc(19);
  head.write('OpusHead', 0, 'latin1');
  head[8] = 1;
  head.writeUInt16LE(312, 10); // pre-skip
  return Buffer.concat([oggPage(0n, head), oggPage(BigInt(seconds * 48_000 + 312), Buffer.alloc(40, 1))]);
}

describe('checkAudio', () => {
  it('reads the length of an Ogg Opus recording from its last page', () => {
    const out = checkAudio(oggOpus(42), undefined);
    expect(out).toMatchObject({ mime: 'audio/ogg', ext: 'ogg', durationSec: 42 });
    expect(checkAudio(oggOpus(300), 10)).toEqual({ error: 'audio_too_long' }); // the measured length wins over the report
  });

  it('accepts WebM from MediaRecorder, using the reported length', () => {
    const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(60)]);
    expect(checkAudio(webm, 15)).toMatchObject({ mime: 'audio/webm', ext: 'webm', durationSec: 15 });
    expect(checkAudio(webm, 500)).toEqual({ error: 'audio_too_long' });
  });

  it('erases MP4/M4A metadata where phones can store a location', () => {
    const mvhdPayload = Buffer.alloc(100);
    mvhdPayload.writeUInt32BE(1000, 12);
    mvhdPayload.writeUInt32BE(20_000, 16);
    const m4a = Buffer.concat([
      box('ftyp', Buffer.from('M4A \0\0\0\0M4A isom', 'latin1')),
      box('moov', box('mvhd', mvhdPayload), box('udta', box('\u00a9xyz', Buffer.from('+33.57-007.58/', 'latin1')))),
      box('mdat', Buffer.alloc(32, 3)),
    ]);
    const out = checkAudio(m4a, undefined);
    if ('error' in out) throw new Error(out.error);
    expect(out).toMatchObject({ mime: 'audio/mp4', ext: 'm4a', durationSec: 20 });
    expect(out.data.toString('latin1')).not.toContain('+33.57');
  });

  it('refuses anything else, whatever its name or claimed type', () => {
    expect(checkAudio(Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00 mp3 data here', 'latin1'), 5)).toEqual({ error: 'audio_type_not_allowed' });
    expect(checkAudio(Buffer.from('<html><script>x</script></html>'), 5)).toEqual({ error: 'audio_type_not_allowed' });
  });
});
