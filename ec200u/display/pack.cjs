// Render the tiny LCD artwork on a desktop once. The module only needs SD reads and LCD writes.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '../../assets');
const to = path.join(__dirname, '../media');
const covers = ['coast.png', 'summer.jpg', 'night.jpg', 'record.svg'].map((file, i) => {
  const type = ['png', 'jpeg', 'jpeg', 'svg+xml'][i];
  return 'data:image/' + type + ';base64,' + fs.readFileSync(path.join(root, file)).toString('base64');
});
const cues = fs
  .readFileSync(path.join(root, 'coast.lrc'), 'utf8')
  .trim()
  .split('\n')
  .map((line) => {
    const [, m, s, text] = line.match(/^\[(\d+):([.\d]+)\](.+)/);
    return [Math.round((60 * Number(m) + Number(s)) * 1000), text];
  });
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    const buffers = await page.evaluate(
      async ({ covers, cues }) => {
        const canvas = document.createElement('canvas'),
          g = canvas.getContext('2d');
        const bg = '#0f1929',
          white = '#f9fbff',
          dim = '#becde1',
          sky = '#79c7ff';
        const output = [];
        function start(w, h) {
          canvas.width = w;
          canvas.height = h;
          g.fillStyle = bg;
          g.fillRect(0, 0, w, h);
        }
        function finish() {
          const data = g.getImageData(0, 0, canvas.width, canvas.height).data;
          let text = '';
          for (let i = 0; i < data.length; i += 4) {
            const n = ((data[i] & 248) << 8) | ((data[i + 1] & 252) << 3) | (data[i + 2] >> 3);
            text += String.fromCharCode(n >> 8, n & 255);
          }
          output.push(btoa(text));
        }
        function type(text, x, y, size, col = white, weight = 550, align = 'left', w = 310) {
          g.fillStyle = col;
          g.font = weight + ' ' + size + 'px "Helvetica Neue", "PingFang SC", sans-serif';
          g.textAlign = align;
          g.textBaseline = 'middle';
          g.fillText(text, x, y, w);
        }
        const labels = [
          ['沿海公路', '蓝色时刻'],
          ['Summer breeze', 'zero-project'],
          ['Night Palette', 'Peter Rudenko'],
          ['USB 音频', 'CoastPod'],
        ];
        for (let i = 0; i < 4; i++) {
          const img = new Image();
          img.src = covers[i];
          await img.decode();
          start(320, 160);
          const grad = g.createLinearGradient(90, -10, 160, 160);
          grad.addColorStop(0, ['#234b80', '#2b6178', '#794129', '#364f6a'][i]);
          grad.addColorStop(1, bg);
          g.fillStyle = grad;
          g.fillRect(0, 0, 320, 160);
          g.fillStyle = sky;
          [6, 13, 19, 11, 7].forEach((h, j) => g.fillRect(15 + 4 * j, 17 - Math.floor(h / 2), 2, h));
          type('CoastPod', 42, 18, 14, white, 650);
          type(i < 3 ? '0' + (i + 1) + ' / 03' : 'USB', 303, 18, 13, dim, 500, 'right');
          g.save();
          g.beginPath();
          g.roundRect(15, 36, 120, 120, 7);
          g.clip();
          g.imageSmoothingQuality = 'high';
          g.drawImage(img, 15, 36, 120, 120);
          g.restore();
          type(labels[i][0], 151, 70, i === 0 ? 24 : 20, white, 680, 'left', 156);
          type(labels[i][1], 152, 100, 15, dim, 450, 'left', 155);
          type(i === 2 ? 'Reprise' : i === 3 ? 'MP3' : '16 kHz   /   MONO', 152, 131, 12, sky, 530);
          finish();
        }
        for (const line of [
          ...cues.map((c) => c[1]),
          '暂无歌词',
          '纯音乐',
          'USB 音频流',
          '已暂停',
          '已停止',
        ]) {
          start(320, 40);
          type(line, 160, 21, 17, white, 530, 'center', 306);
          finish();
        }
        for (const digit of '0123456789:') {
          start(9, 16);
          type(digit, 4.5, 8, 13, dim, 500, 'center');
          finish();
        }
        return output;
      },
      { covers, cues },
    );
    fs.writeFileSync(
      path.join(to, 'screen.bin'),
      Buffer.concat(buffers.map((s) => Buffer.from(s, 'base64'))),
    );
    fs.writeFileSync(path.join(to, 'cues.txt'), cues.map((c) => c[0]).join('\n') + '\n');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
