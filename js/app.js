// シナリオ付箋（スマホ用）
// ・パソコンで書き出した「パッチ」を読みこんで、シナリオを確認する
// ・場面ごとに付箋（コメント）を貼る
// ・会話イベントは、パソコンと同じエディタをそのまま使う
// ・書いたものは「おみやげ」1ファイルにまとめて、パソコンへ返す
(function () {

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const k in attrs) {
    if (k === 'class') e.className = attrs[k];
    else if (k === 'style') e.style.cssText = attrs[k];
    else if (k.startsWith('on')) e[k] = attrs[k];
    else if (attrs[k] !== null && attrs[k] !== undefined) e.setAttribute(k, attrs[k]);
  }
  for (const c of kids) if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  return e;
};

// ---------------- しまい場所（このスマホの中だけ） ----------------
const K = {
  patches: 'bgp_patches',
  cur: 'bgp_cur',
  name: 'bgp_name',
  set: 'bgp_set',
  notes: (g) => 'bgp_notes_' + g,
  files: (g) => 'bgp_files_' + g,
};
const get = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const set = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; }
  catch (e) { alert('スマホの保存領域がいっぱいかもしれません。おみやげを書き出して、古いゲームを外してください。'); return false; }
};

let patches = get(K.patches, {});
let cur = get(K.cur, '');
let myName = get(K.name, '');
let conf = Object.assign({ theme: 'dark', fs: 'm', saveTo: 'download' }, get(K.set, {}));
function applyConf() {
  document.documentElement.className = 'theme-' + conf.theme + ' fs-' + conf.fs;
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.setAttribute('content', conf.theme === 'dark' ? '#141a18' : '#f6f3ea');
}
applyConf();
if (!patches[cur]) cur = Object.keys(patches)[0] || '';

const patch = () => patches[cur] || null;
const notes = () => get(K.notes(cur), []);
const setNotes = (v) => set(K.notes(cur), v);
const files = () => get(K.files(cur), {});
const uid = () => 'n' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
const now = () => new Date().toISOString();
const ymd = (iso) => { const d = new Date(iso); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); };

// ---------------- 画面の切りかえ ----------------
function go(id) {
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === id));
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.go === id));
  scrollTo(0, 0);
  if (id === 'scrOut') renderOut();
  if (id === 'scrEvents') renderEvents();
  if (id === 'scrSet') { renderSet(); showBuild(); }
}
$$('#tabs button').forEach(b => b.onclick = () => go(b.dataset.go));

// ---------------- ゲームのえらび口 ----------------
function renderGames() {
  const sel = $('#gameSel');
  sel.innerHTML = '';
  const ids = Object.keys(patches);
  if (!ids.length) {
    sel.appendChild(h('option', { value: '' }, 'まだありません'));
    return;
  }
  for (const id of ids) sel.appendChild(h('option', { value: id }, (patches[id].game && patches[id].game.name) || id));
  sel.value = cur;
}
$('#gameSel').onchange = (e) => { cur = e.target.value; set(K.cur, cur); renderAll(); };

// ---------------- シナリオ（確認用） ----------------
function slotOf(p, id) { return ((p.scenario.timeline || {}).slots || []).find(s => s.id === id); }

// 新しい形（timeline）でも、古い形（days / day / slot）でも読めるようにする
function lines(p) {
  const sc = p.scenario || {};
  const scenes = sc.scenes || [];
  const tl = sc.timeline || {};
  const out = [];
  const used = new Set();
  const slots = tl.slots && tl.slots.length ? tl.slots
    : [{ id: 'morning', label: '朝', color: '#f0d089' }, { id: 'noon', label: '昼', color: '#9ccbe8' }, { id: 'night', label: '夜', color: '#9f93cf' }];
  const rows = tl.rows && tl.rows.length ? tl.rows
    : Array.from({ length: Math.max(1, +sc.days || 8) }, (_, i) => ({ id: 'd' + (i + 1), kind: 'day', label: (i + 1) + '日目' }));
  const rowOf = (s) => s.row || (s.day ? 'd' + s.day : '');
  const key = (s) => (s.time || '99:99');
  for (const r of rows) {
    if (r.kind === 'chapter') { out.push({ head: r.label, chapter: true }); continue; }
    const inRow = scenes.filter(s => rowOf(s) === r.id);
    out.push({ head: r.label, count: inRow.length });
    for (const sl of slots) {
      const list = inRow.filter(s => s.slot === sl.id).sort((a, b) => key(a).localeCompare(key(b)));
      for (const s of list) { out.push({ scene: s, slot: sl }); used.add(s.id); }
    }
    for (const s of inRow) if (!used.has(s.id)) { out.push({ scene: s }); used.add(s.id); }
  }
  const rest = scenes.filter(s => !used.has(s.id));
  if (rest.length) { out.push({ head: '時間を決めていない' }); for (const s of rest) out.push({ scene: s }); }
  return out;
}

