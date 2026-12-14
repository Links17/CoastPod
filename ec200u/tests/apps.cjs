// Headless end-to-end checks. No real microphone, location, network or USB access.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const out = process.env.CP_TEST_SNAPSHOTS;
function setupBoard() {
  class Board extends TestPort {
    constructor() {
      super('qp');
      this.wav = new Uint8Array(16044);
      const dv = new DataView(this.wav.buffer);
      const str = (off, s) => this.wav.set(new TextEncoder().encode(s), off);
      str(0, 'RIFF');
      str(8, 'WAVEfmt ');
      str(36, 'data');
      for (const [i, n] of [
        [4, 16036],
        [16, 16],
        [24, 8000],
        [28, 16000],
        [40, 16000],
      ])
        dv.setUint32(i, n, true);
      for (const [i, n] of [
        [20, 1],
        [22, 1],
        [32, 2],
        [34, 16],
      ])
        dv.setUint16(i, n, true);
    }
    receive(bytes) {
      const cmd = new TextDecoder().decode(bytes).trim();
      if (!cmd.startsWith('CP1 IO ')) return super.receive(bytes);
      this.log.push(cmd);
      const [, , op, arg] = cmd.split(' ');
      const send = (v) => this.send('CP1 OK ' + v + '\r\n');
      if (op === 'LOC' && arg === 'GET') return send('FIX 31.23 121.47');
      if (op === 'MOTION' && arg === 'GET') {
        const action = this.gesture || '-';
        this.gesture = null;
        return send('120 -344 990 ' + action);
      }
      if (op === 'REC') {
        this.name = 'c' + arg + '.wav';
        return send(this.name);
      }
      if (op === 'DONE' || op === 'INFO')
        return send(this.name ? this.name + ' ' + this.wav.length : 'NONE');
      if (op === 'READ') return send(btoa(String.fromCharCode(...this.wav.slice(+arg, +arg + 330))));
      if (op === 'SAVE') {
        if (cmd.endsWith(' TF') && this.failTF) return send('IOERR TF_WRITE');
        if (arg !== this.name) throw Error('bad recording name');
        this.name = null;
        return send('SAVED');
      }
      return send('OK');
    }
  }
  window.port = new Board();
  Object.defineProperty(navigator, 'serial', { value: { requestPort: async () => port } });
}
async function test(browser, board) {
  const errors = [];
  const context = await browser.newContext({
    viewport: { width: 1440, height: 950 },
    permissions: ['microphone', 'geolocation'],
    geolocation: { latitude: 31.23, longitude: 121.47 },
  });
  const p = await context.newPage();
  p.setDefaultTimeout(5500);
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  const mp3 = fs.readFileSync(root + '/ec200u/media/demo.mp3');
  const requests = [];
  await p.route(/^https?:/, (route) => {
    const url = route.request().url();
    requests.push(url);
    if (url.includes('stream.radioparadise.com')) return route.abort();
    return route.fulfill({
      status: 200,
      contentType: 'audio/mpeg',
      headers: { 'access-control-allow-origin': '*' },
      body: mp3,
    });
  });
  if (board)
    await p.addInitScript({
      content: fs.readFileSync(__dirname + '/port.js', 'utf8') + '\n(' + setupBoard.toString() + ')();',
    });
  const click = (id) => p.locator('#' + id).click();
  const until = (fn) => p.waitForFunction(fn);
  const text = (id) => p.locator('#' + id).textContent();
  const tool = async (i) => {
    if (!(await p.locator('#menu').isVisible())) await click('back');
    await click('menu button:nth-child(' + (i + 3) + ')');
    await p.locator('#tools').waitFor();
  };
  const snap = async (name) => {
    assert.ok(
      await p.evaluate(() => tools.scrollHeight <= tools.clientHeight + 1),
      'LCD overflow on ' + name,
    );
    if (out && board) await p.locator('.screen').screenshot({ path: out + '/' + name + '.png' });
  };
  const pathToPlayer = 'file://' + root + (board ? '/ec200u/CoastPod-EC200U.html' : '/CoastPod.html');
  await p.goto(pathToPlayer);
  if (board) {
    await click('device');
    await click('useQP');
    await until(() => boardPlayer.session);
    assert.ok(!(await p.evaluate(() => port.log.some((x) => x.startsWith('CP1 IO')))));
  }
  await click('toggle');
  await until(() => !sound.paused);
  if (board && out) await p.locator('.screen').screenshot({ path: out + '/music.png' });
  await tool(0);
  await click('center');
  await until(() => document.querySelector('#onAir.hot'));
  assert.ok(await p.evaluate(() => sound.paused));
  await snap('radio');
  assert.ok(requests.some((url) => url.includes('stream-uk1.radioparadise.com')));
  await click('next');
  await until(() => document.querySelector('#onAir.hot'));
  assert.equal(await p.locator('.station').innerText(), 'FIP');
  await click('toggle');
  await click('next');
  assert.equal(await p.locator('.station').innerText(), 'Nightride');
  if (board)
    assert.ok(await p.evaluate(() => port.usb.length >= 2 && port.log.includes('CP1 BEGIN 0 -1 0 3')));
  await click('back');
  await tool(2);
  await p.locator('#newMemo').waitFor();
  await click('newMemo');
  if (board) assert.ok(!(await p.evaluate(() => port.log.includes('CP1 IO LOC ON'))));
  await click('locate');
  await until(() => document.getElementById('locate').textContent === '已定位');
  if (board) {
    await click('archive');
    await p.evaluate(() => (port.failTF = true));
  }
  await click('center');
  await until(() => document.getElementById('record').classList.contains('active'));
  await click('back');
  assert.equal(await text('viewName'), '录音机');
  await p.waitForTimeout(1100);
  await snap('recorder');
  await click('toggle');
  if (board) {
    await until(() => !coastApps.locked());
    assert.ok(await p.evaluate(() => port.name && port.log.some((x) => x.endsWith(' TF'))));
    await click('archive');
    await click('record');
  }
  await p.locator('#pin0').waitFor();
  await snap('map');
  assert.equal(await text('count'), '01 / 01');
  assert.match(await p.locator('.meta').innerText(), /31\.2300/);
  if (board) {
    assert.ok(
      await p.evaluate(
        () =>
          !port.name &&
          port.log.includes('CP1 IO LOC OFF') &&
          port.log.filter((x) => x.startsWith('CP1 IO REC')).length === 1,
      ),
    );
  }
  await click('listen');
  await until(() => document.querySelector('#listen').textContent === '停止');
  if (board) assert.ok(await p.evaluate(() => port.log.includes('CP1 BEGIN 0 -1 0 2')));
  await click('listen');
  const [file] = await Promise.all([p.waitForEvent('download'), click('exportMemo')]);
  assert.ok(fs.statSync(await file.path()).size > 100);
  await click('back');
  await tool(1);
  await click('record');
  await until(() => document.getElementById('record').classList.contains('active'));
  await p.waitForTimeout(380);
  await click('record');
  await until(() => document.querySelector('#count').textContent === '01 / 02');
  assert.match(await p.locator('.meta').innerText(), /未附加位置/);
  await click('next');
  assert.match(await p.locator('.meta').innerText(), /31\.2300/);
  await click('prev');
  p.once('dialog', (d) => d.accept());
  await click('removeMemo');
  await until(() => document.querySelector('#count').textContent === '01 / 01');
  assert.ok(requests.every((url) => /radioparadise\.com|radiofrance\.fr/.test(url)));
  await click('back');
  await tool(3);
  if (board) {
    await click('sensor');
    await until(() => document.querySelector('.axis span').textContent === '0.12 g');
    await snap('motion');
    await p.evaluate(() => (port.gesture = 'right'));
    await until(() => track === queue[1]);
  } else {
    await click('test-right');
    await until(() => track === queue[1]);
  }
  await click('test-twice');
  assert.ok(await p.evaluate(() => favs.has(track.id)));
  await click('test-face');
  assert.ok(await p.evaluate(() => sound.paused));
  if (board) {
    await click('sensor');
    await until(() => port.log.includes('CP1 IO MOTION OFF'));
  }
  await click('back');
  await tool(4);
  await click('feed');
  await click('cat');
  await snap('pet');
  assert.ok(await p.evaluate(() => read('mikan', {}).xp >= 3));
  await click('back');
  await click('back');
  assert.ok(await p.locator('#now').isVisible());
  if (board) {
    await click('device');
    await click('unplug');
    await until(() => port.closed);
    assert.ok(await p.evaluate(() => port.log.includes('CP1 IO CLOSE')));
  }
  await p.reload();
  await tool(2);
  await p.locator('#pin0').waitFor();
  p.once('dialog', (d) => d.accept());
  await click('removeMemo');
  await p.locator('#newMemo').waitFor();
  assert.equal(await text('count'), '00 / 00');
  await p.setViewportSize({ width: 375, height: 680 });
  for (let i = 0; i < 5; i++) {
    await click('back');
    await tool(i);
    if (i === 2) await p.locator('#newMemo').waitFor();
    await snap('mobile' + i);
  }
  assert.deepEqual(errors, []);
  await context.close();
  console.log(
    board ? 'Web Serial / QuecPython' : 'Browser',
    'passed all five apps, persistence and mobile layout',
  );
}
(async () => {
  const b = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  try {
    for (const hw of [true, false]) await test(b, hw);
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
