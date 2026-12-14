'use strict';
const $ = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];
const icons = {
  prev: '<path fill="currentColor" stroke="none" d="M1 5h2.6v14H1zM13 5v14L3 12zm10 0v14l-10-7z"/>',
  next: '<path fill="currentColor" stroke="none" d="M23 5h-2.6v14H23zM11 5v14l10-7zM1 5v14l10-7z"/>',
  playpause:
    '<path fill="currentColor" stroke="none" d="M1 4.7v14.6L12 12zM14 5h3.1v14H14zm6.2 0h3.1v14h-3.1z"/>',
  keyboard:
    '<rect x="1.5" y="5" width="21" height="14" rx="3"/><path d="M5 9h.1m3.4 0h.1m3.4 0h.1m3.4 0h.1m3.4 0h.1M5 12h.1m3.4 0h.1m3.4 0h.1m3.4 0h.1m3.4 0h.1M8 15h8"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  close: '<path d="M6 6l12 12M6 18L18 6"/>',
  heart:
    '<path d="M20.4 5.5C17.8 3 14 3.7 12 6.4 10 3.7 6.2 3 3.6 5.5c-2.5 2.6-2 6.3.5 9L12 21l7.9-6.5c2.5-2.7 3-6.4.5-9z"/>',
  list: '<path d="M3 5h12M3 11h8m-8 6h5m10.5 0V5l3 2.1"/><ellipse cx="15.5" cy="17.5" rx="3.1" ry="2.6"/>',
  repeat: '<path d="M3 11V9a3 3 0 013-3h14l-3-3m3 3-3 3m4 4v2a3 3 0 01-3 3H4l3 3m-3-3 3-3"/>',
  single:
    '<path d="M3 11V9a3 3 0 013-3h14l-3-3m3 3-3 3m4 4v2a3 3 0 01-3 3H4l3 3m-3-3 3-3m4-4 1.5-1v5"/>',
  shuffle:
    '<path d="M3 6h3c5 0 7 12 12 12h3m-3-3 3 3-3 3M3 18h3c2 0 3-1.5 4-3m4-6c1-1.5 2-3 4-3h3m-3-3 3 3-3 3"/>',
  lyrics:
    '<path d="M6 3.5h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-6L7 22v-3.5H6a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3Z"/><path d="M7.5 9h9M7.5 13h6"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
  volume: '<path d="M3 9h4l5-5v16l-5-5H3zm13-1a6 6 0 010 8m3-11a10 10 0 010 14"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
};
const icon = (name) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  icons[name] +
  '</svg>';
all('[data-icon]').forEach((el) => (el.innerHTML = icon(el.dataset.icon)));
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}
const read = (k, fallback) => {
  try {
    return JSON.parse(localStorage.getItem('coast:' + k)) ?? fallback;
  } catch {
    return fallback;
  }
};
function save(k, v) {
  try {
    localStorage.setItem('coast:' + k, JSON.stringify(v));
  } catch {}
}
const sound = window.boardPlayer || $('sound'),
  seek = $('seek'),
  wheel = $('wheel'),
  shelf = $('shelf');
const queue = [
  {
    id: 'coast',
    title: '沿海公路',
    artist: '蓝色时刻',
    cover: 'assets/coast.png',
    src: 'assets/coast.mp3',
    duration: 106.96,
    words: window.coastLyrics,
    origin: '原创念白',
  },
  {
    id: '68d7c4c7-6ca7-4558-aef0-0483831851b4',
    title: 'Summer breeze',
    artist: 'zero-project feat. Dia Yiannopoulou',
    src: 'assets/summer.mp3',
    cover: 'assets/summer.jpg',
    duration: 167.16,
    license: 'CC BY 3.0',
    licenseURL: 'https://creativecommons.org/licenses/by/3.0/',
    source: 'https://www.jamendo.com/track/1657249',
  },
  {
    id: 'df54255a-fe35-4b9f-91fe-1eb4519e918c',
    title: 'Night Palette Reprise',
    artist: 'Peter Rudenko',
    src: 'assets/night.mp3',
    cover: 'assets/night.jpg',
    duration: 122.69,
    instrumental: true,
    license: 'CC BY 3.0',
    licenseURL: 'https://creativecommons.org/licenses/by/3.0/',
    source: 'https://www.jamendo.com/track/556536',
  },
];
let track,
  view = 'now',
  tab = 'queue',
  mode = 0,
  selected = 0,
  lyricLines = [],
  active = -1;