function renderScenario() {
  const box = $('#scenarioBox');
  box.innerHTML = '';
  const p = patch();
  if (!p) {
    const em = h('div', { class: 'empty' },
      'まだゲームのデータがありません。', h('br'),
      'パソコンのゲームを続きから書くなら、下の「おみやげ」からパッチを読みこんでください。', h('br'), h('br'),
      'パッチがなくても、ここから書きはじめられます。');
    em.appendChild(h('div', { class: 'row', style: 'justify-content:center;margin-top:14px' },
      h('button', { class: 'primary', onclick: () => { go('scrOut'); setTimeout(() => $('#newGame').click(), 60); } }, 'まっさらから作る')));
    box.appendChild(em);
    return;
  }
  // ぜんたいへの付箋
  box.appendChild(h('div', { class: 'head' }, (p.game && p.game.name) || 'ゲーム'));
  box.appendChild(sceneBlock({ id: '*', title: '物語ぜんたいへの付箋', body: '' }, null, true));

  const list = lines(p);
  if (!list.some(x => x.scene)) {
    box.appendChild(h('div', { class: 'empty' }, 'このパッチには、まだ場面が入っていません。'));
    return;
  }
  for (const x of list) {
    if (x.head) {
      box.appendChild(h('div', { class: 'head' + (x.chapter ? ' chapter' : '') }, x.head));
      continue;
    }
    box.appendChild(sceneBlock(x.scene, x.slot, false));
  }
}

function sceneBlock(s, slot, whole) {
  const wrap = h('div', { class: 'scene' });
  wrap.appendChild(h('div', { class: 't' }, s.title || '（名前のない場面）'));
  const meta = h('div', { class: 'meta' });
  if (slot) {
    const sp = h('span', { class: 'slot' }, slot.label);
    sp.style.background = slot.color || '#8aa39a';
    meta.appendChild(sp);
  }
  if (s.time) meta.appendChild(h('span', { class: 'time' }, s.time));
  for (const w of String(s.who || '').split(/[,、]/).map(x => x.trim()).filter(Boolean)) meta.appendChild(h('span', { class: 'who' }, w));
  if (s.stage) meta.appendChild(h('span', { class: 'who' }, placeName(s.stage)));
  if (meta.children.length) wrap.appendChild(meta);

  if (s.body) {
    // 短い文はそのまま、長い文だけ短くたたんで「ぜんぶ読む」を出します
    const long = s.body.length > 70 || s.body.split('\n').length > 4;
    const body = h('div', { class: 'body' + (long ? ' clip' : '') }, s.body);
    wrap.appendChild(body);
    if (long) {
      const more = h('button', { class: 'more', type: 'button' }, '…ぜんぶ読む');
      more.onclick = () => {
        const nowClipped = body.classList.toggle('clip');
        more.textContent = nowClipped ? '…ぜんぶ読む' : 'とじる';
      };
      wrap.appendChild(more);
    }
  }

  const box = h('div', { class: 'notes' });
  const mine = notes().filter(n => n.scene === s.id);
  for (const n of mine) {
    const el = h('div', { class: 'note' }, n.text);
    el.appendChild(h('span', { class: 'by' }, (n.by || '名無し') + '　' + ymd(n.at)));
    el.appendChild(h('span', {
      class: 'x', onclick: () => { if (confirm('この付箋をはがしますか？')) { setNotes(notes().filter(x => x.id !== n.id)); renderScenario(); } },
    }, '×'));
    el.onclick = (e) => { if (!e.target.classList.contains('x')) editNote(n, s); };
    box.appendChild(el);
  }
  box.appendChild(h('button', { class: 'addnote', onclick: () => editNote(null, s) },
    whole ? '＋ ぜんたいに付箋を貼る' : '＋ 付箋を貼る'));
  wrap.appendChild(box);
  return wrap;
}

