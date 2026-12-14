const { chromium } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const app = path.resolve(__dirname, '../..');
const screenshots = process.env.CP_TEST_SNAPSHOTS;
(async () => {
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const kind of ['qp', 'at', 'usb']) {
      const p = await b.newPage({ viewport: { width: 1350, height: 875 } });
      const errors = [];
      p.on('pageerror', (e) => {
        console.log('error', e.message);
        errors.push(e.message);
      });
      p.on('console', (m) => {
        if (m.type() === 'error') console.log(m.text().slice(0, 190));
      });
      await p.addInitScript({
        content:
          fs.readFileSync(app + '/ec200u/tests/port.js', 'utf8') +
          (kind === 'usb'
            ? "\nwindow.mockPort=new TestUSB();Object.defineProperty(navigator,'usb',{value:{requestDevice:async()=>mockPort,addEventListener(){},removeEventListener(){}}});"
            : "\nwindow.mockPort=new TestPort('" +
              kind +
              "');Object.defineProperty(navigator,'serial',{value:{requestPort:async()=>mockPort}});"),
      });
      const click = (id) => p.locator('#' + id).click({ timeout: 2600 });
      const until = (fn) => p.waitForFunction(fn, null, { timeout: 4700 });
      const snap = async (n) => {
        await p.waitForTimeout(250);
        if (screenshots) await p.screenshot({ path: path.join(screenshots, n + '.png') });
      };
      await p.goto('file://' + app + '/ec200u/CoastPod-EC200U.html');
      await snap('start');
      await click('toggle');
      await snap('panel');
      await click(kind === 'qp' ? 'useQP' : kind === 'usb' ? 'useUSB' : 'useAT');
      await until(() => boardPlayer.session != null);
      await click('toggle');
      await until(() => boardPlayer.currentTime > 0.2);
      console.log(
        kind,
        'start',
        await p.evaluate(() => [
          boardPlayer.currentTime,
          boardPlayer.duration,
          mockPort.log.slice(-5),
          boardPlayer.error?.message,
        ]),
      );
      if (kind === 'qp') {
        await click('center');
        await click('lyrics button:nth-child(10)');
        await until(() => boardPlayer.currentTime > 47.6);
        await click('center');
        await snap('playing');
        await click('toggle');
        assert.ok(await p.evaluate(() => boardPlayer.paused && boardPlayer.currentTime > 47));
        await click('toggle');
        await until(() => boardPlayer.currentTime > 48.35);
        console.log(
          'USB frames',
          await p.evaluate(() => [
            mockPort.usb.length,
            mockPort.log.filter((x) => x.startsWith('CP1 BEGIN')),
          ]),
        );
      } else {
        assert.equal(await p.locator('#seek').isDisabled(), true);
        assert.equal(await p.evaluate(() => mockPort.file.length), 428256);
        await click('toggle');
        await until(() => !mockPort.playing);
        await click('toggle');
        await until(() => mockPort.playing);
      }
      await click('next');
      await until(() => boardPlayer.currentTime > 0.12);
      console.log(
        'next song',
        await p.textContent('#songName'),
        await p.evaluate(() => [mockPort.files.length, mockPort.log.slice(-4)]),
      );
      await click('device');
      await click('unplug');
      await until(() => mockPort.closed);
      assert.equal(await p.evaluate(() => mockPort.files.length), 0);
      assert.equal(await p.evaluate(() => document.querySelector('audio').currentTime), 0);
      assert.deepEqual(errors, []);
      await p.keyboard.press('Escape');
      await p.setViewportSize({ width: 390, height: 844 });
      await snap('mobile');
      await p.close();
    }
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
