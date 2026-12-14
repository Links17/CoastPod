// EC200U transports. The browser never plays a second copy of the audio.
'use strict';
(function (scope) {
  const encoder = new TextEncoder(),
    decoder = new TextDecoder();

  class Link {
    constructor(port, onlost) {
      this.port = port;
      this.onlost = onlost;
      this.rx = '';
      this.broken = false;
    }
    async open() {
      await this.port.open({ baudRate: 115200, bufferSize: 16384 });
      this.reader = this.port.readable.getReader();
      this.writer = this.port.writable.getWriter();
      this.task = this.pump();
    }
    async pump() {
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          this.rx += decoder.decode(value);
          if (this.rx.length > 32768) break;
          this.wake?.();
        }
      } catch {
      } finally {
        this.broken = true;
        this.wake?.();
        if (!this.closing) this.onlost('USB 已断开，请重新连接');
      }
    }
    async write(bytes) {
      if (this.broken) throw Error('串口不可用，请重新连接');
      await this.writer.write(typeof bytes === 'string' ? encoder.encode(bytes) : bytes);
    }
    async until(matches, timeout = 3000) {
      const end = Date.now() + timeout;
      for (;;) {
        if (this.broken) throw Error('串口连接中断，请重新连接');
        const m = matches.exec(this.rx);
        if (m) {
          const part = this.rx.slice(0, m.index + m[0].length);
          this.rx = this.rx.slice(part.length);
          return part;
        }
        const left = end - Date.now();
        if (left <= 0) {
          this.broken = true;
          throw Error('串口响应超时，请检查端口和固件后重新连接');
        }
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, left);
          this.wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        this.wake = null;
      }
    }
    async close() {
      this.closing = true;
      try {
        await this.reader?.cancel();
      } catch {}
      await this.task;
      this.reader?.releaseLock();
      this.writer?.releaseLock();
      try {
        await this.port.close();
      } catch {}
    }
  }

  // EC200U 2c7c:0901 on macOS can expose the AT interface without a /dev/cu.* driver.
  // Claim only interface 2. Keep ECM, diagnostics, logging and GNSS interfaces untouched.
  class USBLink extends Link {
    constructor(device, onlost) {
      super(device, onlost);
      this.onRemove = (e) => {
        if (e.device === device && !this.closing) {
          this.broken = true;
          this.onlost('EC200U USB 已拔出');
        }
      };
    }
    async open() {
      const dev = this.port;
      if (dev.vendorId !== 0x2c7c || dev.productId !== 0x0901)
        throw Error('请选择 EC200U 的 J401 USB 设备');
      await dev.open();
      if (!dev.configuration) await dev.selectConfiguration(1);
      const iface = dev.configuration.interfaces.find((i) => i.interfaceNumber === 2);
      const ep = iface?.alternate;
      const find = (direction) =>
        ep?.endpoints.find((e) => e.type === 'bulk' && e.direction === direction);
      const input = find('in'),
        output = find('out');
      if (ep?.interfaceClass !== 255 || !input || !output) throw Error('未找到 AT 批量传输接口');
      this.input = input.endpointNumber;
      this.output = output.endpointNumber;
      this.packet = input.packetSize || 512;
      this.outPacket = output.packetSize || 512;
      await dev.claimInterface(2);
      this.claimed = true;
      globalThis.navigator?.usb?.addEventListener('disconnect', this.onRemove);
    }
    async transfer(task, ms) {
      let timer;
      try {
        const result = await Promise.race([
          task,
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error('USB 响应超时，请重新连接')), ms);
          }),
        ]);
        if (result.status !== 'ok') throw Error('USB 传输中断');
        return result;
      } catch (e) {
        this.broken = true;
        throw e;
      } finally {
        clearTimeout(timer);
      }
    }
    async write(data) {
      if (this.broken) throw Error('USB 连接已失效');
      const bytes = typeof data === 'string' ? encoder.encode(data) : data;
      // End each AT frame with a short bulk packet. A full 1024-byte transfer alone
      // leaves this modem waiting for a packet boundary and it never sends the ACK.
      const cut = bytes.length && bytes.length % this.outPacket === 0 ? bytes.length - 1 : bytes.length;
      const parts = cut === bytes.length ? [bytes] : [bytes.subarray(0, cut), bytes.subarray(cut)];
      for (const part of parts) {
        const sent = await this.transfer(this.port.transferOut(this.output, part), 5000);
        if (sent.bytesWritten !== part.length) {
          this.broken = true;
          throw Error('USB 写入不完整');
        }
      }
    }
    async until(pattern, timeout = 3000) {
      const end = Date.now() + timeout;
      for (;;) {
        const hit = pattern.exec(this.rx);
        if (hit) {
          const result = this.rx.slice(0, hit.index + hit[0].length);
          this.rx = this.rx.slice(result.length);
          return result;
        }
        if (this.broken || this.rx.length > 32768 || Date.now() >= end) {
          this.broken = true;
          throw Error('未收到完整的 AT 响应');
        }
        const { data } = await this.transfer(
          this.port.transferIn(this.input, this.packet),
          end - Date.now(),
        );
        if (data?.byteLength) this.rx += decoder.decode(data);
      }
    }
    async close() {
      this.closing = true;
      globalThis.navigator?.usb?.removeEventListener('disconnect', this.onRemove);
      if (this.claimed && !this.broken)
        try {
          await this.port.releaseInterface(2);
        } catch {}
      if (this.port.opened)
        try {
          await this.port.close();
        } catch {}
    }
  }

  function checksum(a) {
    let n = 0;
    for (let i = 0; i < a.length; i += 2) n ^= (a[i] << 8) | (a[i + 1] || 0);
    return n;
  }

  class AT {
    constructor(link) {
      this.link = link;
      this.playing = false;
      this.owned = null;
      this.current = null;
      this.level = -1;
    }
    async cmd(command) {
      this.link.rx = '';
      await this.link.write(command + '\r');
      const response = await this.link.until(/(?:^|\n)(?:OK|ERROR|\+CM[ES] ERROR:[^\r\n]*)\r?\n/);
      if (!response.trim().endsWith('OK')) throw Error(command.split('=')[0] + ' 被固件拒绝');
      return response;
    }
    async state() {
      const data = await this.cmd('AT+QAUDPLAY?');
      const hits = [...data.matchAll(/\+QAUDPLAY:\s*([01])/g)];
      if (!hits.length) throw Error('无法确认模组播放状态');
      return hits.at(-1)[1] === '1';
    }
    async hello() {
      await this.cmd('AT');
      const id = await this.cmd('ATI');
      if (!/EC200U/i.test(id)) throw Error('未识别为 EC200U，请选择 J401 的 AT 口');
      await this.cmd('AT+QAUDPLAY=?');
      await this.cmd('AT+QFUPL=?');
      if (await this.state()) throw Error('模组已有音频任务，未接管');
      return 'AT · UFS 可用 ' + Math.floor((await this.free()) / 1024) + ' KB';
    }
    async free() {
      const value = (await this.cmd('AT+QFLDS="UFS"')).match(/\+QFLDS:\s*(\d+)\s*,/);
      if (!value) throw Error('无法查询模组可用空间');
      return Number(value[1]);
    }
    async volume(v) {
      const level = Math.round(v * 5);
      if (this.level !== level) {
        await this.cmd('AT+CLVL=' + level);
        this.level = level;
      }
    }
    async stop() {
      if (this.playing && (await this.state())) await this.cmd('AT+QAUDSTOP');
      this.playing = false;
    }
    async release() {
      if (!this.owned) return;
      const name = this.owned;
      if (!/^UFS:CP[0-9A-F]{6}\.MP3$/.test(name)) throw Error('临时文件名无效');
      await this.cmd('AT+QFDEL="' + name + '"');
      this.owned = null;
      this.current = null;
    }
    async upload(data, report) {
      // A fresh random DOS 8.3 name. QFUPL rejects an existing file.
      const suffix = crypto.getRandomValues(new Uint8Array(3));
      const name =
        'UFS:CP' +
        Array.from(suffix, (b) => b.toString(16).padStart(2, '0'))
          .join('')
          .toUpperCase() +
        '.MP3';
      const free = await this.free();
      for (let i = 2; i < data.length; i++) {
        if (data[i] === 43 && data[i - 1] === 43 && data[i - 2] === 43)
          throw Error('该音频含 AT 透明传输转义序列，请换用 USB 串流');
      }
      if (free < data.length + 16384)
        throw Error(
          'UFS 容量不足，歌曲需要 ' + Math.ceil(data.length / 1024) + ' KB，请改用 QuecPython 或短片段',
        );
      this.link.rx = '';
      await this.link.write('AT+QFUPL="' + name + '",' + data.length + ',60,1\r');
      const ready = await this.link.until(/(?:^|\n)(CONNECT|ERROR|\+CME ERROR:[^\r\n]*)\r?\n/);
      if (!ready.trim().endsWith('CONNECT')) throw Error('UFS 拒绝写入，未覆盖任何文件');
      for (let pos = 0; pos < data.length; pos += 1024) {
        const end = Math.min(data.length, pos + 1024);
        await this.link.write(data.subarray(pos, end));
        if (end < data.length) {
          const ack = await this.link.until(/^\s*A|(?:ERROR[^\n]*\n)/, 5000);
          if (ack.trim() !== 'A') throw Error('UFS 写入失败');
        }
        if (pos % 8192 === 0 || end === data.length) report(Math.round((end / data.length) * 100));
      }
      const response = await this.link.until(/(?:^|\n)(?:OK|ERROR|\+CME ERROR:[^\n]*)\r?\n/, 10000);
      const info = response.match(/\+QFUPL:\s*(\d+)\s*,\s*(?:0x)?([\da-f]+)/i);
      if (!info || !response.trim().endsWith('OK')) throw Error('UFS 未确认写入');
      this.owned = name;
      if (Number(info[1]) !== data.length || parseInt(info[2], 16) !== checksum(data)) {
        await this.release();
        throw Error('上传长度或校验值不符，未播放');
      }
    }
    async start(key, data, level, report, valid = () => true) {
      await this.stop();
      if (await this.state()) throw Error('模组正在执行其他播放任务');
      if (key !== this.current) {
        await this.release();
        await this.upload(data, report);
        this.current = key;
      }
      if (!valid()) return;
      await this.cmd('AT+QAUDMOD=2');
      await this.volume(level);
      if (!valid()) return;
      await this.cmd('AT+QAUDPLAY="' + this.owned + '",0');
      this.playing = true;
    }
    async status() {
      this.playing = await this.state();
      return this.playing;
    }
    async finish() {
      await this.stop();
      await this.release();
    }
  }

  // Frame index for VBR and CBR MPEG Layer III. Excludes ID3 and artwork from audio packets.
  function frames(raw) {
    const views = [],
      times = [];
    let t = 0,
      p = 0;
    if (raw[0] === 73 && raw[1] === 68 && raw[2] === 51) {
      p = 10 + (raw[6] << 21) + (raw[7] << 14) + (raw[8] << 7) + raw[9];
      if (raw[5] & 16) p += 10;
    }
    while (p + 4 <= raw.length) {
      const b = raw[p + 1],
        c = raw[p + 2],
        version = (b >> 3) & 3;
      const sample = [44100, 48000, 32000][(c >> 2) & 3] / [4, 0, 2, 1][version];
      const rate = (
        version === 3
          ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
          : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
      )[c >> 4];
      if (raw[p] !== 255 || (b & 0xe6) !== 0xe2 || version === 1 || !sample || !rate) {
        if (views.length || p > raw.length - 4) break;
        p++;
        continue;
      }
      const samples = version === 3 ? 1152 : 576;
      const bytes = Math.floor(((samples / 8) * rate * 1000) / sample) + ((c >> 1) & 1);
      if (p + bytes > raw.length) break;
      views.push(p);
      times.push(t);
      t += samples / sample;
      p += bytes;
    }
    if (views.length < 3) throw Error('设备模式需要 MP3 音频，请换一首 MP3');
    views.push(p);
    times.push(t);
    return {
      data: raw.subarray(views[0], p),
      duration: t,
      block(second) {
        let start = times.findIndex((x) => x >= second - 0.00001);
        if (start < 0 || start >= times.length - 1) return null;
        let end = start + 1;
        while (end < views.length - 1 && views[end + 1] - views[start] <= 10240) end++;
        return { bytes: raw.subarray(views[start], views[end]), end: times[end] };
      },
    };
  }
  class QPython {
    constructor(link) {
      this.link = link;
      this.level = -1;
    }
    async cmd(text) {
      this.link.rx = '';
      await this.link.write('CP1 ' + text + '\n');
      const reply = await this.link.until(/(?:^|\n)CP1 (?:OK|ERR) [^\r\n]*\r?\n/, 4500);
      const m = reply.match(/CP1 (OK|ERR) ([^\r\n]*)/);
      if (m[1] === 'ERR') throw Error('板端返回 ' + m[2]);
      return m[2];
    }
    async hello() {
      if ((await this.cmd('HELLO')) !== 'EC200U 1') throw Error('板端程序版本不匹配');
      return 'QuecPython · USB';
    }
    async volume(v) {
      const n = Math.round(v * 11);
      if (n !== this.level) {
        await this.cmd('VOL ' + n);
        this.level = n;
      }
    }
    async stop() {
      await this.cmd('STOP');
    }
    async finish() {
      await this.stop();
    }
    async begin(ms, level, index = -1, total = 0) {
      await this.volume(level);
      await this.cmd('BEGIN ' + ms + ' ' + index + ' ' + total);
    }
    async push(block, keep) {
      for (let p = 0; p < block.bytes.length; p += 348) {
        if (!keep()) return false;
        const data = block.bytes.subarray(p, p + 348);
        const count = await this.cmd('D ' + p + ' ' + btoa(String.fromCharCode(...data)));
        if (Number(count) !== p + data.length) throw Error('USB 数据块长度不符');
      }
      if (!keep()) return false;
      await this.cmd('SEND ' + block.bytes.length + ' ' + Math.round(block.end * 1000));
      return true;
    }
  }
  scope.CoastBridge = { AT, QPython, Link, USBLink, frames, checksum };
})(globalThis);