function placeName(id) {
  const p = patch();
  const pl = p && p.places && p.places[id];
  return (pl && pl.name) || id;
}

function editNote(note, scene) {
  const ta = h('textarea', { placeholder: '気づいたこと、直したいこと、足したい場面など' });
  ta.value = note ? note.text : '';
  openModal('付箋', [
    h('div', { class: 'hint' }, scene.title || ''),
    ta,
    h('div', { class: 'row' },
      h('button', {
        class: 'primary', onclick: () => {
          const t = ta.value.trim();
          if (!t) { ta.focus(); return; }
          const list = notes();
          if (note) { note.text = t; note.at = now(); setNotes(list.map(n => n.id === note.id ? note : n)); }
          else list.push({ id: uid(), scene: scene.id, sceneTitle: scene.title || '', text: t, by: myName || '名無し', at: now() }), setNotes(list);
          closeModal(); renderScenario();
        },
      }, '貼る'),
      h('button', { onclick: closeModal }, 'やめる')),
  ]);
  setTimeout(() => ta.focus(), 50);
}

// ---------------- 会話イベント（パソコンと同じエディタ） ----------------
function renderEvents() {
  const n = Object.keys(files()).length;
  $('#evSaved').textContent = n ? 'このスマホに、イベントの変更が ' + n + ' ファイルぶん たまっています。' : '';
  $('#evOpen').disabled = !patch();
}
$('#evOpen').onclick = () => {
  if (!patch()) return;
  const wrap = $('#evFrameWrap');
  wrap.innerHTML = '';
  wrap.appendChild(h('iframe', { src: 'tools/event_editor.html?g=' + encodeURIComponent(cur) + '&t=' + Date.now(), title: 'イベント・会話' }));
  $('#evOpen').textContent = '開き直す';
};
$('#evWide').onclick = () => {
  if (!$('#evFrameWrap').firstChild) $('#evOpen').click();
  document.body.classList.add('wide');
};
const exitWide = h('button', { id: 'exitWide', onclick: () => document.body.classList.remove('wide') }, '全画面をやめる');
document.body.appendChild(exitWide);

// エディタ（iframe）からの知らせ
addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type === 'bgp-saved') { renderEvents(); renderOut(); }
});

// ---------------- ファイルの保存（保存先は設定でえらべます） ----------------
const canPick = !!window.showSaveFilePicker;
async function putFile(name, text, type) {
  const blob = new Blob([text], { type: type || 'application/json' });
  const how = conf.saveTo || 'download';
  if (how === 'pick' && canPick) {
    try {
      const fh = await showSaveFilePicker({
        suggestedName: name,
        types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }],
      });
      const w = await fh.createWritable();
      await w.write(blob); await w.close();
      return 'えらんだ場所に保存しました（' + name + '）';
    } catch (e) { if (e && e.name === 'AbortError') return 'やめました'; }
  }
  if (how === 'share' && navigator.canShare) {
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return '送りました（' + name + '）'; }
      catch (e) { if (e && e.name === 'AbortError') return 'やめました'; }
    }
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.appendChild(a); a.click(); a.remove();
  return 'ダウンロードに保存しました（' + name + '）';
}

// ---------------- バックアップ ----------------
function backupData() {
  const games = {};
  for (const id of Object.keys(patches)) {
    games[id] = { patch: patches[id], notes: get(K.notes(id), []), files: get(K.files(id), {}) };
  }
  return { format: 'gos-phone-backup', version: 1, at: now(), name: myName, conf, cur, games };
}
function backupName() {
  const d = new Date();
  const dd = d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate());
  return 'シナリオ付箋_バックアップ_' + dd + '.json';
}
function two(n) { return ('0' + n).slice(-2); }

