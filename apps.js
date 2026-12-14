'use strict';
window.coastApps = (() => {
  const hw = window.boardPlayer,
    { io, storage, microphone, captureBoard, listen } = CoastMedia;
  const screen = $('tools');
  const titles = ['网络电台', '录音机', '声音地图', '体感控制', '电子宠物'];
  const stations = [
    {
      title: 'Radio Paradise',
      style: '独立 · 摇滚',
      kbps: 128,
      url: 'https://stream.radioparadise.com/mp3-128',
      backup: 'https://stream-uk1.radioparadise.com/mp3-128',
    },
    {
      title: 'FIP',
      style: '巴黎 · 爵士与流行',
      kbps: 128,
      url: 'https://icecast.radiofrance.fr/fip-midfi.mp3',
    },
    {
      title: 'Nightride',
      style: '夜行 · 合成器浪潮',
      kbps: 320,
      url: 'https://stream.nightride.fm/nightride.mp3',
    },
  ];
  const count = (i, n) => pad(i + 1) + ' / ' + pad(n);
  const message = (e) =>
    e.name === 'NotAllowedError' ? '未获得授权，请在浏览器中允许访问' : e.message || '设备暂不可用';
  const button = (id, txt, fn, cls = '') => {
    const b = el('button', cls, txt);
    b.id = id;
    b.onclick = fn;
    return b;
  };
  function actions(...nodes) {
    const row = el('div', 'actions');
    row.append(...nodes);
    screen.append(row);
  }
  let tab = -1,
    channel = 0,
    external,
    live = false;
  const visible = (n) => view === 'tools' && tab === n;
  function status() {
    $('viewName').textContent = titles[tab];
    $('count').textContent = [
      count(channel, stations.length),
      hw ? 'EC200U' : '本机',
      memos.length ? count(cursor, memos.length) : '00 / 00',
      motion.on ? '已开启' : '已关闭',
      'Lv. ' + level(),
    ][tab];
    $('toggle').setAttribute(
      'aria-label',
      tab === 1 ? '开始或停止录音' : tab <= 2 ? '播放或停止' : '播放或暂停',
    );
    document.body.classList.toggle('playing', !sound.paused || live || phase === 'recording');
  }
  function stopExternal(lost = false) {
    external?.close(lost);
    external = null;
    live = false;
    if (visible(0) || visible(2)) refreshPlay();
  }
  function refreshPlay() {
    status();
    const node = $('listen');
    if (node) node.textContent = external ? (live ? '停止' : '取消连接') : tab === 0 ? '收听' : '回放';
    if ($('onAir')) {
      $('onAir').textContent = live ? '● LIVE' : external ? '连接中…' : 'STEREO';
      $('onAir').classList.toggle('hot', live);
    }
  }
  function playSource() {
    if (external) return stopExternal();
    const src = tab === 0 ? stations[channel] : memos[cursor];
    if (!src) return open(1);
    try {
      external = listen(
        src,
        () => {
          live = true;
          refreshPlay();
        },
        (err) => {
          stopExternal();
          if (err)
            notify(err instanceof TypeError ? '无法获取电台音频，请换台或检查网络' : message(err));
        },
      );
      refreshPlay();
    } catch (e) {
      notify(message(e));
    }
  }
  function change(dir) {
    const total = tab === 0 ? stations.length : memos.length;
    if (!total) return;
    const playing = !!external;
    stopExternal();
    const next = (i) => (i + (dir % total) + total) % total;
    if (tab === 0) {
      channel = next(channel);
      radio();
    } else {
      cursor = next(cursor);
      map();
    }
    if (playing) playSource();
  }
  function radio() {
    const s = stations[channel];
    screen.innerHTML =
      '<div class="dial"><div class="band"><b>COAST FM</b><span id="onAir"></span></div><div class="ruler"></div><div class="channels"></div></div>';
    const panel = screen.querySelector('.channels');
    stations.forEach((st, i) => {
      const pick = button('channel' + i, 'CH ' + pad(i + 1), () => {
        if (channel !== i) change(i - channel);
      });
      pick.setAttribute('aria-pressed', i === channel);
      pick.title = st.title;
      panel.append(pick);
    });
    screen.querySelector('.ruler').style.setProperty('--tune', ((channel + 0.5) / 3) * 100 + '%');
    screen.append(
      el('strong', 'station', s.title),
      el('div', 'meta', s.style + '  ·  ' + s.kbps + ' kbps'),
    );
    actions(
      button('lastStation', '上一台', () => change(-1)),
      button('listen', '收听', playSource, 'primary'),
      button('newStation', '下一台', () => change(1)),
    );
    refreshPlay();
  }

  // Location is optional and scoped to a single recording session.
  let locating = false,
    point,
    geoTimer,
    geoTicket = 0,
    archive = false;
  function geoLabel() {
    if (!$('locate')) return;
    $('locate').textContent = point ? '已定位' : locating ? '定位中…' : '附加位置';
    $('locate').setAttribute('aria-pressed', locating);
  }
  function endLocation(lost = false) {
    geoTicket++;
    clearTimeout(geoTimer);
    if (hw && locating && !lost) io('LOC OFF').catch(() => {});
    locating = false;
    point = null;
    geoLabel();
  }
  async function location() {
    if (locating) return endLocation();
    const ticket = ++geoTicket;
    locating = true;
    geoLabel();
    const failed = () => {
      if (ticket !== geoTicket) return;
      endLocation();
      notify(hw ? '定位不可用，请检查 GNSS 固件和天线' : '未能定位，仍可保存无位置录音');
    };
    const found = (lat, lon) => {
      if (ticket !== geoTicket || !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return;
      point = { lat, lon };
      geoLabel();
    };
    if (!hw) {
      if (!navigator.geolocation) return failed();
      navigator.geolocation.getCurrentPosition(
        (p) => found(p.coords.latitude, p.coords.longitude),
        failed,
        { timeout: 30000, maximumAge: 0 },
      );
      return;
    }
    const poll = async () => {
      if (ticket !== geoTicket) return;
      try {
        const [state, lat, lon] = (await io('LOC GET')).split(' ');
        if (state === 'FIX') found(+lat, +lon);
        if (ticket === geoTicket) geoTimer = setTimeout(poll, 1000);
      } catch {
        failed();
      }
    };
    try {
      await io('LOC ON');
      poll();
    } catch {
      failed();
    }
  }

  let phase = '',
    started,
    stopMic,
    recordTimer,
    meta,
    pending = false,
    unsaved;
  const locked = () => !!phase;
  function recorder() {
    screen.innerHTML =
      '<div class="rec-head"><span>VOICE MEMO</span><span>15 秒上限</span></div><div id="recClock">00:00</div><div class="recTrack"><div></div></div>';
    const control = button('record', '', record, 'recButton');
    control.setAttribute('aria-label', '录音或停止');
    screen.append(control, el('div', 'caption'));
    const loc = button('locate', '附加位置', location);
    const tf = button('archive', 'TF 备份', () => {
      archive = !archive;
      recordState();
      tf.setAttribute('aria-pressed', archive);
    });
    tf.setAttribute('aria-pressed', archive);
    actions(
      loc,
      ...(hw ? [tf] : []),
      button('memories', '声音地图', () => open(2)),
    );
    geoLabel();
    recordState();
  }
  function recordState(progress = 0) {
    if (!visible(1)) return;
    status();
    const running = phase === 'recording',
      saving = phase === 'saving';
    const elapsed = running ? Math.min(15, (Date.now() - started) / 1000) : 0;
    const caption = screen.querySelector('.caption');
    caption.textContent = running
      ? '录音中，按中键停止'
      : saving
        ? '正在保存 ' + progress + '%'
        : phase
          ? '正在准备…'
          : pending
            ? '上次未完成，按中键重试保存'
            : '按中键录音 · 保存至本机' + (archive ? '和 TF' : '');
    $('recClock').textContent = saving ? progress + '%' : '00:' + pad(Math.floor(elapsed));
    screen.querySelector('.recTrack div').style.width = (saving ? progress : (elapsed / 15) * 100) + '%';
    $('record').classList.toggle('active', running);
    $('record').disabled = !!phase && !running;
    $('locate').disabled = !!phase || pending;
    $('memories').disabled = !!phase;
    if ($('archive')) $('archive').disabled = !!phase;
  }
  async function record() {
    if (phase === 'recording') return finishRecording();
    if (phase) return;
    phase = 'starting';
    recordState();
    try {
      if (hw) {
        const existing = await io('INFO');
        if (existing !== 'NONE') {
          if (!pending) {
            endLocation();
            pending = true;
            phase = '';
            recordState();
            notify('发现未保存的录音，再按一次可取回');
            return;
          }
          return finishRecording(true);
        }
        if (pending) {
          pending = false;
          phase = '';
          meta = null;
          recordState();
          notify('板端没有待取回的录音，按中键可开始新录音');
          return;
        }
      }
      if (unsaved) return finishRecording(true);
      sound.pause();
      const key = crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0').slice(1);
      meta = { date: Date.now(), id: Date.now().toString(36) + '-' + key };
      if (hw) await io('REC ' + key);
      else
        stopMic = await microphone(() => {
          if (phase === 'recording') finishRecording();
        });
      started = Date.now();
      phase = 'recording';
      recordState();
      recordTimer = setInterval(() => {
        if (Date.now() - started >= 15000) finishRecording();
        else recordState();
      }, 150);
    } catch (e) {
      phase = '';
      recordState();
      notify(message(e));
    }
  }
  async function finishRecording(retry = false) {
    if (!retry && phase !== 'recording') return;
    clearInterval(recordTimer);
    phase = 'saving';
    recordState();
    if (!retry) meta.point = point || null;
    else meta ??= { date: Date.now() };
    endLocation();
    try {
      if (hw) {
        await captureBoard(meta, archive, recordState);
      } else {
        if (!unsaved) {
          const seconds = (Date.now() - started) / 1000,
            blob = await stopMic();
          unsaved = { ...meta, seconds, blob };
        }
        await storage('put', unsaved);
      }
      unsaved = null;
      meta = null;
      pending = false;
      phase = '';
      notify(archive ? '已保存到本机和 TF 卡' : '录音已存入本机');
      if (visible(1)) open(2);
    } catch (e) {
      phase = '';
      pending = !!hw || !!unsaved;
      recordState();
      notify(hw && archive ? '保存未完成，请检查 TF 卡或关闭备份重试' : message(e));
    } finally {
      stopMic = null;
    }
  }

  let memos = [],
    cursor = 0,
    mapTicket = 0;
  async function readMap() {
    const id = ++mapTicket;
    screen.replaceChildren(el('div', 'meta', '正在读取录音…'));
    memos = [];
    cursor = 0;
    status();
    try {
      const items = await storage('getAll');
      if (!visible(2) || id !== mapTicket) return;
      memos = items.sort((a, b) => b.date - a.date);
      map();
    } catch {
      if (visible(2)) screen.textContent = '无法读取本机录音，请检查浏览器存储权限';
    }
  }
  function map() {
    const item = memos[cursor];
    const earth = el('div', 'earth');
    screen.replaceChildren(earth);
    memos.forEach(({ point }, i) => {
      if (!point) return;
      const pin = button(
        'pin' + i,
        '',
        () => change(i - cursor),
        'mapPin' + (i === cursor ? ' current' : ''),
      );
      pin.setAttribute('aria-label', '选择录音 ' + (i + 1));
      pin.style.left = ((point.lon + 180) / 360) * 100 + '%';
      pin.style.top = ((90 - point.lat) / 180) * 100 + '%';
      earth.append(pin);
    });
    if (!item) {
      screen.append(
        el('strong', 'mapName', '还没有声音足迹'),
        el('div', 'meta', '录音前可选择附加位置'),
      );
      actions(button('newMemo', '开始第一段录音', () => open(1), 'primary'));
    } else {
      const date = new Date(item.date),
        pt = item.point;
      const name =
        pad(date.getMonth() + 1) +
        '/' +
        pad(date.getDate()) +
        '  ' +
        pad(date.getHours()) +
        ':' +
        pad(date.getMinutes());
      const title = el('div', 'mapName');
      title.append(
        button('lastMemo', '‹', () => change(-1)),
        el('strong', '', name + '   ·   ' + time(Math.max(1, Math.round(item.seconds)))),
        button('nextMemo', '›', () => change(1)),
      );
      screen.append(
        title,
        el('div', 'meta', pt ? pt.lat.toFixed(4) + '°, ' + pt.lon.toFixed(4) + '°' : '此录音未附加位置'),
      );
      actions(
        button('exportMemo', '导出', () => download(item)),
        button('listen', '回放', playSource, 'primary'),
        button('removeMemo', '删除', () => remove(item)),
      );
    }
    refreshPlay();
  }
  function download(item) {
    const a = el('a'),
      type = item.blob.type.split(';')[0];
    a.download =
      'CoastPod-' +
      item.date +
      '.' +
      ({ 'audio/wav': 'wav', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' }[type] || 'webm');
    a.href = URL.createObjectURL(item.blob);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  async function remove(item) {
    if (!confirm('删除本机的这段录音和附加位置？TF 卡上的备份将保留。')) return;
    stopExternal();
    try {
      await storage('delete', item.id);
      if (visible(2)) readMap();
    } catch {
      notify('未能删除本机录音');
    }
  }

  // Motion remains enabled across views. Gestures never trigger recording or location.
  const motion = { on: false, starting: false, ticket: 0, xyz: [0, 0, 0], status: '点按下方动作可试用' };
  const gestures = {
    left: '左甩 · 上一首',
    right: '右甩 · 下一首',
    face: '翻面 · 暂停',
    twice: '双击 · 收藏',
  };
  function gesture(action) {
    if (!gestures[action] || locked() || document.querySelector('dialog[open]') || visible(1)) return;
    if (action === 'face') {
      if (external) stopExternal();
      if (!sound.paused) sound.pause();
    } else if (action === 'twice') {
      if (external) return notify('请在播放歌曲时收藏');
      if (!favs.has(track.id)) $('like').click();
      notify('已喜欢 · ' + track.title);
    } else step(action === 'left' ? -1 : 1);
    motion.status = gestures[action];
    motionReadout();
    if (visible(4)) stroke();
  }
  function motionPage() {
    screen.innerHTML = '<div class="meters"></div><div class="sensorText"></div><div class="try"></div>';
    for (const [i, axis] of ['X', 'Y', 'Z'].entries()) {
      const row = el('div', 'axis');
      row.innerHTML = '<b>' + axis + '</b><div><i></i></div><span></span>';
      screen.querySelector('.meters').append(row);
    }
    Object.entries(gestures).forEach(([id, name]) =>
      screen.querySelector('.try').append(button('test-' + id, name, () => gesture(id))),
    );
    actions(button('sensor', '', motionSwitch, 'primary'));
    motionReadout();
    status();
  }
  function motionReadout() {
    if (!visible(3)) return;
    screen.querySelector('.sensorText').textContent = motion.status;
    $('sensor').textContent = motion.starting
      ? '正在检测…'
      : motion.on
        ? '关闭体感'
        : hw
          ? '开启板载体感'
          : '开启设备体感';
    $('sensor').disabled = motion.starting;
    all('.axis').forEach((row, i) => {
      const n = motion.xyz[i],
        v = clamp(n / 40, -50, 50),
        bar = row.querySelector('i');
      bar.style.width = Math.abs(v) + '%';
      bar.style.left = 50 + Math.min(0, v) + '%';
      row.querySelector('span').textContent = motion.on ? (n / 1000).toFixed(2) + ' g' : '—';
    });
    status();
  }
  function motionOff(lost = false, tip = '点按下方动作可试用') {
    motion.ticket++;
    clearTimeout(motion.timer);
    clearTimeout(motion.timeout);
    window.removeEventListener('devicemotion', acceleration);
    if (hw && (motion.on || motion.starting) && !lost) io('MOTION OFF').catch(() => {});
    Object.assign(motion, { on: false, starting: false, xyz: [0, 0, 0], status: tip });
    motionReadout();
  }
  async function motionSwitch() {
    if (motion.starting) return;
    if (motion.on) return motionOff();
    const id = ++motion.ticket;
    motion.starting = true;
    motionReadout();
    const fail = (e) => {
      if (motion.ticket !== id) return;
      motionOff(false, '体感不可用，仍可点按试用');
      notify(e.message === 'LIS_NOT_FOUND' ? '未找到 LIS2DH12，请检查 S502 和 I²C 总线' : message(e));
    };
    const poll = async () => {
      try {
        const [x, y, z, event] = (await io('MOTION GET')).split(' ');
        if (motion.ticket !== id) return;
        motion.xyz = [+x, +y, +z];
        if (event !== '-') gesture(event);
        motionReadout();
        motion.timer = setTimeout(poll, 240);
      } catch (e) {
        fail(e);
      }
    };
    try {
      if (hw) await io('MOTION ON');
      else {
        if (!window.DeviceMotionEvent) throw Error('此设备不支持体感');
        if (
          DeviceMotionEvent.requestPermission &&
          (await DeviceMotionEvent.requestPermission()) !== 'granted'
        )
          throw Error('未获得体感权限');
      }
      if (motion.ticket !== id) return;
      Object.assign(motion, {
        on: true,
        starting: false,
        status: '体感已开启 · 离开此页仍有效',
        last: -2000,
        tap: -2000,
        down: 0,
        flipped: false,
        prev: null,
      });
      motionReadout();
      if (hw) poll();
      else {
        motion.timeout = setTimeout(() => fail(Error('没有收到加速度数据')), 3000);
        window.addEventListener('devicemotion', acceleration);
      }
    } catch (e) {
      fail(e);
    }
  }
  function acceleration(e) {
    const g = e.accelerationIncludingGravity;
    if (!g || ![g.x, g.y, g.z].every(Number.isFinite)) return;
    clearTimeout(motion.timeout);
    const [x, y, z] = (motion.xyz = [g.x, g.y, g.z].map((n) => Math.round((n * 1000) / 9.80665)));
    const prev = motion.prev,
      t = performance.now();
    motion.prev = [x, y, z];
    motionReadout();
    if (!prev) return;
    if (z < -720) motion.down ||= t;
    if (z > -380) {
      motion.down = 0;
      motion.flipped = false;
    }
    if (t - motion.last < 1250) return;
    let event;
    if (motion.down && !motion.flipped && t - motion.down >= 450) {
      event = 'face';
      motion.flipped = true;
    } else if (Math.abs(x) > 1250 && Math.abs(x - prev[0]) > 480 && Math.abs(x) > Math.abs(z))
      event = x > 0 ? 'right' : 'left';
    else if (z - prev[2] > 760 && z > 1420) {
      const gap = t - motion.tap;
      if (gap >= 105 && gap <= 480) event = 'twice';
      else if (gap > 480) motion.tap = t;
    }
    if (event) {
      motion.last = t;
      motion.tap = -2000;
      gesture(event);
    }
  }

  // Hand-drawn pixel sprite with an independent expression layer.
  const pixels = [
    '   11       11   ',
    '   121     121   ',
    '   12411111421   ',
    '  1222223222221  ',
    '  1222233322221  ',
    ' 122233333332221 ',
    ' 122313333313221 ',
    ' 133313333313331 ',
    ' 134433343334431 ',
    '  1333313133331  ',
    '   11333333311 11',
    '   1555555551 121',
    '   12233633211131',
    '  12233333332221 ',
    '  1333133313331  ',
    '   11111111111   ',
  ];
  function sprite() {
    const colors = ['', '#332c41', '#ec894d', '#fff2cc', '#ff9490', '#457c9c', '#ffe574'];
    let svg = '<svg viewBox="0 0 17 16" shape-rendering="crispEdges" aria-hidden="true">';
    pixels.forEach((line, y) =>
      [...line].forEach((c, x) => {
        if (c !== ' ')
          svg += '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="' + colors[+c] + '"/>';
      }),
    );
    return svg + '</svg>';
  }
  const pet = { xp: 0, food: 70, at: Date.now(), ...read('mikan', {}) };
  const level = () => 1 + Math.floor(pet.xp / 60);
  let reply = '',
    replyTimer,
    lastStroke = 0;
  function grow() {
    const units = Math.floor((Date.now() - pet.at) / 1800000);
    if (units > 0) {
      pet.food = Math.max(0, pet.food - units);
      pet.at += units * 1800000;
      save('mikan', pet);
    }
  }
  function petPage() {
    grow();
    screen.innerHTML =
      '<div class="petSea"><div class="sun"></div><div class="clouds"></div><span class="songNote">♪</span><button id="cat" aria-label="摸摸橘子">' +
      sprite() +
      '</button></div><div id="reply"></div><div class="petStats"><span>饱腹</span><div><b></b></div><span>经验</span><div><b></b></div></div>';
    $('cat').onclick = stroke;
    actions(button('feed', '喂小鱼', feed), button('stroke', '摸摸橘子', stroke, 'primary'));
    petStatus();
  }
  function petStatus() {
    if (!visible(4)) return;
    $('reply').textContent =
      reply ||
      (pet.food < 20
        ? '喵，想吃小鱼了…'
        : sound.paused
          ? '一起听首歌吧！'
          : '正在听《' + track.title + '》');
    screen.querySelector('.petSea').classList.toggle('awake', !sound.paused || !!reply);
    const stats = all('.petStats b');
    stats[0].style.width = pet.food + '%';
    stats[1].style.width = ((pet.xp % 60) / 60) * 100 + '%';
    status();
  }
  function say(text) {
    save('mikan', pet);
    reply = text;
    petStatus();
    clearTimeout(replyTimer);
    replyTimer = setTimeout(() => {
      reply = '';
      petStatus();
    }, 2100);
  }
  function feed() {
    if (pet.food >= 100) return say('吃饱啦，呼噜呼噜…');
    pet.food = Math.min(100, pet.food + 20);
    pet.xp += 2;
    say('小鱼真香！');
  }
  function stroke() {
    if (Date.now() - lastStroke > 1800) {
      pet.xp++;
      lastStroke = Date.now();
    }
    say('呼噜呼噜 ♡');
  }
  let heard = 0;
  setInterval(() => {
    if ((live && visible(0)) || (!sound.paused && sound.readyState >= 3)) {
      if (++heard >= 30) {
        grow();
        pet.xp += 3;
        pet.food = Math.max(0, pet.food - 1);
        heard = 0;
        save('mikan', pet);
      }
    }
    petStatus();
  }, 1000);

  function leave() {
    stopExternal();
    if (tab === 1) endLocation();
    mapTicket++;
    if (tab === 2) memos = [];
    screen.replaceChildren();
    tab = -1;
  }
  function open(n) {
    if (locked()) return notify('请先停止录音并等待保存');
    leave();
    tab = n;
    switchView('tools');
    screen.className = ['radio', 'recorder', 'atlas', 'motion', 'pet'][n];
    [radio, recorder, readMap, motionPage, petPage][n]();
  }
  function back() {
    if (locked()) return notify('请先停止录音并等待保存');
    const i = tab + 2;
    leave();
    switchView('menu');
    selected = i;
    drawMenu();
  }
  function center() {
    [playSource, record, playSource, motionSwitch, stroke][tab]?.();
  }
  function intercept(key, dir) {
    if (view !== 'tools' || tab > 2) return false;
    if (key === 'toggle') center();
    else if (tab !== 1) change(dir);
    return true;
  }
  function disconnected() {
    stopExternal(true);
    endLocation(true);
    motionOff(true);
    if (phase === 'recording') {
      clearInterval(recordTimer);
      phase = '';
      pending = true;
      recordState();
    }
  }
  window.addEventListener('pagehide', () => {
    if (phase === 'recording') finishRecording();
    if (external) stopExternal();
    endLocation();
    motionOff();
  });
  window.addEventListener('beforeunload', (e) => {
    if (locked() || unsaved) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  return {
    open,
    back,
    center,
    locked,
    status,
    intercept,
    disconnected,
    stopExternal,
    volume: (v) => external?.volume(v),
    turn(by) {
      if ((tab === 0 || tab === 2) && !external) {
        change(by);
        return true;
      }
      return false;
    },
    leavingView() {
      if (tab >= 0 && !locked()) leave();
    },
  };
})();