let online = [],
  loadState = '',
  searchController,
  volumeTimer,
  noticeTimer;
const favs = new Set(read('likes', []));
// Restore only public catalog references. Never store local files or their metadata.
for (const saved of read('favoriteTracks', [])) {
  if (!favs.has(saved.id) || !urlOK(saved.src) || queue.some((x) => x.id === saved.id)) continue;
  queue.push({
    id: saved.id,
    remote: true,
    title: saved.title,
    artist: saved.artist,
    duration: saved.duration,
    src: urlOK(saved.src),
    cover: urlOK(saved.cover) || 'assets/record.svg',
    source: urlOK(saved.source),
    licenseURL: urlOK(saved.licenseURL),
    license: saved.license,
    instrumental: saved.instrumental,
  });
}
function persistFavorites() {
  save(
    'likes',
    [...favs].filter((id) => !id.startsWith('local:')),
  );
  save(
    'favoriteTracks',
    queue
      .filter((x) => x.remote && favs.has(x.id))
      .map(({ id, title, artist, duration, src, cover, source, licenseURL, license, instrumental }) => ({
        id,
        title,
        artist,
        duration,
        src,
        cover,
        source,
        licenseURL,
        license,
        instrumental,
      })),
  );
}
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const pad = (n) => String(n).padStart(2, '0');
const time = (t) => (isFinite(t) ? Math.floor(t / 60) + ':' + pad(Math.floor(t % 60)) : '–:––');
const duration = () => (Number.isFinite(sound.duration) ? sound.duration : track.duration || 0);
function notify(text) {
  clearTimeout(noticeTimer);
  $('notice').textContent = text;
  $('notice').hidden = false;
  noticeTimer = setTimeout(() => ($('notice').hidden = true), 2550);
}
function setFinish(color) {
  const choices = all('.finishes button');
  if (!choices.some((b) => b.className === color)) color = 'silver';
  $('player').className = color;
  choices.forEach((b) => b.setAttribute('aria-pressed', String(b.className === color)));
  save('color', color);
}
all('.finishes button').forEach((b) => (b.onclick = () => setFinish(b.className)));
setFinish(read('color', 'silver'));
function syncStatus() {
  if (view === 'tools' && window.coastApps) return coastApps.status();
  let status = sound.currentTime > 0 ? '已暂停' : '准备播放';
  if (!sound.paused) status = sound.readyState < 3 ? '缓冲中…' : '正在播放';
  if (sound.error) status = '播放失败';
  if (window.boardPlayer) status = sound.state;
  $('viewName').textContent = view === 'menu' ? '主菜单' : view === 'lyrics' ? '歌词' : status;
  $('count').textContent = pad(queue.indexOf(track) + 1) + ' / ' + pad(queue.length);
  $('toggle').setAttribute('aria-label', sound.paused ? '播放' : sound.at ? '停止' : '暂停');
  document.body.classList.toggle('playing', !sound.paused);
}
function refreshLike() {
  const yes = favs.has(track.id);
  $('like').setAttribute('aria-pressed', yes);
  $('like').title = yes ? '取消喜欢' : '喜欢';
}
$('like').onclick = () => {
  if (favs.has(track.id)) favs.delete(track.id);
  else favs.add(track.id);
  refreshLike();
  persistFavorites();
};
$('mode').onclick = () => {
  mode = (mode + 1) % 3;
  const name = ['列表循环', '单曲循环', '随机播放'][mode];
  $('mode').firstElementChild.innerHTML = icon(['repeat', 'single', 'shuffle'][mode]);
  $('mode').classList.toggle('active', mode > 0);
  $('mode').title = name;
  $('mode').setAttribute('aria-label', name);
  notify(name);
};
$('mode').title = '列表循环';
function showVolume(v) {
  sound.volume = clamp(v, 0, 1);
  window.coastApps?.volume(sound.volume);
  if (!window.boardPlayer) save('volume', sound.volume);
  const val = Math.round(sound.volume * 100) + '%';
  $('vol').value = sound.volume;
  $('vol').style.setProperty('--progress', val);
  $('volume').querySelector('span').textContent = val;
  $('volume').hidden = false;
  clearTimeout(volumeTimer);
  volumeTimer = setTimeout(() => ($('volume').hidden = true), 1550);
}
sound.volume = window.boardPlayer ? 0.36 : clamp(read('volume', 0.72), 0, 1);
$('vol').oninput = () => showVolume(+$('vol').value);
function parseLyrics(raw = '') {
  const lines = [],
    plain = [];
  const offset = Number(raw.match(/\[offset:\s*([+-]?\d+)\]/i)?.[1] || 0) / 1000;
  for (const s of raw.split(/\r?\n/)) {
    const tags = [...s.matchAll(/\[(\d+):(\d{1,2})(?:[.:](\d+))?\]/g)];
    const text = s.replace(/\[.*?\]|<\d+:\d+\.\d+>/g, '').trim();
    if (!text) continue;
    if (!tags.length) plain.push({ text });
    for (const [, m, sec, frac] of tags)
      lines.push({ t: Math.max(0, m * 60 + Number(sec) + Number('0.' + (frac || 0)) - offset), text });
  }
  return lines.length ? lines.sort((a, b) => a.t - b.t) : plain;
}
function refreshLyrics() {
  lyricLines = parseLyrics(track.words);
  active = -1;
  const list = $('lyrics');
  list.replaceChildren();
  if (!lyricLines.length) {
    const label = track.searching ? '正在匹配歌词…' : track.instrumental ? '纯音乐' : '暂无歌词';
    const info = el('div', 'placeholder', label);
    const choose = el('button', '', '导入 LRC 歌词');
    choose.onclick = pickFiles;
    info.append(choose);
    list.append(info);
    $('line').textContent = label;
  } else {
    lyricLines.forEach(({ t, text }) => {
      const b = el('button', '', text);
      if (t == null) b.disabled = true;
      else
        b.onclick = () => {
          if (sound.at) return notify('AT 模式不支持歌词跳转');
          jump(t);
          play();
        };
      list.append(b);
    });
    $('line').textContent = lyricLines[0].text;
  }
  $('line').classList.toggle('muted', !lyricLines.length);
  list.scrollTop = 0;
  syncLyric(true);
}
function syncLyric(force = false) {
  if (lyricLines[0]?.t == null) return;
  let index = lyricLines.findLastIndex((x) => x.t <= sound.currentTime + 0.03);
  index = Math.max(index, 0);
  if (!force && index === active) return;
  const list = $('lyrics');
  list.children[active]?.classList.remove('active');
  active = index;
  const line = list.children[index];
  line.classList.add('active');
  $('line').textContent = lyricLines[index].text;
  if (view === 'lyrics') {
    const y =
      line.getBoundingClientRect().top -
      list.getBoundingClientRect().top +
      list.scrollTop -
      (list.clientHeight - line.offsetHeight) / 2;
    list.scrollTo({
      top: y,
      behavior: force || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }
}
async function matchOnline(song) {
  if (!song.remote || song.words || song.instrumental || song.searched) return;
  song.searching = song.searched = true;
  try {
    const query = new URLSearchParams({ track_name: song.title, artist_name: song.artist });
    const response = await fetch('https://lrclib.net/api/search?' + query, {
      signal: AbortSignal.timeout(9000),
    });
    if (!response.ok) throw Error('lyrics');
    const norm = (s) => s?.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const matches = (await response.json()).filter(
      (x) =>
        norm(x.trackName) === norm(song.title) &&
        norm(x.artistName) === norm(song.artist) &&
        (!song.duration || Math.abs(x.duration - song.duration) < 4),
    );
    const match = matches.find((x) => x.syncedLyrics) || matches[0];
    if (match && !song.words) {
      song.words = match.syncedLyrics || match.plainLyrics || '';
      song.instrumental = match.instrumental;
    }
  } catch {
    song.searched = false;
  } finally {
    song.searching = false;
    if (track === song) refreshLyrics();
  }
}
function progress() {
  const len = duration(),
    t = sound.currentTime || 0;
  seek.max = len || 1;
  seek.disabled = !len || !!sound.at;
  seek.value = t;
  seek.style.setProperty('--progress', (len ? (t / len) * 100 : 0) + '%');
  $('elapsed').textContent = time(t);
  $('total').textContent = len ? time(len) : '–:––';
  syncLyric();
}
function jump(at) {
  if (sound.at) return notify('AT 模式不支持进度跳转');
  if (duration()) sound.currentTime = clamp(at, 0, duration());
  progress();
}
seek.oninput = () => jump(+seek.value);
function play() {
  sound.play().catch((err) => {
    if (err.name !== 'AbortError') notify('无法播放，请检查文件或网络后重试');
  });
}
function toggle() {
  if (window.coastApps?.intercept('toggle')) return;
  if (!sound.paused) return sound.pause();
  if (sound.error) sound.load();
  play();
}
function setImage(img, url) {
  img.referrerPolicy = 'no-referrer';
  img.onerror = () => {
    img.onerror = null;
    img.src = 'assets/record.svg';
  };
  img.src = url;
}
function showArt() {
  $('cover').alt = track.title + ' 封面';
  setImage($('cover'), track.cover);
  setImage($('haze'), track.cover);
}
function loadSong(song, autoplay = true) {
  if (window.coastApps?.locked()) return notify('请先完成录音');
  window.coastApps?.stopExternal();
  track = song;
  sound.src = song.src;
  $('songName').textContent = song.title;
  $('songName').title = song.title;
  $('songName').classList.toggle('long', song.title.length > 12);
  $('artist').textContent = song.artist;
  $('artist').title = song.artist;
  document.title = song.title + ' · ' + song.artist + ' — CoastPod';
  showArt();
  refreshLike();
  matchOnline(song);
  refreshLyrics();
  syncStatus();
  progress();
  if (shelf.open) renderList();
  if (autoplay) play();
}
function step(dir, auto = false) {
  if (!auto && window.coastApps?.intercept('step', dir)) return;
  let n = queue.indexOf(track);
  if (mode === 1 && auto) {
    jump(0);
    play();
    return;
  }
  if (mode === 2 && queue.length > 1) dir = 1 + Math.floor(Math.random() * (queue.length - 1));
  loadSong(queue[(n + dir + queue.length) % queue.length]);
}
sound.ontimeupdate = progress;
sound.onseeked = progress;
sound.onloadedmetadata = () => {
  track.duration = duration();
  progress();
};
sound.onpause = sound.onplay = sound.onplaying = sound.onwaiting = sound.oncanplay = syncStatus;
sound.onended = () => step(1, true);
sound.onerror = () => {
  syncStatus();
  notify(track.remote ? '原站音频暂不可用，试试其他曲目' : '无法读取音频，请检查文件格式');
};
$('prev').onclick = () => step(-1);
$('next').onclick = () => step(1);
$('toggle').onclick = toggle;
$('art').onclick = () => {
  const img = $('zoom').querySelector('img');
  setImage(img, track.cover);
  img.alt = track.title;
  $('zoom').showModal();
};
// The same menu and transport work with touch, a mouse, or the arrow keys.
const menuItems = [
  ['返回播放', () => switchView('now')],
  ['播放列表', () => showLibrary('queue')],
  ...['网络电台', '录音机', '声音地图', '体感控制', '电子宠物'].map((label, i) => [
    label,
    () => coastApps.open(i),
  ]),
  ['我喜欢的', () => showLibrary('favs')],
  ['开放曲库', () => showLibrary('open')],
  ['导入音乐', pickFiles],
];
function drawMenu() {
  $('menu').replaceChildren();
  menuItems.forEach(([label, doIt], i) => {
    const b = el('button', i === selected ? 'selected' : '', label);
    const arrow = el('i');
    arrow.innerHTML = icon('right');
    b.append(arrow);
    b.onclick = () => {
      switchView('now');
      doIt();
    };
    $('menu').append(b);
  });
  if (view === 'menu') {
    const menu = $('menu'),
      item = menu.children[selected];
    const delta = item.getBoundingClientRect().top - menu.getBoundingClientRect().top;
    if (delta < 0) menu.scrollTop += delta;
    else if (delta + item.offsetHeight > menu.clientHeight)
      menu.scrollTop += delta + item.offsetHeight - menu.clientHeight;
  }
}
function switchView(v) {
  if (view === 'tools' && v !== 'tools') {
    if (window.coastApps?.locked()) return notify('请先完成录音');
    window.coastApps?.leavingView();
  }
  view = v;
  $('now').hidden = $('line').hidden = v !== 'now';
  $('tools').hidden = v !== 'tools';
  $('timeline').hidden = v === 'menu' || v === 'tools';
  $('menu').hidden = v !== 'menu';
  $('lyrics').hidden = v !== 'lyrics';
  $('volume').hidden = true;
  if (v === 'menu') {
    selected = 0;
    drawMenu();
  }
  if (v === 'lyrics') syncLyric(true);
  syncStatus();
}
function back() {
  if (view === 'tools') return coastApps.back();
  switchView(view === 'now' ? 'menu' : 'now');
}
function center() {
  if (view === 'tools') return coastApps.center();
  if (view === 'menu') $('menu').children[selected].click();
  else switchView(view === 'now' ? 'lyrics' : 'now');
}
$('center').onclick = $('words').onclick = $('line').onclick = center;
$('back').onclick = back;
function turn(by) {
  if (view === 'tools' && coastApps.turn(by)) return;
  if (view === 'menu') {
    selected = (selected + (by % menuItems.length) + menuItems.length) % menuItems.length;
    drawMenu();
  } else showVolume(sound.volume + by * 0.04);
}
let drag = null,
  blockClick = false;
wheel.onpointerdown = (e) => {
  blockClick = false;
  if (e.target.closest('#center') || e.button !== 0 || !e.isPrimary) return;
  const box = wheel.getBoundingClientRect();
  const angle = (p) =>
    Math.atan2(p.clientY - box.top - box.height / 2, p.clientX - box.left - box.width / 2);
  drag = { id: e.pointerId, angle, last: angle(e), moved: 0 };
  e.target.closest('button, section').setPointerCapture(e.pointerId);
};
wheel.onpointermove = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const a = drag.angle(e),
    d = a - drag.last;
  drag.last = a;
  drag.moved += Math.atan2(Math.sin(d), Math.cos(d));
  const unit = view === 'menu' ? 0.42 : 0.19;
  const ticks = Math.trunc(drag.moved / unit);
  if (ticks) {
    blockClick = true;
    drag.moved -= ticks * unit;
    turn(ticks);
  }
};
wheel.onpointerup = wheel.onpointercancel = () => {
  drag = null;
};
wheel.addEventListener(
  'click',
  (e) => {
    if (blockClick && e.detail) {
      e.preventDefault();
      e.stopPropagation();
      blockClick = false;
    }
  },
  true,
);
wheel.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    turn(Math.sign(e.deltaY) * (view === 'menu' ? 1 : -1));
  },
  { passive: false },
);
let focusNavigation = false;
document.addEventListener('pointerdown', () => (focusNavigation = false));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') focusNavigation = true;
  if (document.querySelector('dialog[open]') || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.target.matches('input') && e.key.startsWith('Arrow')) return;
  if ((e.key === 'Enter' || e.key === ' ') && focusNavigation && e.target.matches('button')) return;
  if (e.key.startsWith('Arrow')) focusNavigation = false;
  const fn = {
    ' ': toggle,
    Enter: center,
    Escape: back,
    ArrowLeft: () => step(-1),
    ArrowRight: () => step(1),
    ArrowDown: () => turn(view === 'menu' ? 1 : -1),
    ArrowUp: () => turn(view === 'menu' ? -1 : 1),
  }[e.key];
  if (fn) {
    e.preventDefault();
    if (!e.repeat || ['ArrowUp', 'ArrowDown'].includes(e.key)) fn();
  }
});
all('dialog').forEach((d) => {
  d.querySelector('.close').onclick = () => d.close();
  d.addEventListener('click', (e) => {
    const rect = d.getBoundingClientRect();
    if (
      e.target === d &&
      (e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom)
    )
      d.close();
  });
});
$('help').onclick = () => $('manual').showModal();
$('library').onclick = () => showLibrary('queue');
$('add').onclick = $('import').onclick = pickFiles;
all('.tabs button').forEach((b) => (b.onclick = () => chooseTab(b.dataset.tab)));
function showLibrary(next) {
  if (window.coastApps?.locked()) return notify('请先完成录音');
  chooseTab(next);
  shelf.showModal();
  if (next === 'open') $('query').focus();
}
function chooseTab(next) {
  tab = next;
  all('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('finder').hidden = $('credit').hidden = tab !== 'open';
  $('import').hidden = tab === 'open';
  renderList();
  $('results').scrollTop = 0;
  if (tab === 'open' && !online.length && !loadState) {
    $('query').value = 'summer';
    searchMusic('summer');
  }
}
function addToQueue(song) {
  let item = queue.find((x) => x.id === song.id);
  if (!item) {
    queue.push(song);
    item = song;
    syncStatus();
  }
  return item;
}
function urlOK(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}
function link(label, url) {
  const a = el('a', '', label);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}
function renderList() {
  const list = $('results');
  list.replaceChildren();
  const songs = tab === 'queue' ? queue : tab === 'favs' ? queue.filter((x) => favs.has(x.id)) : online;
  const empty =
    tab === 'open'
      ? loadState || '换个关键词试试'
      : tab === 'favs'
        ? '点播放页的爱心，把喜欢的歌放到这里。'
        : '';
  if (!songs.length) {
    list.append(el('div', 'empty', empty));
    return;
  }
  for (const song of songs) {
    const row = el('div', 'row' + (song.id === track.id ? ' current' : ''));
    const b = el('button', 'track'),
      img = el('img');
    img.loading = 'lazy';
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    setImage(img, song.cover);
    const meta = el('span', 'meta');
    meta.append(el('strong', '', song.title), el('small', '', song.artist));
    b.append(img, meta);
    b.title = '播放 ' + song.title + ' · ' + song.artist;
    b.onclick = () => {
      shelf.close();
      switchView('now');
      loadSong(addToQueue(song));
    };
    const aux = el('div', 'aux');
    if (song.source)
      aux.append(link(song.duration ? time(song.duration) + ' ↗' : '来源 ↗', song.source));
    else if (song.duration) aux.append(el('span', '', time(song.duration)));
    if (song.licenseURL) aux.append(link(song.license, song.licenseURL));
    else aux.append(el('span', '', song.origin));
    row.append(b, aux);
    const act = el('button', 'action');
    const action = (which, title, handler) => {
      const i = el('i');
      i.innerHTML = icon(which);
      act.append(i);
      act.setAttribute('aria-label', title);
      act.title = title;
      act.onclick = handler;
      row.append(act);
    };
    if (tab === 'open') {
      const exists = queue.some((x) => x.id === song.id);
      action(exists ? 'check' : 'plus', exists ? '已在列表中' : '加入播放列表', () => {
        addToQueue(song);
        renderList();
      });
      act.disabled = exists;
    } else if (tab === 'favs') {
      action('minus', '取消喜欢', () => {
        favs.delete(song.id);
        persistFavorites();
        refreshLike();
        renderList();
      });
    } else if (song.local || song.remote) {
      action('minus', favs.has(song.id) ? '移出列表并取消喜欢' : '移出列表', () => {
        const idx = queue.indexOf(song);
        queue.splice(idx, 1);
        favs.delete(song.id);
        persistFavorites();
        if (track === song) loadSong(queue[idx % queue.length], !sound.paused);
        if (song.local) URL.revokeObjectURL(song.src);
        if (song.cover.startsWith('blob:')) URL.revokeObjectURL(song.cover);
        syncStatus();
        renderList();
      });
    }
    list.append(row);
  }
}
function onlineCover(item) {
  const id = item.audio_set?.foreign_landing_url?.match(/\/album\/(\d+)/)?.[1];
  if (item.source === 'jamendo' && id)
    return 'https://usercontent.jamendo.com/?type=album&id=' + id + '&width=300';
  return urlOK(item.thumbnail) || 'assets/record.svg';
}
async function searchMusic(q) {
  q = q.trim();
  if (!q) return;
  searchController?.abort();
  const controller = (searchController = new AbortController());
  const timer = setTimeout(() => controller.abort(), 16000);
  online = [];
  loadState = '正在搜索「' + q + '」…';
  renderList();
  try {
    const query = new URLSearchParams({ q, category: 'music', license: 'by,cc0,by-sa', page_size: 16 });
    const response = await fetch('https://api.openverse.org/v1/audio/?' + query, {
      signal: controller.signal,
    });
    if (!response.ok) throw Error(response.status);
    const { results } = await response.json();
    if (controller !== searchController) return;
    online = results
      .filter((x) => urlOK(x.url) && x.duration > 20000)
      .map((x) => ({
        id: x.id,
        title: x.title || '未命名',
        artist: x.creator || '佚名',
        src: urlOK(x.url),
        duration: x.duration / 1000,
        cover: onlineCover(x),
        remote: true,
        source: urlOK(x.foreign_landing_url),
        licenseURL: urlOK(x.license_url),
        license:
          (x.license === 'cc0' ? 'CC0' : x.license === 'by-sa' ? 'CC BY-SA' : 'CC BY') +
          ' ' +
          (x.license_version || ''),
        instrumental: x.tags?.some((tag) => tag.name === 'instrumental'),
      }));
    loadState = online.length ? '' : '没有找到可播放的曲目，请换个关键词。';
  } catch (err) {
    if (controller !== searchController) return;
    loadState =
      err.message === '429' ? '曲库访问频繁，请稍后再试。' : '暂时连不上曲库，可以重试或播放内置音乐。';
  } finally {
    clearTimeout(timer);
    if (tab === 'open' && controller === searchController) {
      renderList();
      $('results').scrollTop = 0;
    }
  }
}
$('finder').onsubmit = (e) => {
  e.preventDefault();
  searchMusic($('query').value);
};
all('.examples button').forEach(
  (b) =>
    (b.onclick = () => {
      $('query').value = b.textContent;
      searchMusic(b.textContent);
    }),
);
// Local media are read in the browser only. A sidecar takes precedence over tags.
const stem = (f) => f.name.replace(/\.[^.]+$/, '');
const lyricFile = (f) => /\.lrc$/i.test(f.name);
const artworkFile = (f) => /\.(png|jpe?g|webp)$/i.test(f.name);
function pickFiles() {
  if (window.coastApps?.locked()) return notify('请先完成录音');
  shelf.close();
  $('files').click();
}
function tagsOf(file) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({}), 3000);
    const finish = (tags) => {
      clearTimeout(timer);
      resolve(tags);
    };
    if (!window.jsmediatags) return finish({});
    window.jsmediatags.read(file, { onSuccess: (data) => finish(data.tags), onError: () => finish({}) });
  });
}
async function setSidecar(song, file) {
  if (lyricFile(file)) {
    const data = await file.arrayBuffer();
    let raw = new TextDecoder().decode(data);
    if (raw.includes('\ufffd')) raw = new TextDecoder('gb18030').decode(data);
    if (!parseLyrics(raw).length) throw Error('歌词文件里没有可读的文字');
    song.words = raw;
  } else if (artworkFile(file)) {
    if (song.cover.startsWith('blob:')) URL.revokeObjectURL(song.cover);
    song.cover = URL.createObjectURL(file);
  }
}
async function importFiles(files) {
  if (window.coastApps?.locked()) return notify('请先完成录音');
  const audio = files.filter(
    (f) => f.type.startsWith('audio/') || /\.(mp3|flac|wav|ogg|m4a|aac|opus|webm)$/i.test(f.name),
  );
  const extras = files.filter((f) => lyricFile(f) || artworkFile(f));
  if (!audio.length && !extras.length) return notify('请选择音频、图片或 LRC 歌词文件');
  try {
    if (!audio.length) {
      const song = track;
      for (const file of extras) await setSidecar(song, file);
      if (track === song) {
        showArt();
        refreshLyrics();
      }
      notify('已更新「' + song.title + '」');
      return;
    }
    let first;
    for (const file of audio) {
      const tags = await tagsOf(file);
      const name = stem(file),
        split = name.split(' - ');
      const song = {
        id: 'local:' + crypto.getRandomValues(new Uint32Array(4)).join('-'),
        src: URL.createObjectURL(file),
        local: true,
        origin: '本地',
        title: tags.title || split.at(-1),
        artist: tags.artist || (split.length > 1 ? split[0] : '本地音乐'),
        words: tags.lyrics?.lyrics || tags.USLT?.data?.lyrics || '',
        cover: 'assets/record.svg',
      };
      const pic = tags.picture;
      if (typeof song.words !== 'string') song.words = '';
      if (pic?.data && /^image\/(jpeg|jpg|png|webp)$/i.test(pic.format)) {
        song.cover = URL.createObjectURL(new Blob([new Uint8Array(pic.data)], { type: pic.format }));
      }
      for (const f of extras) {
        if (audio.length === 1 || stem(f).toLowerCase() === name.toLowerCase())
          await setSidecar(song, f);
      }
      addToQueue(song);
      first ??= song;
    }
    switchView('now');
    loadSong(first);
    notify('已导入 ' + audio.length + ' 首音乐');
  } catch (e) {
    notify(e.message || '文件读取失败');
  }
}
$('files').onchange = (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  importFiles(files);
};
window.addEventListener('dragover', (e) => {
  e.preventDefault();
  if (e.dataTransfer.types.includes('Files')) $('drop').hidden = false;
});
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) $('drop').hidden = true;
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  $('drop').hidden = true;
  all('dialog[open]').forEach((d) => d.close());
  importFiles([...e.dataTransfer.files]);
});
loadSong(queue[0], false);