function restoreFrom(text) {
  let b;
  try { b = JSON.parse(text); } catch (e) { return '読めませんでした（ファイルがこわれているかもしれません）'; }
  if (!b || b.format !== 'gos-phone-backup') return 'これはバックアップのファイルではないようです。';
  const inFile = Object.keys(b.games || {}).length;
  const msg = 'バックアップから戻します。\n\n'
    + 'いまスマホにあるもの（ゲーム ' + Object.keys(patches).length + ' 個ぶんの付箋と会話）は、'
    + 'ファイルの中身に置きかわります。\n'
    + 'ファイルには ' + inFile + ' 個のゲームが入っています。\n\nよろしいですか？';
  if (!confirm(msg)) return 'やめました';
  for (const id of Object.keys(patches)) { localStorage.removeItem(K.notes(id)); localStorage.removeItem(K.files(id)); }
  patches = {};
  for (const id in (b.games || {})) {
    const g = b.games[id] || {};
    if (!g.patch) continue;
    patches[id] = g.patch;
    set(K.notes(id), g.notes || []);
    set(K.files(id), g.files || {});
  }
  if (!set(K.patches, patches)) return '保存領域がいっぱいで、戻せませんでした';
  if (b.name) { myName = b.name; set(K.name, myName); }
  if (b.conf) { conf = Object.assign(conf, b.conf); set(K.set, conf); applyConf(); }
  cur = (b.cur && patches[b.cur]) ? b.cur : (Object.keys(patches)[0] || '');
  set(K.cur, cur);
  renderAll();
  return Object.keys(patches).length + ' 個のゲームを戻しました。';
}

// ---------------- おみやげ ----------------
function souvenir() {
  const p = patch();
  return {
    format: 'gos-phone-souvenir', version: 1,
    game: cur, gameName: (p && p.game && p.game.name) || cur,
    by: myName || '名無し', at: now(),
    notes: notes(),
    files: files(),
  };
}

function renderOut() {
  const p = patch();
  const n = notes().length, f = Object.keys(files()).length;
  $('#outSum').innerHTML = '';
  $('#outSum').appendChild(h('div', {}, p ? ((p.game && p.game.name) || cur) : 'ゲームがえらばれていません'));
  $('#outSum').appendChild(h('div', { class: 'hint' }, '付箋 ' + n + ' 枚　／　イベントの変更 ' + f + ' ファイル'));
  $('#outShare').disabled = !p || (!n && !f);
  $('#outSave').disabled = !p || (!n && !f);

  const list = $('#patchList');
  list.innerHTML = '';
  for (const id of Object.keys(patches)) {
    const g = patches[id].game || {};
    const row = h('div', { class: 'item' + (id === cur ? ' on' : ''), onclick: () => { cur = id; set(K.cur, cur); renderAll(); } },
      h('div', { class: 'n' }, h('b', {}, g.name || id),
        h('span', {}, (patches[id].scenario && (patches[id].scenario.scenes || []).length || 0) + ' 場面　'
          + ymd(patches[id].madeAt || now()) + ' のデータ')),
      h('button', {
        class: 'mini', onclick: (e) => {
          e.stopPropagation();
          if (!confirm('「' + (g.name || id) + '」を外しますか？\n（この中の付箋とイベントの変更も消えます）')) return;
          delete patches[id]; set(K.patches, patches);
          localStorage.removeItem(K.notes(id)); localStorage.removeItem(K.files(id));
          if (cur === id) cur = Object.keys(patches)[0] || '';
          set(K.cur, cur); renderAll();
        },
      }, '外す'));
    list.appendChild(row);
  }
}

function outName() {
  const p = patch();
  const d = new Date();
  const dd = d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2);
  return ((p && p.game && p.game.id) || 'game') + '_おみやげ_' + dd + '.json';
}

$('#outSave').onclick = async () => {
  $('#outLog').textContent = await putFile(outName(), JSON.stringify(souvenir(), null, 1));
};

$('#outShare').onclick = async () => {
  const text = JSON.stringify(souvenir(), null, 1);
  const file = new File([text], outName(), { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: outName() });
      $('#outLog').textContent = '送りました。';
      return;
    }
  } catch (e) { /* 送るのをやめたとき */ }
  $('#outSave').click();
};

// ---------------- パッチの読みこみ ----------------
function takePatch(text, how) {
  let p;
  try { p = JSON.parse(text); } catch (e) { $('#outLog').textContent = '読めませんでした（ファイルがこわれているかもしれません）'; return; }
  if (!p || p.format !== 'gos-phone-patch') { $('#outLog').textContent = 'これはゲームのパッチではないようです。'; return; }
  const id = (p.game && p.game.id) || 'game';
  const had = !!patches[id];
  patches[id] = p;
  if (!set(K.patches, patches)) return;
  cur = id; set(K.cur, cur);
  renderAll();
  $('#outLog').textContent = (p.game.name || id) + ' を' + (had ? '新しくしました' : '読みこみました')
    + (had ? '（付箋はそのまま残っています）' : '') + '。' + how;
}

