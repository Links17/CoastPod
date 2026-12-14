'use strict';
// Browser storage, recording and live audio. The EC200U edition exclusively uses the board for sound.
window.CoastMedia = (() => {
  const hw = window.boardPlayer;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function io(command) {
    hw.usedIO = true;
    const reply = await hw.access((d) => d.cmd('IO ' + command));
    if (reply.startsWith('IOERR ')) throw Error(reply.slice(6));
    return reply;
  }

  // Resolve only after the transaction commits. A USB acknowledgement can remove the board copy.
  async function storage(method, ...args) {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open(hw ? 'coastpod-board-memos' : 'coastpod-memos', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('memos', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(Error('无法打开本机录音库'));
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('memos', method.startsWith('get') ? 'readonly' : 'readwrite');
        const req = tx.objectStore('memos')[method](...args);
        tx.oncomplete = () => resolve(req.result);
        tx.onabort = () => reject(Error('保存失败，请检查浏览器的存储空间'));
      });
    } finally {
      db.close();
    }
  }

  async function microphone(onEnd) {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
      throw Error('此环境不支持录音，请用 Chrome 打开本地文件或 HTTPS 页面');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const release = () => stream.getTracks().forEach((t) => t.stop());
    try {
      const recorder = new MediaRecorder(stream);
      const chunks = [];
      let failed = false;
      const done = new Promise((resolve) => {
        recorder.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data);
        };
        recorder.onerror = () => {
          failed = true;
        };
        recorder.onstop = () => {
          release();
          resolve(failed ? null : new Blob(chunks, { type: recorder.mimeType }));
          onEnd();
        };
      });
      recorder.start(250);
      return async () => {
        if (recorder.state !== 'inactive') recorder.stop();
        const blob = await done;
        if (!blob?.size) throw Error('没有录到声音，请检查麦克风');
        return blob;
      };
    } catch (e) {
      release();
      throw e;
    }
  }

  function wavRate(bytes) {
    const field = (i) => String.fromCharCode(...bytes.slice(i, i + 4));
    const rate = new DataView(bytes.buffer).getUint32(28, true);
    if (
      field(0) !== 'RIFF' ||
      field(8) !== 'WAVE' ||
      field(12) !== 'fmt ' ||
      rate < 1000 ||
      rate > 384000
    )
      throw Error('录音不是有效的 WAV，已保留板端文件');
    return rate;
  }
  async function captureBoard(meta, archive, progress) {
    let reply = await io('DONE');
    for (let i = 0; i < 20 && reply === 'BUSY'; i++) {
      await wait(100);
      reply = await io('INFO');
    }
    const match = reply.match(/^(c[a-f0-9]{7}\.wav) (\d+)$/);
    if (!match || +match[2] <= 44 || +match[2] > 4 * 1024 ** 2)
      throw Error('未能读取板端录音，稍后可重试');
    const [, name, length] = match;
    const bytes = new Uint8Array(+length);
    for (let n = 0; n < bytes.length;) {
      const chunk = atob(await io('READ ' + n));
      if (!chunk.length || chunk.length > 330 || n + chunk.length > bytes.length)
        throw Error('录音长度不符');
      for (let j = 0; j < chunk.length; j++) bytes[n++] = chunk.charCodeAt(j);
      progress(Math.round((n / bytes.length) * 100));
    }
    const seconds = (bytes.length - 44) / wavRate(bytes);
    const id = 'usb-' + name;
    // A retry after a failed TF write should preserve the original location and date.
    const memo = { ...meta, seconds, id, blob: new Blob([bytes], { type: 'audio/wav' }) };
    const old = await storage('get', id);
    if (old && old.blob.size === memo.blob.size) {
      const previous = new Uint8Array(await old.blob.arrayBuffer());
      if (previous.every((value, i) => value === bytes[i])) Object.assign(memo, old);
      else memo.id += '-' + meta.date;
    } else if (old) memo.id += '-' + meta.date;
    await storage('put', memo);
    const saved = await io('SAVE ' + name + ' ' + length + (archive ? ' TF' : ' LOCAL'));
    if (saved !== 'SAVED') throw Error('本机已保存，板端未确认');
    return memo;
  }

  // Assemble bounded blocks from the response instead of waiting for EOF on live radio.
  async function* blocks(reader, signal) {
    let buf = new Uint8Array(8192),
      n = 0;
    try {
      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        for (let offset = 0; offset < value.length;) {
          const take = Math.min(buf.length - n, value.length - offset);
          buf.set(value.subarray(offset, offset + take), n);
          n += take;
          offset += take;
          if (n === buf.length) {
            yield buf;
            buf = new Uint8Array(8192);
            n = 0;
          }
        }
      }
      if (n) yield buf.subarray(0, n);
    } finally {
      await reader.cancel().catch(() => {});
    }
  }

  async function stationStream(source, signal) {
    const options = { signal, referrerPolicy: 'no-referrer', credentials: 'omit' };
    for (const url of [source.url, source.backup || source.url]) {
      try {
        const r = await fetch(url, options);
        if (r.ok && r.body) return r.body;
        await r.body?.cancel();
      } catch (e) {
        if (signal.aborted) throw e;
      }
    }
    throw Error('电台暂时离线，请切换频道');
  }

  async function boardAudio(source, signal, playing) {
    const valid = () => !signal.aborted;
    const live = !!source.url;
    const stream = live ? await stationStream(source, signal) : source.blob.stream();
    const reader = stream.getReader();
    let origin = 0,
      rate = 0,
      sent = 0,
      endMs = 0;
    for await (let bytes of blocks(reader, signal)) {
      if (!valid()) return;
      if (!rate) {
        if (live) {
          const first = CoastBridge.frames(bytes);
          // Drop a partial first frame, but retain the final split frame for the next write.
          bytes = bytes.subarray(first.data.byteOffset - bytes.byteOffset);
          rate = source.kbps * 125;
        } else rate = wavRate(bytes);
        await hw.access(async (d) => {
          await d.volume(sound.volume);
          if (valid()) await d.cmd('BEGIN 0 -1 0 ' + (live ? '3' : '2'));
        });
      }
      if (origin) await wait(Math.max(0, origin + endMs - performance.now() - 950));
      if (!valid()) return;
      sent += bytes.length;
      endMs = Math.max(endMs + 1, Math.round((1000 * sent) / rate));
      if (!(await hw.access((d) => d.push({ bytes, end: endMs / 1000 }, valid)))) return;
      if (!origin) origin = performance.now();
      else origin = Math.max(origin, performance.now() - endMs);
      playing();
    }
    if (!valid()) return;
    if (!origin) throw Error('没有收到音频');
    await wait(Math.max(0, origin + endMs - performance.now() + 180));
    if (live) throw Error('电台连接已结束');
  }

  function listen(source, playing, finish) {
    if (hw && (!hw.session || hw.at)) throw Error('请先连接 QuecPython 端口');
    sound.pause();
    const controller = new AbortController();
    const { signal } = controller;
    let audio, url;
    let timeout = setTimeout(() => done(Error('音源连接超时')), 14000);
    let started = false;
    function ready() {
      if (signal.aborted) return;
      clearTimeout(timeout);
      if (hw && source.url) timeout = setTimeout(() => done(Error('电台响应超时，请重新收听')), 7500);
      if (!started) playing();
      started = true;
    }
    function done(error) {
      if (signal.aborted) return;
      finish(error);
    }
    if (hw) {
      boardAudio(source, signal, ready).then(
        () => done(),
        (error) => done(error),
      );
    } else {
      audio = new Audio();
      audio.volume = sound.volume;
      audio.onplaying = ready;
      audio.onended = () => done();
      const start = (src, backup) => {
        if (signal.aborted) return;
        audio.src = src;
        audio.play().catch(() => {
          if (signal.aborted) return;
          if (backup && !started) start(backup);
          else done(Error('播放失败，请检查网络或切换频道'));
        });
      };
      audio.onerror = () => {
        if (started) done(Error('音频已中断，请重新播放'));
      };
      start(source.url || (url = URL.createObjectURL(source.blob)), source.backup || source.url);
    }
    return {
      volume(v) {
        if (audio) audio.volume = v;
      },
      close(lost) {
        clearTimeout(timeout);
        controller.abort();
        if (hw) {
          if (!lost && hw.session) hw.access((d) => d.stop()).catch(() => {});
        } else {
          audio.pause();
          audio.removeAttribute('src');
          audio.load();
          if (url) URL.revokeObjectURL(url);
        }
      },
    };
  }
  return { io, storage, microphone, captureBoard, listen };
})();
