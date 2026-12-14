'use strict';
(() => {
  const { Link, USBLink, AT, QPython, frames } = CoastBridge;
  const node = (id) => document.getElementById(id);
  const panel = node('board'),
    info = node('boardInfo'),
    open = node('device');
  const label = (msg) => {
    info.textContent = msg;
  };
  const clock = () => performance.now() / 1000;
  // All commands and binary writes pass through one promise chain, even during rapid track changes.
  class HardwareOutput {
    constructor() {
      this.paused = true;
      this.duration = NaN;
      this.readyState = 0;
      this.base = 0;
      this.level = 0.36;
      this.job = 0;
      this.chain = Promise.resolve();
      this.error = null;
      this.state = '未连接';
      this.at = false;
      this.session = null;
      this.link = null;
      this.timer = setInterval(() => this.update(), 120);
    }
    get volume() {
      return this.level;
    }
    set volume(n) {
      this.level = n;
      clearTimeout(this.volumeTimer);
      if (this.session)
        this.volumeTimer = setTimeout(() => {
          if (this.session) this.schedule(this.job, (d) => d.volume(this.level));
        }, 150);
    }
    get currentTime() {
      const t = this.base + (this.anchor == null ? 0 : Math.max(0, clock() - this.anchor));
      return Math.min(t, this.bufferedTo ?? Infinity, this.duration || Infinity);
    }
    set currentTime(t) {
      if (this.at) {
        notify('AT 固件仅支持从头播放');
        return;
      }
      this.base = t;
      this.anchor = null;
      this.bufferedTo = undefined;
      this.onseeked?.();
      if (!this.paused) {
        clearTimeout(this.seekTimer);
        this.seekTimer = setTimeout(() => this.play(), 190);
      }
    }
    get src() {
      return this.source;
    }
    set src(url) {
      this.pause();
      this.base = 0;
      this.duration = NaN;
      this.asset = null;
      this.source = url;
      this.error = null;
    }
    load() {
      this.error = null;
    }
    setStatus(text) {
      this.state = text;
      this.oncanplay?.();
    }
    invalidate() {
      clearTimeout(this.seekTimer);
      this.request?.abort();
      this.request = null;
      this.sending = false;
      this.checking = false;
      return ++this.job;
    }
    schedule(id, fn) {
      const d = this.session;
      const pending = this.chain.then(async () => {
        if (id !== this.job || !d || d !== this.session) return;
        await fn(d);
      });
      this.chain = pending.catch((e) => {
        if (id !== this.job) return;
        this.invalidate();
        this.paused = true;
        this.anchor = null;
        this.error = e;
        this.setStatus('播放失败');
        label(e.message);
        notify(e.message);
        if (this.link?.broken) this.lost(e.message);
        else if (!this.at && this.session) this.chain = d.stop().catch(() => {});
      });
      return this.chain;
    }
    access(fn) {
      const d = this.session;
      if (!d || this.at || this.disconnecting)
        return Promise.reject(
          Error(this.at ? '此功能需要 QuecPython 固件' : '请先连接 QuecPython 端口'),
        );
      const call = this.chain.then(() => {
        if (this.session !== d) throw Error('USB 连接已断开');
        return fn(d);
      });
      this.chain = call.catch((e) => {
        if (this.link?.broken) this.lost(e.message);
      });
      return call;
    }
    async connect(kind) {
      if (this.link || this.opening) return;
      const direct = kind === 'usb';
      if (!(direct ? navigator.usb : navigator.serial)) {
        label(
          '请用桌面版 Chrome 或 Edge 打开，当前环境不支持 ' + (direct ? 'WebUSB' : 'Web Serial') + '。',
        );
        return;
      }
      this.opening = true;
      node('useQP').disabled = node('useAT').disabled = node('useUSB').disabled = true;
      label(direct ? '请选择 J401，设备名可能显示为 Android…' : '请选择 J401 对应的串口…');
      try {
        const port = direct
          ? await navigator.usb.requestDevice({ filters: [{ vendorId: 0x2c7c, productId: 0x0901 }] })
          : await navigator.serial.requestPort();
        const Transport = direct ? USBLink : Link;
        const link = new Transport(port, (reason) => this.lost(reason));
        this.link = link;
        await link.open();
        const device = kind !== 'qp' ? new AT(link) : new QPython(link);
        label('正在识别固件和播放接口…');
        const response = await device.hello();
        this.at = kind !== 'qp';
        this.session = device;
        this.usedIO = false;
        this.error = null;
        label(response);
        node('conn').textContent = direct ? 'EC200U · 直连' : this.at ? 'EC200U · AT' : 'EC200U · USB';
        node('methods').hidden = true;
        node('unplug').hidden = false;
        node('leave').hidden = this.at;
        open.classList.add('connected');
        node('details').textContent = this.at
          ? 'AT 模式使用临时文件。切歌或断开时会移除当前缓存，请在拔线前先断开。'
          : 'USB 串流由模组解码，进度按音频帧估算。断开后板端继续等待连接。';
        this.setStatus('准备播放');
        this.ontimeupdate?.();
        panel.close();
        notify(response);
      } catch (e) {
        const msg = e.name === 'NotFoundError' ? '已取消选取端口' : e.message;
        await this.lost(msg);
      } finally {
        this.opening = false;
        node('useQP').disabled = node('useAT').disabled = node('useUSB').disabled = false;
      }
    }
    async lost(msg) {
      window.coastApps?.disconnected();
      this.invalidate();
      const link = this.link;
      this.session = null;
      this.link = null;
      this.at = false;
      this.paused = true;
      this.base = 0;
      this.anchor = null;
      this.bufferedTo = undefined;
      this.setStatus('未连接');
      this.ontimeupdate?.();
      node('methods').hidden = false;
      node('unplug').hidden = true;
      node('leave').hidden = true;
      node('conn').textContent = '连接 EC200U';
      open.classList.remove('connected');
      node('details').textContent = '连接 J401，给模组开机。声音从开发板 J402 输出。';
      label(msg);
      if (!panel.open && msg) notify(msg);
      await link?.close();
    }
    async disconnect(exit = false) {
      if (!this.session || this.disconnecting) return;
      if (window.coastApps?.locked()) {
        label('请先完成录音和保存');
        return;
      }
      window.coastApps?.disconnected();
      this.disconnecting = true;
      node('unplug').disabled = true;
      this.invalidate();
      this.paused = true;
      this.anchor = null;
      label('等待传输结束并停止播放…');
      let msg = '连接已断开';
      try {
        await this.chain;
        await this.session?.finish();
        if (!this.at && this.usedIO) await this.session?.cmd('IO CLOSE');
        if (exit && !this.at) await this.session?.cmd('EXIT');
      } catch (e) {
        msg = '连接中断，未确认清理结果。' + e.message;
      }
      await this.lost(msg);
      node('unplug').disabled = false;
      this.disconnecting = false;
    }
    async bytes(signal) {
      let r;
      try {
        r = await fetch(this.source, { signal, referrerPolicy: 'no-referrer' });
      } catch {
        throw Error('无法读取音频，在线曲目需要原站允许跨域读取');
      }
      if (!r.ok) throw Error('无法读取 MP3，请更换曲目');
      if (+r.headers.get('Content-Length') > 32 * 1024 ** 2) throw Error('文件超过 32 MB，请先压缩音频');
      const data = new Uint8Array(await r.arrayBuffer());
      if (data.length > 32 * 1024 ** 2) throw Error('文件超过 32 MB，请先压缩音频');
      return frames(data);
    }
    async play() {
      if (!this.session) {
        if (!panel.open) panel.showModal();
        return;
      }
      if (this.disconnecting) return;
      const id = this.invalidate();
      const valid = () => id === this.job;
      const where = this.at ? 0 : this.currentTime;
      this.error = null;
      this.paused = false;
      this.base = where;
      this.anchor = null;
      this.readyState = 1;
      this.bufferedTo = undefined;
      this.setStatus('准备音频…');
      this.request = new AbortController();
      const signal = this.request.signal;
      return this.schedule(id, async (d) => {
        await d.stop();
        if (!valid()) return;
        const asset = this.asset || (await this.bytes(signal));
        if (!valid()) return;
        this.asset = asset;
        this.duration = asset.duration;
        if (where >= this.duration - 0.04) this.base = 0;
        this.onloadedmetadata?.();
        if (this.at) {
          await d.start(
            this.source,
            asset.data,
            this.level,
            (n) => {
              if (valid()) this.setStatus('传输 ' + n + '%');
            },
            valid,
          );
        } else {
          const index = queue.indexOf(track);
          await d.begin(
            Math.round(this.base * 1000),
            this.level,
            index < 3 ? index : -1,
            Math.round(asset.duration * 1000),
          );
          const first = asset.block(this.base);
          if (!first) throw Error('无法定位音频帧');
          if (!(await d.push(first, valid))) return;
          this.bufferedTo = first.end;
        }
        if (!valid()) return;
        this.readyState = 4;
        this.anchor = clock();
        this.nextPoll = clock() + 0.8;
        this.setStatus('正在播放');
      });
    }
    pause() {
      this.base = this.at ? 0 : this.currentTime;
      this.paused = true;
      this.anchor = null;
      this.bufferedTo = undefined;
      const id = this.invalidate();
      if (this.session) this.schedule(id, (d) => d.stop());
      this.setStatus(!this.session ? '未连接' : this.base ? '已暂停' : '准备播放');
      this.ontimeupdate?.();
    }
    ended() {
      this.invalidate();
      this.paused = true;
      this.base = 0;
      this.anchor = null;
      this.bufferedTo = undefined;
      this.setStatus('播放结束');
      this.ontimeupdate?.();
      if (!this.at || mode === 1) this.onended?.();
    }
    update() {
      if (this.paused || this.anchor == null || !this.session) return;
      this.ontimeupdate?.();
      const id = this.job;
      if (this.at) {
        if (!this.checking && clock() >= this.nextPoll) {
          this.checking = true;
          this.schedule(id, async (d) => {
            const playing = await d.status();
            if (id !== this.job) return;
            this.checking = false;
            this.nextPoll = clock() + 1.2;
            if (!playing) this.ended();
          });
        }
        return;
      }
      if (this.currentTime >= this.duration - 0.001) {
        this.ended();
        return;
      }
      if (this.sending || this.bufferedTo - this.currentTime > 1.2) return;
      const next = this.asset.block(this.bufferedTo);
      if (!next) return;
      this.sending = true;
      this.schedule(id, async (d) => {
        if ((await d.push(next, () => id === this.job)) && id === this.job) {
          if (this.currentTime >= this.bufferedTo) {
            this.base = this.bufferedTo;
            this.anchor = clock();
          }
          this.bufferedTo = next.end;
          this.sending = false;
        }
      });
    }
  }
  const out = (window.boardPlayer = new HardwareOutput());
  open.onclick = () => panel.showModal();
  node('useUSB').onclick = () => out.connect('usb');
  node('useAT').onclick = () => out.connect('at');
  node('useQP').onclick = () => out.connect('qp');
  node('unplug').onclick = () => out.disconnect();
  node('leave').onclick = () => out.disconnect(true);
  window.addEventListener('beforeunload', (e) => {
    if (out.link) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
})();