// ---------------- まっさらから作る（パッチがなくても使える） ----------------
// パッチと同じ形のデータを、その場で作ります。
// あとは読みこんだときとまったく同じように、シナリオ・会話・おみやげが使えます。
function blankId(name) {
  const base = String(name || '').toLowerCase().replace(/[^a-z0-9_]/g, '') || 'new';
  let id = base.slice(0, 16), n = 2;
  while (patches[id]) { id = base.slice(0, 14) + n; n++; }
  return id;
}

function makeBlank(name, kind) {
  const id = blankId(name);
  const sub = kind === '2.5d' ? 'ジャンプ' : '刈る';
  return {
    format: 'gos-phone-patch', version: 1, madeAt: now(), blank: true,
    game: { id: id, name: name, kind: kind, prefix: id + '_' },
    project: {
      id: id, name: name, storagePrefix: id + '_',
      subLabel: sub, subShort: sub,
      titleArtLabel: 'タイトルの絵', assetFit: kind === '2.5d' ? 'fit' : 'off',
      avoidLabel: 'ボタンを置かない範囲',
    },
    scenario: { days: 3, scenes: [], docs: [] },
    characters: { hero: { name: '主人公' } },
    areas: [
      { id: 'common', name: '共通（どこでも）', maps: [] },
      { id: 'area1', name: 'はじめの場所', maps: [] },
    ],
    eventFiles: { common: [], area1: [] },
    places: {}, items: {}, flowers: {},
  };
}

$('#newGame').onclick = () => {
  const nm = h('input', { type: 'text', placeholder: '例: ゆうやけの町', maxlength: '30' });
  const seg = h('div', { class: 'segment' },
    h('button', { class: 'on', 'data-k': '2d' }, '2D 探索'),
    h('button', { 'data-k': '2.5d' }, '2.5D 劇場'));
  let kind = '2d';
  seg.querySelectorAll('button').forEach((b) => {
    b.onclick = () => {
      kind = b.dataset.k;
      seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    };
  });
  openModal('まっさらから作る', [
    h('p', { class: 'hint' }, 'パソコンのパッチがなくても、ここから会話を書きはじめられます。'
      + '書いたものは「おみやげ」で持ち帰って、パソコンのゲームへ取りこめます。'),
    h('div', { class: 'row' }, nm),
    h('div', { class: 'hint' }, 'どちらの作りにしますか（あとからでも関係ありません）'),
    seg,
    h('div', { class: 'row' },
      h('button', {
        class: 'primary', onclick: () => {
          const name = nm.value.trim();
          if (!name) { nm.focus(); return; }
          const p2 = makeBlank(name, kind);
          patches[p2.game.id] = p2;
          if (!set(K.patches, patches)) return;
          cur = p2.game.id; set(K.cur, cur);
          closeModal();
          renderAll();
          go('scrEvents');
          $('#outLog').textContent = '「' + name + '」を作りました。会話を書いて、おみやげで持ち帰れます。';
        },
      }, 'これで作る'),
      h('button', { onclick: closeModal }, 'やめる')),
  ]);
  setTimeout(() => nm.focus(), 50);
};

$('#patchFile').onclick = () => $('#patchInput').click();
$('#patchInput').onchange = (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => takePatch(String(r.result), '');
  r.readAsText(f, 'utf-8');
  e.target.value = '';
};
$('#patchPaste').onclick = () => {
  const ta = h('textarea', { placeholder: 'パソコンでコピーしたパッチを、ここに貼り付けます' });
  openModal('貼り付けて読み込む', [ta, h('div', { class: 'row' },
    h('button', { class: 'primary', onclick: () => { const t = ta.value.trim(); closeModal(); if (t) takePatch(t, ''); } }, '読みこむ'),
    h('button', { onclick: closeModal }, 'やめる'))]);
  setTimeout(() => ta.focus(), 50);
};

