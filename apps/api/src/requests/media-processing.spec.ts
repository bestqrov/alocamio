import sharp from 'sharp';
import { processPhoto, processVideo } from './media-processing';

const box = (type: string, ...payload: Buffer[]) => {
  const body = Buffer.concat(payload);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.length, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, body]);
};

function mvhd(timescale: number, units: number) {
  const p = Buffer.alloc(100);
  p.writeUInt32BE(timescale, 12);
  p.writeUInt32BE(units, 16);
  return box('mvhd', p);
}

const GPS = '+33.5731-007.5898/';
function mp4(seconds: number, brand = 'isom') {
  const ftyp = box('ftyp', Buffer.from(`${brand}\0\0\0\0isommp41`, 'latin1'));
  const udta = box('udta', box('\u00a9xyz', Buffer.from(GPS, 'latin1')));
  const trak = box('trak', box('tkhd', Buffer.alloc(84)), box('udta', box('name', Buffer.from('cam'))));
  const moov = box('moov', mvhd(1000, seconds * 1000), trak, udta, box('meta', Buffer.alloc(12)));
  return Buffer.concat([ftyp, moov, box('mdat', Buffer.alloc(64, 7))]);
}

describe('processVideo', () => {
  it('reads the duration and neutralises metadata boxes that may carry GPS', () => {
    const input = mp4(12);
    const out = processVideo(input, 30);
    if ('error' in out) throw new Error(out.error);
    expect(out).toMatchObject({ mime: 'video/mp4', ext: 'mp4', durationSec: 12 });
    const text = out.data.toString('latin1');
    expect(text).not.toContain('udta');
    expect(text).not.toContain('meta');
    expect(text).not.toContain(GPS);
    expect(out.data.length).toBe(input.length); // sizes and offsets are untouched
    expect(input.toString('latin1')).toContain('udta'); // input not mutated
  });

  it('detects QuickTime', () => {
    const out = processVideo(mp4(3, 'qt  '), 30);
    expect(out).toMatchObject({ mime: 'video/quicktime', ext: 'mov' });
  });

  it('refuses videos over the limit, non-videos and broken containers', () => {
    expect(processVideo(mp4(31), 30)).toEqual({ error: 'video_too_long' });
    expect(processVideo(Buffer.from('%PDF-1.4 not a video'), 30)).toEqual({ error: 'video_type_not_allowed' });
    const broken = mp4(5);
    broken.writeUInt32BE(0xffffff, 0); // ftyp claims to be larger than the file
    expect(processVideo(broken, 30)).toEqual({ error: 'video_type_not_allowed' });
    const noMoov = box('ftyp', Buffer.from('isom\0\0\0\0', 'latin1'));
    expect(processVideo(noMoov, 30)).toEqual({ error: 'video_type_not_allowed' });
  });
});

describe('processPhoto', () => {
  it('re-encodes to WebP, shrinks it and drops EXIF (including GPS)', async () => {
    const jpeg = await sharp({ create: { width: 3200, height: 2000, channels: 3, background: '#c33' } })
      .jpeg()
      .withExif({ IFD0: { Make: 'PhoneCo', Model: 'X1' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '33/1 34/1 0/1' } })
      .toBuffer();
    expect((await sharp(jpeg).metadata()).exif).toBeDefined();

    const out = await processPhoto(jpeg);
    expect(out).not.toBeNull();
    expect(out!.width).toBe(1600);
    expect(out!.height).toBe(1000);
    const meta = await sharp(out!.main).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect((await sharp(out!.thumb).metadata()).width).toBe(400);
  });

  it('refuses PDFs, unknown bytes and corrupt images', async () => {
    expect(await processPhoto(Buffer.from('%PDF-1.4 ...'))).toBeNull();
    expect(await processPhoto(Buffer.from('hello world, not an image'))).toBeNull();
    const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
    expect(await processPhoto(fakePng)).toBeNull();
  });
});
