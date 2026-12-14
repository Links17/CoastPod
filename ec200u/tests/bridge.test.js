const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  test = require('node:test');
require('../bridge.js');
require('./port.js');
const { AT, QPython, Link, frames, checksum } = CoastBridge;
const song = fs.readFileSync(path.join(__dirname, '../media/coast.mp3'));
async function pair(t, type = 'at') {
  const port = new TestPort(type);
  const link = new Link(port, () => {});
  await link.open();
  t.after(() => link.close());
  return [port, type === 'qp' ? new QPython(link) : new AT(link)];
}
test('MP3 seek boundaries preserve the complete track', () => {
  const clip = frames(song);
  assert.equal(clip.duration.toFixed(3), '107.064');
  const blocks = [];
  let s = 0,
    b;
  while ((b = clip.block(s))) {
    blocks.push(b.bytes);
    s = b.end;
  }
  assert.deepEqual(Buffer.concat(blocks), song);
  assert.deepEqual(clip.block(9).bytes, song.subarray(144 * 250, 144 * 321));
  assert.equal(checksum(Buffer.from([1, 2, 4])), 0x0502);
  assert.throws(() => frames(Buffer.alloc(250)), /MP3/);
});
test('AT echo, fragmented replies, 1KB ACK, reuse and scoped cleanup', async (t) => {
  const [port, d] = await pair(t);
  await d.hello();
  let pct = 0;
  await d.start('first', song, 0.4, (n) => (pct = n));
  assert.equal(pct, 100);
  assert.equal(await d.status(), true);
  assert.deepEqual(port.file, new Uint8Array(song));
  await d.stop();
  await d.start('first', song, 0.3, () => {});
  assert.equal(port.log.filter((l) => l.startsWith('AT+QFUPL="')).length, 1);
  await d.finish();
  assert.equal(port.playing, false);
  assert.equal(port.files.length, 0);
});
test('wrong module or busy speaker remains untouched', async (t) => {
  const [p, d] = await pair(t);
  p.wrong = true;
  await assert.rejects(d.hello(), /EC200U/);
  p.wrong = false;
  p.playing = true;
  await assert.rejects(d.hello(), /未接管/);
  assert.equal(p.playing, true);
  assert.equal(p.files.length, 0);
});
test('low storage and invalid checksum prevent playback', async (t) => {
  const [p, d] = await pair(t);
  await d.hello();
  p.free = 100;
  await assert.rejects(
    d.start('x', song, 0.2, () => {}),
    /容量不足/,
  );
  assert.equal(p.files.length, 0);
  p.free = 900000;
  p.badCRC = true;
  await assert.rejects(
    d.start('x', song, 0.2, () => {}),
    /校验/,
  );
  assert.equal(p.files.length, 0);
  assert.equal(p.playing, false);
});
test('QuecPython USB payloads reassemble into exact MP3 frames and reject short ACK', async (t) => {
  const [p, d] = await pair(t, 'qp');
  await d.hello();
  await d.begin(0, 0.25);
  const block = frames(song).block(0);
  await d.push(block, () => true);
  assert.deepEqual(Buffer.from(p.usb[0]), block.bytes);
  assert.equal(await d.push(block, () => false), false);
  p.short = true;
  await assert.rejects(
    d.push(block, () => true),
    /长度/,
  );
  assert.equal(p.usb.length, 1);
  await d.finish();
  assert.equal(p.mode, 'idle');
});
test('cancel during AT upload cannot start the speaker', async (t) => {
  const [p, d] = await pair(t);
  await d.hello();
  let active = true;
  await d.start(
    'cancel',
    song,
    0.2,
    () => (active = false),
    () => active,
  );
  assert.equal(p.playing, false);
  assert.equal(
    p.log.some((line) => line.startsWith('AT+QAUDPLAY="')),
    false,
  );
  await d.finish();
  assert.equal(p.files.length, 0);
});

test('direct USB uses AT interface 2, short packets and a silent upload', async () => {
  const dev = new TestUSB();
  const link = new CoastBridge.USBLink(dev, () => {});
  await link.open();
  const at = new AT(link);
  await at.hello();
  await at.upload(song.subarray(0, 20160), () => {});
  assert.deepEqual(Buffer.from(dev.file), song.subarray(0, 20160));
  assert.equal(dev.playing, false);
  await at.release();
  assert.equal(dev.files.length, 0);
  await link.close();
  assert.equal(dev.claimed, false);
  assert.equal(dev.closed, true);
  dev.productId = 0;
  await assert.rejects(link.open(), /EC200U/);
});
test('all USB songs fit the measured UFS with the safety margin', () => {
  for (const media of ['coast', 'summer-usb', 'night']) {
    const song = fs.readFileSync(path.join(__dirname, '../media', media + '.mp3'));
    assert.ok(song.length + 16384 <= 636008);
    assert.equal(frames(song).data.length, song.length);
    assert.equal(song.includes('+++'), false);
  }
});
