// Build a 40 KiB, big-endian RGB565 display test. No audio or network.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const app = path.resolve(__dirname, '../..');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 160, height: 128 } });
    await page.setContent(
      '<style>body{margin:0}canvas{display:block}</style><canvas width="160" height="128"></canvas>',
    );
    const content = await page.evaluate(
      async (src) => {
        const g = document.querySelector('canvas').getContext('2d');
        const cover = new Image();
        cover.src = src;
        await cover.decode();
        const bg = g.createLinearGradient(0, 0, 145, 122);
        bg.addColorStop(0, '#274c7e');
        bg.addColorStop(1, '#0c182a');
        g.fillStyle = bg;
        g.fillRect(0, 0, 160, 128);
        const label = (s, x, y, size, color = '#f9fcff', weight = 650) => {
          g.fillStyle = color;
          g.font = weight + ' ' + size + 'px "Helvetica Neue","PingFang SC",sans-serif';
          g.textBaseline = 'middle';
          g.fillText(s, x, y);
        };
        g.fillStyle = '#85d0ff';
        [5, 10, 7, 9, 4].forEach((h, i) => g.fillRect(7 + 3 * i, 11 - (h >> 1), 2, h));
        label('CoastPod', 26, 11, 11);
        label('01 / 03', 121, 11, 9, '#d2e8ff');
        g.save();
        g.beginPath();
        g.roundRect(7, 24, 62, 62, 4);
        g.clip();
        g.drawImage(cover, 7, 24, 62, 62);
        g.restore();
        label('沿海公路', 77, 38, 14);
        label('蓝色时刻', 77, 56, 11, '#c2dbf7', 500);
        label('MP3   /   16 kHz', 77, 74, 9, '#90d0ff');
        g.textAlign = 'center';
        label('准备播放', 80, 99, 12);
        g.fillStyle = '#607893';
        g.fillRect(7, 110, 146, 2);
        g.fillStyle = '#8edaff';
        g.fillRect(7, 109, 4, 4);
        label('0:00', 17, 120, 9, '#bed6f2', 500);
        label('1:47', 143, 120, 9, '#bed6f2', 500);
        const rgba = g.getImageData(0, 0, 160, 128);
        const a = rgba.data;
        let bytes = '';
        for (let i = 0; i < a.length; i += 4) {
          const n = ((a[i] & 248) << 8) | ((a[i + 1] & 252) << 3) | (a[i + 2] >> 3);
          bytes += String.fromCharCode(n >> 8, n & 255);
          a[i] &= 248;
          a[i + 1] &= 252;
          a[i + 2] &= 248;
        }
        g.putImageData(rgba, 0, 0);
        return btoa(bytes);
      },
      'data:image/png;base64,' + fs.readFileSync(app + '/assets/coast.png').toString('base64'),
    );
    fs.writeFileSync(app + '/ec200u/nucleo/coast160.bin', Buffer.from(content, 'base64'));
    await page.screenshot({ path: app + '/ec200u/nucleo/coast160.png' });
  } finally {
    await browser.close();
  }
})();