// ---------------- 設定 ----------------
$('#who').onclick = () => go('scrSet');
$('#setToOut').onclick = () => go('scrOut');
$('#setName').oninput = (e) => { myName = e.target.value.trim(); set(K.name, myName); };
for (const b of $$('#setTheme button')) b.onclick = () => { conf.theme = b.dataset.theme; set(K.set, conf); applyConf(); renderSet(); };
for (const b of $$('#setFs button')) b.onclick = () => { conf.fs = b.dataset.fs; set(K.set, conf); applyConf(); renderSet(); };
for (const b of $$('#setSaveTo button')) b.onclick = () => {
  if (b.dataset.save === 'pick' && !canPick) { $('#bkLog').textContent = 'このブラウザでは「場所をえらぶ」は使えません。'; return; }
  conf.saveTo = b.dataset.save; set(K.set, conf); renderSet();
};
$('#bkMake').onclick = async () => {
  $('#bkLog').textContent = 'つくっています…';
  $('#bkLog').textContent = await putFile(backupName(), JSON.stringify(backupData()));
};
$('#bkLoad').onclick = () => $('#bkInput').click();
$('#bkInput').onchange = (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const r = new FileReader();
  r.onload = () => { $('#bkLog').textContent = restoreFrom(String(r.result)); };
  r.readAsText(f, 'utf-8');
};

function renderSet() {
  $('#setName').value = myName;
  $$('#setTheme button').forEach(b => b.classList.toggle('on', b.dataset.theme === conf.theme));
  $$('#setFs button').forEach(b => b.classList.toggle('on', b.dataset.fs === conf.fs));
  $$('#setSaveTo button').forEach(b => {
    b.classList.toggle('on', b.dataset.save === conf.saveTo);
    if (b.dataset.save === 'pick' && !canPick) b.style.opacity = '.45';
  });
  $('#saveToHint').textContent = conf.saveTo === 'share'
    ? '「送る」…… ほかのアプリ（Googleドライブ・LINEなど）へ渡して保存します。'
    : conf.saveTo === 'pick'
      ? '「場所をえらぶ」…… 保存するフォルダをそのつど選びます。'
        + (canPick ? '' : '（このブラウザでは使えないので、ダウンロードになります）')
      : '「ダウンロード」…… この端末のダウンロードフォルダに入ります。';
  const ids = Object.keys(patches);
  $('#setGames').textContent = ids.length
    ? '読みこんだゲーム ' + ids.length + ' 個　／　付箋 ' + notes().length + ' 枚'
    : 'まだゲームのデータがありません。おみやげの画面から、パッチを読みこむか「まっさらから作る」を押してください。';
}
function renderName() { /* 名前は設定画面で決めます */ }

// ---------------- 小窓 ----------------
function openModal(title, kids) {
  const box = $('#modalIn');
  box.innerHTML = '';
  box.appendChild(h('h3', {}, title));
  for (const k of kids) box.appendChild(k);
  $('#modal').hidden = false;
}
function closeModal() { $('#modal').hidden = true; }
$('#modal').onclick = (e) => { if (e.target.id === 'modal') closeModal(); };

// ---------------- アプリの新しさ（古いまま固まるのを防ぐ） ----------------
// スマホのアプリは、一度ひらくと中身を控えて（キャッシュして）おきます。
// パソコンで置きなおしたのに変わらないときは、ここから控えを捨てて取り直します。
function showBuild() {
  const el = $('#appBuild');
  if (!el) return;
  if (!navigator.serviceWorker || !navigator.serviceWorker.controller) {
    el.textContent = '版：（まだ控えていません。ネットにつないで開くと控えます）';
    return;
  }
  const ch = (e) => {
    if (e.data && e.data.build) {
      el.textContent = '版：' + e.data.build;
      navigator.serviceWorker.removeEventListener('message', ch);
    }
  };
  navigator.serviceWorker.addEventListener('message', ch);
  try { navigator.serviceWorker.controller.postMessage('build'); } catch (e) { /* 古い端末 */ }
  setTimeout(() => { if (/確認中/.test(el.textContent)) el.textContent = '版：（分かりませんでした）'; }, 1500);
}

$('#appUpdate') && ($('#appUpdate').onclick = async () => {
  const log = $('#appUpLog');
  log.textContent = '取り直しています…';
  try {
    if (navigator.serviceWorker) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r2 => r2.unregister()));
    }
    if (window.caches) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
    log.textContent = '取り直しました。画面を読み込み直します…';
    setTimeout(() => location.reload(true), 700);
  } catch (e) {
    log.textContent = 'うまくいきませんでした：' + e.message;
  }
});

// ---------------- はじめの用意 ----------------
function renderAll() { renderGames(); renderScenario(); renderEvents(); renderOut(); renderSet(); showBuild(); }
renderAll();

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { /* 置き場所によっては使えない */ }));
}

})();
