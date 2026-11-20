// イベントエディタ: src/events/ のエリア別イベントをカード形式で編集・プレビュー・保存する
(function () {

const $ = (s) => document.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const k in attrs) {
    if (k === 'class') e.className = attrs[k];
    else if (k === 'style') e.style.cssText = attrs[k];
    else if (k.startsWith('on')) e[k] = attrs[k];
    else if (k === 'value') e.value = attrs[k];
    else if (k === 'checked') e.checked = attrs[k];
    else e.setAttribute(k, attrs[k]);
  }
  for (const c of kids) if (c !== null && c !== undefined) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  return e;
};

// ---------------- データ ----------------
// イベントはエリアごとのファイルに分かれている。編集中は1列に並べ、各イベントに _area（所属エリア）を持たせる。
let areas = JSON.parse(JSON.stringify(GOS.EVENT_AREAS || [{ id: 'common', name: '共通', maps: [] }]));
let events = [];
for (const a of areas) {
  for (const ev of ((GOS.EVENT_FILES || {})[a.id] || [])) {
    const c = JSON.parse(JSON.stringify(ev));
    c._area = a.id;
    events.push(c);
  }
}
let chars = JSON.parse(JSON.stringify(GOS.CHARACTERS || {}));
let cur = 0;
let dirty = false;
let areaFilter = (events[0] && events[0]._area) || (areas[0] && areas[0].id);   // いま選んでいるエリア（新しいイベントの追加先）
const savedAreaIds = new Set(areas.map(a => a.id));   // 保存済みのエリア（ファイルが既にある）

const areaIndex = (id) => { const i = areas.findIndex(a => a.id === id); return i < 0 ? 999 : i; };
const areaName = (id) => { const a = areas.find(x => x.id === id); return a ? a.name : id; };
// エリアの並び順に揃える（同じエリアの中の順番は保つ）
function sortByArea() {
  const curEv = events[cur];
  events = events.map((e, i) => [e, i]).sort((p, q) => (areaIndex(p[0]._area) - areaIndex(q[0]._area)) || (p[1] - q[1])).map(p => p[0]);
  cur = Math.max(0, events.indexOf(curEv));
}
window.EDITOR_DIRTY = () => dirty;
window.EDITOR_SAVE = () => save();   // 制作ノートの「変更をすべて保存」から呼ばれる

let evWhere = '';            // 「どこで？」でえらんでいる部屋（ステージ）

const ON_TYPES = {
  talk: '話しかけた・調べた',
  area: '場所に入った',
  pickup: '拾った',
  defeat: '見張りをやりすごした',
};

// ---------------- 候補（入力補助） ----------------
// 2.5Dは STAGES、2Dは MAPS（どちらでも動くようにする）
function allMaps() { return Object.assign({}, GOS.STAGES || GOS.MAPS || {}, GOS.STAGES_CUSTOM || GOS.MAPS_CUSTOM || {}); }

// 2Dは「部屋」、2.5Dは「ステージ」と呼ぶ
const PLACE = (window.GOS && GOS.STAGES) ? 'ステージ' : '部屋';
// 置いたもの・範囲の「呼び名」（無ければID）
const niceName = (o) => o.name || o.label || o.id || o.type;

// 場面に部屋（ステージ）が決められていれば、その中だけを候補にする。
// 決められている部屋がどれも見つからないときは、ぜんぶから選べるようにする（設定が古いとき用）
function placeFilter(area, maps) {
  if (!area || !area.maps || !area.maps.length) return null;
  const live = area.maps.filter(id => maps[id]);
  return live.length ? live : null;
}

// 候補を、部屋（ステージ）ごとにまとめて返す
function targetGroups(on, areaId) {
  const maps = allMaps();
  const area = areaId && areas.find(a => a.id === areaId);
  const only = placeFilter(area, maps);
  if (on === 'pickup') {
    const out = [];
    const items = Object.keys(GOS.ITEMS || {}).map(k => ({ key: k, label: GOS.ITEMS[k].name }));
    if (items.length) out.push({ id: 'items', name: 'もちもの', items });
    const flowers = Object.keys(GOS.FLOWERS || {}).map(k => ({ key: k, label: GOS.FLOWERS[k].name }));
    if (flowers.length) out.push({ id: 'flowers', name: '花', items: flowers });
    return out;
  }
  const out = [];
  for (const id in maps) {
    if (only && !only.includes(id)) continue;
    const m = maps[id], items = [];
    if (on === 'talk') {
      // 同じ目印（ID か 種類）のものは、ひとつにまとめる。呼び名があるほうを選ぶ
      const by = new Map();
      for (const o of (m.objects || [])) {
        if (['light', 'hide', 'guard', 'camera'].includes(o.type)) continue;
        const key = o.id || o.type;
        const nm = o.name || o.label || '';
        const cur = by.get(key);
        if (!cur) by.set(key, { nm, n: 1 });
        else { cur.n++; if (!cur.nm && nm) cur.nm = nm; }
      }
      for (const [key, v] of by) {
        items.push({ key, label: (v.nm || key) + (v.n > 1 ? '（同じものが' + v.n + 'つ。ぜんぶに起きます）' : '') });
      }
    }
    if (on === 'area') for (const t of (m.triggers || [])) items.push({ key: t.id, label: t.name || t.id });
    if (on === 'defeat') for (const e of (m.objects || [])) {
      if (e.id && (e.type === 'guard' || e.type === 'camera')) items.push({ key: e.id, label: niceName(e) });
    }
    if (items.length) out.push({ id, name: m.name || id, items });
  }
  return out;
}

function targetOptions(on, areaId) {
  const maps = allMaps(), set = new Map();
  const area = areaId && areas.find(a => a.id === areaId);
  const only = placeFilter(area, maps);
  for (const id in maps) {
    if (only && !only.includes(id)) continue;
    const m = maps[id];
    if (on === 'talk') {
      for (const o of (m.objects || [])) {
        if (['light', 'hide', 'guard', 'camera'].includes(o.type)) continue;
        const key = o.id || o.type;
        set.set(key, niceName(o) + '（' + (m.name || id) + '）');
      }
    }
    if (on === 'area') for (const t of (m.triggers || [])) set.set(t.id, (t.name || t.id) + '（' + (m.name || id) + 'の範囲）');
    if (on === 'defeat') for (const e of (m.objects || [])) if (e.id && (e.type === 'guard' || e.type === 'camera')) set.set(e.id, niceName(e) + '（' + (m.name || id) + '）');
  }
  if (on === 'pickup') {
    for (const k in GOS.ITEMS) set.set(k, GOS.ITEMS[k].name);
    for (const k in (GOS.FLOWERS || {})) set.set(k, GOS.FLOWERS[k].name);
  }
  return set;
}

function allFlags() {
  const set = new Set();
  const walk = (steps) => (steps || []).forEach(s => {
    if (s.type === 'flag' && s.name) set.add(s.name);
    (s.cond || []).forEach(c => { if (c.flag) set.add(c.flag); (c.count || []).forEach(f => set.add(f)); });
    walk(s.then); walk(s.else); (s.options || []).forEach(o => walk(o.steps));
  });
  for (const ev of events) {
    (ev.cond || []).forEach(c => { if (c.flag) set.add(c.flag); (c.count || []).forEach(f => set.add(f)); });
    walk(ev.steps);
  }
  return [...set].sort();
}

function objectIds() {
  const maps = allMaps(), set = new Set();
  for (const id in maps) for (const o of (maps[id].objects || [])) if (o.id) set.add(o.id);
  return [...set];
}

function datalist(id, values) {
  let dl = document.getElementById(id);
  if (!dl) { dl = h('datalist', { id }); document.body.appendChild(dl); }
  dl.innerHTML = '';
  for (const v of values) dl.appendChild(h('option', { value: Array.isArray(v) ? v[0] : v }, Array.isArray(v) ? v[1] : ''));
}

// ---------------- 命令の定義 ----------------
const SE_IDS = ['cut', 'rustle', 'pickup', 'note', 'flower', 'ok', 'back', 'hurt', 'hit', 'heart', 'heal'];
// BGMの一覧（assets/bgm に置いたファイル名。素材キットの一覧から読み取ります）
let BGM_IDS = ((window.ASSET_MANIFEST || {}).groups || [])
  .filter(g => g.dir === 'assets/bgm')
  .flatMap(g => g.items.map(i => i.file.replace(/\.[^.]+$/, '')));
if (!BGM_IDS.length) BGM_IDS = ['title', 'field'];

const STEP = {
  say:       { label: 'セリフ', color: '#8fd0e8' },
  choice:    { label: '選択肢', color: '#e0a86a' },
  if:        { label: '条件で分岐', color: '#c79ede' },
  flag:      { label: 'フラグ', color: '#9fd18a', fields: [['name', 'フラグ名', 'text', 'dl-flags'], ['value', '', 'bool']] },
  objective: { label: '目的を変える', color: '#e8d9a8', fields: [['text', '新しい目的', 'text']] },
  give:      { label: 'アイテムを渡す', color: '#7fbf6a', fields: [['item', 'アイテム', 'item']] },
  take:      { label: 'アイテムを取り上げる', color: '#7fbf6a', fields: [['item', 'アイテム', 'item']] },
  show:      { label: '設置物を出す', color: '#b8d0e8', fields: [['target', '設置物のID', 'text', 'dl-objs']] },
  hide:      { label: '設置物を消す', color: '#b8d0e8', fields: [['target', '設置物のID', 'text', 'dl-objs']] },
  fade:      { label: '暗転 / 明転', color: '#93a49a', fields: [['to', '', 'select', [[1, '暗くする'], [0, '明るくする']]]] },
  teleport:  { label: '主人公を移動（同じ部屋）', color: '#93a49a', fields: [['x', 'X', 'number'], ['y', 'Y', 'number'], ['dir', '向き', 'select', [['down', '下'], ['up', '上'], ['left', '左'], ['right', '右']]]] },
  travel:    { label: '別の部屋へ移動', color: '#93a49a', fields: [['map', '部屋', 'map'], ['x', 'X', 'number'], ['y', 'Y', 'number']] },
  wait:      { label: '待つ', color: '#93a49a', fields: [['ms', 'ミリ秒', 'number']] },
  se:        { label: '効果音', color: '#d98f5e', fields: [['id', '音', 'select', SE_IDS.map(x => [x, x])]] },
  bgm:       { label: 'BGMを変える', color: '#d98f5e', fields: [['id', '曲', 'select', BGM_IDS.map(x => [x, x])]] },
  heal:      { label: 'HPを全回復', color: '#9fd18a', fields: [] },
  ending:    { label: 'エンディング', color: '#d2604f', fields: [['kind', '', 'select', [['petrify', '石化エンディング'], ['reconcile', '和解エンディング']]]] },
  stop:      { label: 'ここでイベント終了', color: '#d2604f', fields: [] },
};

function newStep(type) {
  switch (type) {
    case 'say': return { type, who: '', text: '' };
    case 'choice': return { type, text: '', options: [{ label: 'はい', steps: [] }, { label: 'いいえ', steps: [] }] };
    case 'if': return { type, cond: [{ flag: '' }], then: [], else: [] };
    case 'flag': return { type, name: '', value: true };
    case 'objective': return { type, text: '' };
    case 'give': case 'take': return { type, item: Object.keys(GOS.ITEMS)[0] };
    case 'show': case 'hide': return { type, target: '' };
    case 'fade': return { type, to: 1 };
    case 'teleport': return { type, x: 1, y: 1, dir: 'down' };
    case 'travel': return { type, map: Object.keys(allMaps())[0], x: 2, y: 9 };
    case 'wait': return { type, ms: 500 };
    case 'se': return { type, id: 'ok' };
    case 'bgm': return { type, id: BGM_IDS[0] };
    default: return { type };
  }
}

// ---------------- 起きる条件（ハッシュタグ式） ----------------
// 条件は { flag:'名前' } か { item:'アイテムID' }。not:true を付けると「〜でないとき」。
// 入力欄に言葉を打って Enter を押すとタグが増えます。タグをクリックすると
// 「ないとき（必要 ⇄ だめ）」が入れかわります。
const COND_KINDS = [['flag', 'フラグ'], ['item', 'アイテム']];

function condIsItem(c) { return c && c.item !== undefined; }
// フラグ・アイテム以外の条件（花の本数など。2Dの作品で使います）
function condSpecial(c) {
  if (!c) return '';
  if (c.flowers !== undefined) return '花が ' + c.flowers + ' 本以上';
  if (c.notes !== undefined) return '手記が ' + c.notes + ' つ以上';
  if (c.allNotes !== undefined) return '手記をぜんぶ見つけた';
  if (c.count !== undefined) return '次のうち ' + (c.atLeast || (c.count || []).length) + ' つ：' + (c.count || []).join('・');
  return '';
}
function condWord(c) {
  if (condIsItem(c)) return (GOS.ITEMS[c.item] && GOS.ITEMS[c.item].name) || c.item;
  const sp = condSpecial(c);
  if (sp) return sp;
  return c.flag || '';
}
// 打った言葉から条件を作る。アイテムの名前かIDに当たればアイテム、ちがえばフラグ
function condFromWord(w) {
  const s = String(w || '').replace(/^[#＃\s]+/, '').trim();
  if (!s) return null;
  for (const id in GOS.ITEMS) if (id === s || GOS.ITEMS[id].name === s) return { item: id };
  return { flag: s };
}
// 入力補助に出す「よく使う条件」
function condSuggestions(list) {
  const used = new Set(list.map(c => condWord(c)));
  const out = [];
  for (const id in GOS.ITEMS) {
    const w = GOS.ITEMS[id].name;
    if (!used.has(w)) out.push({ item: id });
  }
  for (const f of allFlags()) if (!used.has(f)) out.push({ flag: f });
  return out.slice(0, 14);
}

function condEditor(list, onChange) {
  const box = h('div', { class: 'condWrap' });
  const redraw = () => { box.replaceWith(condEditor(list, onChange)); renderSandbox(); };
  const add = (c) => { if (c) { list.push(c); touch(); if (onChange) onChange(); redraw(); } };

  const tags = h('div', { class: 'tagbox' });
  list.forEach((c, i) => {
    const item = condIsItem(c);
    const tag = h('span', {
      class: 'tag' + (c.not ? ' no' : '') + (item ? ' item' : ''),
      title: item
        ? (c.not ? 'このアイテムを持っていないときだけ起きる' : 'このアイテムを持っているときだけ起きる')
        : (c.not ? 'このフラグが立っていないときだけ起きる' : 'このフラグが立っているときだけ起きる'),
      onclick: (e) => { if (e.target.classList.contains('x')) return; if (c.not) delete c.not; else c.not = true; touch(); redraw(); },
    },
      h('span', { class: 'mk' }, c.not ? '✕' : '✓'),
      h('span', { class: 'hash' }, item ? '🎒' : '#'),
      h('span', { class: 'w' }, condWord(c) || '（なまえを入れてください）'),
      h('span', { class: 'x', title: 'この条件を消す', onclick: () => { list.splice(i, 1); touch(); redraw(); } }, '×'));
    tags.appendChild(tag);
  });

  const input = h('input', {
    class: 'taginput', type: 'text', list: 'dl-condwords',
    placeholder: list.length ? '＃ 条件を足す' : '＃ ここに条件を書いて Enter（なければ、いつでも起きます）',
    onkeydown: (e) => {
      if (e.key === 'Enter' || e.key === ',' || e.key === '、') { e.preventDefault(); const c = condFromWord(e.target.value); e.target.value = ''; add(c); }
      else if (e.key === 'Backspace' && !e.target.value && list.length) { list.pop(); touch(); redraw(); }
    },
    onblur: (e) => { const c = condFromWord(e.target.value); e.target.value = ''; add(c); },
  });
  tags.appendChild(input);
  tags.onclick = (e) => { if (e.target === tags) input.focus(); };
  box.appendChild(tags);

  datalist('dl-condwords', allFlags().concat(Object.keys(GOS.ITEMS).map(k => GOS.ITEMS[k].name)));

  // いまの条件を、ふつうの言葉で説明する
  box.appendChild(h('div', { class: 'condSay' }, list.length ? condSentence(list) : 'いつでも起きます'));

  // よく使う条件（押すだけで足せる）
  const sug = condSuggestions(list);
  if (sug.length) {
    const row = h('div', { class: 'sugrow' }, h('span', { class: 'sugttl' }, 'よく使う:'));
    for (const c of sug) {
      row.appendChild(h('button', { class: 'sug', onclick: () => add(Object.assign({}, c)) },
        (condIsItem(c) ? '🎒' : '#') + condWord(c)));
    }
    box.appendChild(row);
  }
  return box;
}

function condSentence(list) {
  const parts = list.map(c => {
    const w = condWord(c) || '？';
    if (condIsItem(c)) return '「' + w + '」を持って' + (c.not ? 'いない' : 'いる');
    return '「' + w + '」が' + (c.not ? '立っていない' : '立っている');
  });
  return parts.join('、') + 'ときだけ起きます';
}

function itemSelect(value, onChange) {
  const s = h('select', { onchange: (e) => onChange(e.target.value) },
    ...Object.keys(GOS.ITEMS).map(k => h('option', { value: k }, GOS.ITEMS[k].name + '（' + k + '）')));
  s.value = value;
  return s;
}

// ---------------- トーク（LINE風）の編集 ----------------
const HERO = 'hero';
const STEP_ICON = {
  choice: '🔀', if: '❓', flag: '🚩', objective: '🎯', give: '🎁', take: '📤',
  show: '👁', hide: '🙈', fade: '🌑', teleport: '🚶', travel: '🚪', wait: '⏳',
  se: '🔔', bgm: '🎵', heal: '💚', ending: '🏁', stop: '⏹',
};

function charName(id) {
  if (!id) return 'ナレーション';
  return (chars[id] && chars[id].name) || id;
}
function charColor(id) {
  if (id === HERO) return '#7fbf6a';
  let n = 0;
  for (const c of String(id)) n = (n * 31 + c.charCodeAt(0)) & 0xffff;
  return ['#f2a7b5', '#9cc8e8', '#a9d8a0', '#f0c49a', '#d2b8e8', '#e8b06a'][n % 6];
}
function avatarEl(id) {
  const a = h('div', { class: 'av', style: 'background:' + charColor(id) });
  const im = h('img', { src: '../assets/images/portrait_' + id + '.png', alt: '' });
  im.onerror = () => im.remove();
  a.appendChild(h('span', {}, charName(id).slice(0, 1)));
  if (id) a.appendChild(im);
  return a;
}

// セリフを言う人を選ぶ小さなリスト
function whoSelect(value, onChange) {
  const s = h('select', { class: 'whoSel', onchange: (e) => onChange(e.target.value) },
    h('option', { value: '' }, 'ナレーション（地の文）'),
    ...Object.keys(chars).map(k => h('option', { value: k }, charName(k) + (k === HERO ? '（主人公）' : ''))));
  s.value = value || '';
  if (value && !chars[value]) s.appendChild(h('option', { value, selected: true }, value + '（未登録）'));
  s.value = value || '';
  return s;
}

function talkEditor(steps, depth = 0) {
  const box = h('div', { class: 'talk' + (depth ? ' sub' : '') });
  const redraw = () => box.replaceWith(talkEditor(steps, depth));
  if (!steps.length && !depth) box.appendChild(h('div', { class: 'talkEmpty' }, 'まだ何もありません。下の青いまるにセリフを書いて、「おくる」を押してみましょう。'));
  steps.forEach((st, i) => box.appendChild(bubble(st, i, steps, redraw, depth)));
  box.appendChild(inputBar(steps, redraw, depth));
  return box;
}

function rowTools(st, i, steps, redraw) {
  return h('div', { class: 'btools' },
    h('button', { title: '上へ', onclick: () => { if (i > 0) { [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]]; touch(); redraw(); } } }, '↑'),
    h('button', { title: '下へ', onclick: () => { if (i < steps.length - 1) { [steps[i + 1], steps[i]] = [steps[i], steps[i + 1]]; touch(); redraw(); } } }, '↓'),
    h('button', { title: 'おなじものを足す', onclick: () => { steps.splice(i + 1, 0, JSON.parse(JSON.stringify(st))); touch(); redraw(); } }, '⧉'),
    h('button', { title: '消す', onclick: () => { steps.splice(i, 1); touch(); redraw(); } }, '✕'));
}

function bubble(st, i, steps, redraw, depth) {
  if (st.type === 'say') return sayBubble(st, i, steps, redraw);
  if (st.type === 'choice') return choiceCard(st, i, steps, redraw, depth);
  if (st.type === 'if') return ifCard(st, i, steps, redraw, depth);
  return systemChip(st, i, steps, redraw);
}

function sayBubble(st, i, steps, redraw) {
  const who = st.who || '';
  const mine = who === HERO;
  const nar = !who;
  const row = h('div', { class: 'brow ' + (nar ? 'nar' : mine ? 'me' : 'you') });
  if (nar) {
    const ta = h('textarea', { class: 'nartext', rows: 1, placeholder: '（ようすを書く。例: 雨の音だけが聞こえる。）',
      oninput: (e) => { st.text = e.target.value; autoGrow(e.target); touch(); } });
    ta.value = st.text || '';
    setTimeout(() => autoGrow(ta), 0);
    row.appendChild(h('div', { class: 'narwrap' }, ta, rowTools(st, i, steps, redraw),
      h('button', { class: 'tiny', title: 'だれかのセリフにする', onclick: () => { st.who = Object.keys(chars)[0] || HERO; touch(); redraw(); } }, '人のセリフにする')));
    return row;
  }
  const head = h('div', { class: 'bhead' },
    whoSelect(who, (v) => { st.who = v; touch(); renderList(); redraw(); }),
    h('input', { class: 'face', type: 'text', value: st.face || '', placeholder: '顔（例: smile）',
      title: '表情差分。assets/images/portrait_<キャラ>_<顔>.png を使います',
      oninput: (e) => { if (e.target.value) st.face = e.target.value; else delete st.face; touch(); } }));
  const ta = h('textarea', { class: 'btext', rows: 1, placeholder: 'ここにセリフを書く',
    oninput: (e) => { st.text = e.target.value; autoGrow(e.target); touch(); } });
  ta.value = st.text || '';
  setTimeout(() => autoGrow(ta), 0);
  const bub = h('div', { class: 'bub', style: mine ? '' : '--c:' + charColor(who) }, ta);
  row.appendChild(avatarEl(who));
  row.appendChild(h('div', { class: 'bcol' }, head, bub, rowTools(st, i, steps, redraw)));
  return row;
}

function choiceCard(st, i, steps, redraw, depth) {
  const card = h('div', { class: 'card2 choice' });
  card.appendChild(h('div', { class: 'c2head' }, h('span', { class: 'ic' }, STEP_ICON.choice), h('b', {}, 'えらんでもらう'), rowTools(st, i, steps, redraw)));
  card.appendChild(h('input', { class: 'q', type: 'text', value: st.text || '', placeholder: '聞くこと（例: 中へ入る？）',
    oninput: (e) => { st.text = e.target.value; touch(); } }));
  (st.options || []).forEach((op, oi) => {
    const wrap = h('div', { class: 'opt' });
    wrap.appendChild(h('div', { class: 'optHead' },
      h('span', { class: 'num' }, String(oi + 1)),
      h('input', { type: 'text', value: op.label, placeholder: 'えらぶ言葉', oninput: (e) => { op.label = e.target.value; touch(); } }),
      h('span', { class: 'arrow' }, 'をえらんだら'),
      h('button', { class: 'tiny', onclick: () => { st.options.splice(oi, 1); touch(); redraw(); } }, 'この答えを消す')));
    wrap.appendChild(talkEditor(op.steps || (op.steps = []), depth + 1));
    card.appendChild(wrap);
  });
  card.appendChild(h('button', { class: 'tiny add', onclick: () => { st.options.push({ label: 'えらぶ言葉', steps: [] }); touch(); redraw(); } }, '＋ 答えを足す'));
  return card;
}

function ifCard(st, i, steps, redraw, depth) {
  const card = h('div', { class: 'card2 iff' });
  card.appendChild(h('div', { class: 'c2head' }, h('span', { class: 'ic' }, STEP_ICON.if), h('b', {}, 'もし〜だったら'), rowTools(st, i, steps, redraw)));
  card.appendChild(condEditor(st.cond || (st.cond = [])));
  card.appendChild(h('div', { class: 'branch' }, h('span', { class: 'yes' }, 'そうだったら')));
  card.appendChild(talkEditor(st.then || (st.then = []), depth + 1));
  card.appendChild(h('div', { class: 'branch' }, h('span', { class: 'no' }, 'ちがったら')));
  card.appendChild(talkEditor(st.else || (st.else = []), depth + 1));
  return card;
}

function systemChip(st, i, steps, redraw) {
  const def = STEP[st.type] || { label: st.type, color: '#93a49a', fields: [] };
  const chip = h('div', { class: 'chip2', style: '--c:' + def.color });
  const body = h('div', { class: 'chipBody' });
  chip.appendChild(h('div', { class: 'chipHead' },
    h('span', { class: 'ic' }, STEP_ICON[st.type] || '•'),
    h('b', {}, def.label), body, rowTools(st, i, steps, redraw)));
  for (const [key, label, kind, extra] of (def.fields || [])) {
    let input;
    if (kind === 'text') input = h('input', { type: 'text', value: st[key] ?? '', list: extra || '', oninput: (e) => { st[key] = e.target.value; touch(); } });
    else if (kind === 'number') input = h('input', { type: 'number', value: st[key] ?? 0, style: 'width:80px', oninput: (e) => { st[key] = +e.target.value; touch(); } });
    else if (kind === 'bool') {
      input = h('select', { onchange: (e) => { st[key] = e.target.value === '1'; touch(); } }, h('option', { value: '1' }, '立てる'), h('option', { value: '0' }, '下ろす'));
      input.value = st[key] === false ? '0' : '1';
    } else if (kind === 'select') {
      input = h('select', { onchange: (e) => { const v = e.target.value; st[key] = isNaN(+v) || v === '' ? v : +v; touch(); } }, ...extra.map(([v, t]) => h('option', { value: v }, t)));
      input.value = st[key];
    } else if (kind === 'item') input = itemSelect(st[key], v => { st[key] = v; touch(); });
    else if (kind === 'map') {
      input = h('select', { onchange: (e) => { st[key] = e.target.value; touch(); } }, ...Object.keys(allMaps()).map(k => h('option', { value: k }, (allMaps()[k].name || k) + '（' + k + '）')));
      input.value = st[key];
    }
    if (input) body.appendChild(h('span', { class: 'f' }, label ? h('label', {}, label) : null, input));
  }
  return chip;
}

// 下の入力バー（セリフを足す／ほかの動きを足す）
function inputBar(steps, redraw, depth) {
  const last = [...steps].reverse().find(s => s.type === 'say' && s.who);
  let who = last ? last.who : (Object.keys(chars)[0] || '');
  const sel = whoSelect(who, (v) => { who = v; });
  const box = h('input', { class: 'sayin', type: 'text', placeholder: 'セリフを書いて「おくる」',
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } } });
  function send() {
    const text = box.value.trim();
    steps.push({ type: 'say', who: sel.value, text });
    touch(); redraw();
  }
  const tray = h('div', { class: 'tray2' });
  let open = false;
  for (const k in STEP) {
    if (k === 'say') continue;
    tray.appendChild(h('button', { class: 'trayBtn', onclick: () => { steps.push(newStep(k)); touch(); redraw(); } },
      h('span', { class: 'ic' }, STEP_ICON[k] || '•'), h('span', {}, STEP[k].label)));
  }
  tray.style.display = 'none';
  const plus = h('button', { class: 'plus', title: 'セリフ以外の動きを足す', onclick: () => { open = !open; tray.style.display = open ? 'grid' : 'none'; } }, '＋');
  return h('div', { class: 'inbar' + (depth ? ' small' : '') },
    h('div', { class: 'inrow' }, plus, sel, box, h('button', { class: 'send', onclick: send }, 'おくる')),
    tray);
}

function autoGrow(ta) { ta.style.height = 'auto'; ta.style.height = (ta.scrollHeight + 2) + 'px'; }

// ---------------- 画面: 一覧 ----------------
function shadowed() {
  // 同じきっかけで「条件なし」のイベントより下にあるものは、絶対に起きない
  const seen = {}, out = new Set();
  events.forEach((ev, i) => {
    if (ev.disabled) return;
    const k = ev.on + '|' + ev.target;
    if (seen[k] !== undefined) out.add(i);
    if ((!ev.cond || !ev.cond.length) && !ev.once && seen[k] === undefined) seen[k] = i;
  });
  return out;
}

// ---- 左側: エリア（親）→ イベント（子）のツリー ----
const expanded = new Set();

// イベントを選ぶ（そのエリアも開く）
function selectEvent(i) {
  cur = i;
  if (events[i]) { expanded.add(events[i]._area); areaFilter = events[i]._area; }
  renderAll();
}

function renderList() {
  const box = $('#list');
  const scrollTop = box.scrollTop;
  box.innerHTML = '';
  const sh = shadowed();

  for (const a of areas) {
    const idxs = [];
    events.forEach((e, i) => { if (e._area === a.id) idxs.push(i); });
    const open = expanded.has(a.id);

    box.appendChild(h('div', {
      class: 'areahead' + (open ? ' open' : '') + (areaFilter === a.id ? ' on' : ''),
      title: open ? 'クリックで閉じる' : 'クリックで中のイベントを表示',
      onclick: () => {
        if (open) expanded.delete(a.id); else expanded.add(a.id);
        areaFilter = a.id;
        renderList();
      },
    },
      h('span', { class: 'tw' }, open ? '▼' : '▶'),
      h('span', { class: 'fold' }),
      h('span', { class: 'nm' }, a.name, h('span', { class: 'file' }, a.id + '.js')),
      h('span', { class: 'n' }, idxs.length + '件')));

    if (!open) continue;

    const child = h('div', { class: 'children' });
    if (!idxs.length) {
      child.appendChild(h('div', { class: 'grp', style: 'padding:8px 12px;line-height:1.6' },
        'まだイベントがありません。上の「＋ 新しいイベント」でこのエリアに追加できます。'));
    }
    // 子: きっかけごとにまとめる
    const groups = new Map();
    for (const i of idxs) {
      const ev = events[i];
      const g = (ON_TYPES[ev.on] || ev.on) + '：' + (ev.target || '（未設定）');
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(i);
    }
    for (const [g, list] of groups) {
      child.appendChild(h('div', { class: 'grp' }, g));
      for (const i of list) {
        const ev = events[i];
        const lines = countSay(ev.steps);
        child.appendChild(h('div', {
          class: 'ev' + (i === cur ? ' on' : '') + (ev.disabled ? ' off' : '') + (sh.has(i) ? ' shadow' : ''),
          title: sh.has(i) ? '上に「条件なし」の同じきっかけのイベントがあるため、これは起きません' : '',
          onclick: () => selectEvent(i),
        },
          h('div', { class: 't' }, ev.memo || ev.id),
          h('div', { class: 's' }, ev.id + '　セリフ' + lines + '行' + (ev.cond && ev.cond.length ? '　条件' + ev.cond.length : '') + (ev.once ? '　一度きり' : ''))));
      }
    }
    box.appendChild(child);
  }
  box.scrollTop = scrollTop;
}
function countSay(steps) {
  let n = 0;
  (steps || []).forEach(s => {
    if (s.type === 'say') n++;
    n += countSay(s.then) + countSay(s.else);
    (s.options || []).forEach(o => n += countSay(o.steps));
  });
  return n;
}

// ---------------- 画面: 中央 ----------------
function renderCenter() {
  const c = $('#center');
  c.innerHTML = '';
  const ev = events[cur];
  if (!ev) { c.appendChild(h('div', { class: 'empty' }, '左の「＋ 新しいイベント」から作りましょう。')); return; }

  const opts = targetOptions(ev.on, ev._area);
  datalist('dl-target', [...opts].map(([k, v]) => [k, v]));
  datalist('dl-flags', allFlags());
  datalist('dl-objs', objectIds());

  const onSel = h('select', { onchange: (e) => { ev.on = e.target.value; touch(); renderAll(); } },
    ...Object.keys(ON_TYPES).map(k => h('option', { value: k }, ON_TYPES[k])));
  onSel.value = ev.on;
  const targetHint = opts.get(ev.target);

  const areaSel = h('select', {
    onchange: (e) => {
      ev._area = e.target.value;
      events.splice(cur, 1);
      let at = events.length;
      for (let k = events.length - 1; k >= 0; k--) { if (areaIndex(events[k]._area) <= areaIndex(ev._area)) { at = k + 1; break; } if (k === 0) at = 0; }
      events.splice(at, 0, ev);
      cur = at;
      areaFilter = ev._area; expanded.add(ev._area);
      touch(); renderAll();
    },
  }, ...areas.map(a => h('option', { value: a.id }, a.name)));
  areaSel.value = ev._area;

  // --- 「どれに？」は、候補から選ぶだけにする（手で書くのは「くわしい設定」の中） ---
  const groups = targetGroups(ev.on, ev._area);
  const owner = groups.find(g => g.items.some(it => it.key === ev.target));
  if (owner) evWhere = owner.id;
  if (evWhere && !groups.some(g => g.id === evWhere)) evWhere = '';
  const byPlace = ev.on !== 'pickup' && groups.length > 1;
  const shown = evWhere ? groups.filter(g => g.id === evWhere) : groups;
  const whereSel = h('select', { style: 'width:150px', onchange: (e) => { evWhere = e.target.value; renderCenter(); } },
    h('option', { value: '' }, 'すべての' + PLACE),
    ...groups.map(g => h('option', { value: g.id }, g.name)));
  whereSel.value = evWhere;
  const whatSel = h('select', { style: 'width:210px', onchange: (e) => { ev.target = e.target.value; touch(); renderAll(); } },
    h('option', { value: '' }, '（えらんでください）'),
    ...shown.map(g => h('optgroup', { label: g.name }, ...g.items.map(it => h('option', { value: it.key }, it.label)))));
  if (ev.target && !targetOptions(ev.on, ev._area).has(ev.target)) {
    whatSel.appendChild(h('option', { value: ev.target }, ev.target + '（見つかりません）'));
  }
  whatSel.value = ev.target || '';
  const needPlace = ev.on === 'area' || ev.on === 'talk' || ev.on === 'defeat';
  const goMake = (!groups.length && needPlace)
    ? h('button', { class: 'mini', onclick: () => window.open((window.GOS && GOS.STAGES) ? 'stage_editor.html' : 'map_editor.html', '_blank') },
      PLACE + 'づくりをひらく')
    : null;

  // --- くわしい設定（ふだんは閉じている） ---
  const adv = h('details', { class: 'adv' },
    h('summary', {}, 'くわしい設定（ID・直接入力）'),
    h('div', { class: 'row', style: 'margin-top:6px' },
      h('div', {}, h('label', { class: 'l' }, 'イベントID（半角英数）'),
        h('input', { type: 'text', value: ev.id, style: 'width:170px', oninput: (e) => { ev.id = e.target.value.replace(/[^A-Za-z0-9_]/g, '_'); touch(); renderList(); } })),
      h('div', {}, h('label', { class: 'l' }, '「どれに？」を直接書く'),
        h('input', { type: 'text', value: ev.target || '', list: 'dl-target', placeholder: '相手や場所のID', style: 'width:190px',
          oninput: (e) => { ev.target = e.target.value; touch(); renderList(); } })),
      h('div', {}, h('label', { class: 'l' }, 'しまうファイル'),
        h('div', { class: 'hint', style: 'padding-top:6px' }, 'src/events/' + ev._area + '.js'))),
    h('div', { class: 'hint' }, 'IDは名前を書くと自動で決まります。ここで変えると、同じIDを指しているところも直す必要があります。'));

  c.appendChild(h('div', { class: 'head' },
    h('input', { class: 'memo', type: 'text', value: ev.memo || '', placeholder: 'この話の名前（例: 見張りに話しかける）',
      oninput: (e) => { ev.memo = e.target.value; touch(); renderList(); } }),
    h('div', { class: 'when' },
      h('span', { class: 'lead' }, 'いつ起きる？'),
      onSel,
      byPlace ? h('span', { class: 'lead' }, 'どこで？') : null,
      byPlace ? whereSel : null,
      h('span', { class: 'lead' }, 'どれに？'),
      whatSel,
      goMake,
      (!groups.length && needPlace) ? h('span', { class: 'hint' }, 'まだ候補がありません') : null),
    h('div', { class: 'row', style: 'margin-top:6px' },
      h('div', {}, h('label', { class: 'l' }, 'どの場面の話？'), areaSel),
      h('div', {}, h('label', { class: 'l' }, ' '),
        h('label', { class: 'cb' }, h('input', { type: 'checkbox', checked: !!ev.once, onchange: (e) => { if (e.target.checked) ev.once = true; else delete ev.once; touch(); renderList(); } }), '一度きり')),
      h('div', {}, h('label', { class: 'l' }, ' '),
        h('label', { class: 'cb' }, h('input', { type: 'checkbox', checked: !!ev.disabled, onchange: (e) => { if (e.target.checked) ev.disabled = true; else delete ev.disabled; touch(); renderList(); } }), 'いまは出さない')),
    ),
    adv,
  ));

  const condBox = h('div', { class: 'condBox' }, condEditor(ev.cond || (ev.cond = [])));
  const condSec = h('div', { class: 'sec' }, '起きる条件',
    h('span', { class: 'hint' }, 'ぜんぶ合ったときだけ起きます'),
    h('button', { class: 'mini', onclick: () => { condBox.style.display = condBox.style.display === 'none' ? '' : 'none'; } }, 'ひらく / とじる'));
  c.appendChild(condSec);
  c.appendChild(condBox);

  c.appendChild(h('div', { class: 'sec' }, 'トーク',
    h('span', { class: 'hint' }, '上から順に進みます'),
    h('button', { class: 'mini', onclick: openBulk }, 'まとめて書く')));

  const title = targetHint ? String(targetHint).replace(/（.*$/, '') : (ev.target || 'このイベント');
  c.appendChild(h('div', { class: 'phone' },
    h('div', { class: 'phoneTop' },
      h('span', { class: 'back' }, '‹'),
      h('span', { class: 'ttl' }, title),
      h('span', { class: 'cnt' }, countSay(ev.steps) + ' 行')),
    h('div', { class: 'phoneBody' }, talkEditor(ev.steps || (ev.steps = [])))));
}

function renderAll() { renderList(); renderCenter(); renderSandbox(); }

function touch() { dirty = true; $('#log').textContent = '未保存の変更があります'; }

// ---------------- 会話をまとめて入力 ----------------
function openBulk() {
  const ev = events[cur];
  const nameToId = {};
  for (const k in chars) nameToId[chars[k].name] = k;
  const ta = h('textarea', { placeholder:
    '1行に1セリフ。\n\n女王アリ：ここへ人間が下りてくるとは。\n少女「わたしは……」\n草の匂いが濃い。（← 名前なしは地の文）\n\n空行は無視されます。' });
  const modal = h('div', { class: 'modal', onclick: (e) => { if (e.target === modal) modal.remove(); } },
    h('div', { class: 'in' },
      h('div', { class: 'sec', style: 'margin-top:0' }, '会話をまとめて入力', h('span', { class: 'hint' }, 'この イベントの最後に追加されます')),
      ta,
      h('div', { class: 'row' },
        h('button', { class: 'primary', onclick: () => {
          const added = [], unknown = new Set();
          for (const raw of ta.value.split('\n')) {
            const line = raw.trim();
            if (!line) continue;
            let m = line.match(/^(.{1,12}?)[：:]\s*(.+)$/) || line.match(/^(.{1,12}?)「(.*)」$/);
            if (m) {
              const name = m[1].trim();
              let id = nameToId[name];
              if (!id) {
                id = 'c' + Object.keys(chars).length;
                chars[id] = { name };
                nameToId[name] = id;
                unknown.add(name);
              }
              added.push({ type: 'say', who: id, text: m[2].trim() });
            } else {
              added.push({ type: 'say', who: '', text: line });
            }
          }
          ev.steps.push(...added);
          touch(); modal.remove(); renderAll();
          $('#log').textContent = added.length + '行を追加しました' + (unknown.size ? '（新しいキャラ: ' + [...unknown].join('、') + '）' : '');
        } }, '追加する'),
        h('button', { onclick: () => modal.remove() }, 'やめる'))));
  document.body.appendChild(modal);
  ta.focus();
}

// ---------------- 登場キャラクター ----------------
function openChars() {
  const box = h('div');
  const draw = () => {
    box.innerHTML = '';
    for (const id of Object.keys(chars)) {
      box.appendChild(h('div', { class: 'cond' },
        h('input', { type: 'text', value: id, style: 'width:120px', title: 'キャラID（立ち絵 portrait_<ID>.png）',
          onchange: (e) => {
            const nid = e.target.value.replace(/[^A-Za-z0-9_]/g, '_');
            if (!nid || nid === id || chars[nid]) { e.target.value = id; return; }
            chars[nid] = chars[id]; delete chars[id];
            renameWho(events, id, nid);
            touch(); draw();
          } }),
        h('input', { type: 'text', value: chars[id].name, style: 'width:180px', oninput: (e) => { chars[id].name = e.target.value; touch(); } }),
        h('button', { class: 'mini', onclick: () => { delete chars[id]; touch(); draw(); } }, '✕')));
    }
    box.appendChild(h('button', { class: 'mini', onclick: () => { chars['chara' + Object.keys(chars).length] = { name: '新しいキャラ' }; touch(); draw(); } }, '＋ キャラを足す'));
  };
  draw();
  const modal = h('div', { class: 'modal', onclick: (e) => { if (e.target === modal) { modal.remove(); renderAll(); } } },
    h('div', { class: 'in' },
      h('div', { class: 'sec', style: 'margin-top:0' }, '登場キャラクター', h('span', { class: 'hint' }, '左: ID（半角英数） / 右: 画面に出る名前')),
      box,
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => { modal.remove(); renderAll(); } }, '閉じる'))));
  document.body.appendChild(modal);
}
function renameWho(list, from, to) {
  const walk = (steps) => (steps || []).forEach(s => {
    if (s.type === 'say' && s.who === from) s.who = to;
    walk(s.then); walk(s.else); (s.options || []).forEach(o => walk(o.steps));
  });
  list.forEach(ev => walk(ev.steps));
}

// ---------------- プレビュー ----------------
const sb = { flags: {}, items: new Set(), flowers: 0, notes: 0, allNotes: false };

function renderSandbox() {
  const box = $('#sbFlags');
  box.innerHTML = '';
  const flags = allFlags();
  if (!flags.length) box.appendChild(h('span', { style: 'color:var(--dim)' }, 'まだフラグはありません'));
  for (const f of flags) {
    box.appendChild(h('label', {},
      h('input', { type: 'checkbox', checked: !!sb.flags[f], onchange: (e) => { sb.flags[f] = e.target.checked; } }), f));
  }
  const ib = $('#sbItems');
  ib.innerHTML = '';
  for (const id in GOS.ITEMS) {
    ib.appendChild(h('label', {},
      h('input', { type: 'checkbox', checked: sb.items.has(id), onchange: (e) => { e.target.checked ? sb.items.add(id) : sb.items.delete(id); } }), GOS.ITEMS[id].name));
  }
}

function sbState() {
  return {
    flags: sb.flags,
    has: (id) => sb.items.has(id),
  };
}

function checkCond(st, cond) {
  if (!cond || !cond.length) return true;
  return cond.every(c => {
    let ok = true;
    if (c.flag !== undefined) ok = !!st.flags[c.flag];
    else if (c.item !== undefined) ok = st.has(c.item);
    else if (c.flowers !== undefined) ok = (st.flowers || 0) >= c.flowers;
    else if (c.notes !== undefined) ok = (st.notes || 0) >= c.notes;
    else if (c.allNotes !== undefined) ok = !!st.allNotes;
    else if (c.count !== undefined) ok = (c.count || []).filter(f => st.flags[f]).length >= (c.atLeast || (c.count || []).length);
    return c.not ? !ok : ok;
  });
}
function fillText(st, s) {
  return String(s || '')
    .replace(/\{flowers\}/g, st.flowers || 0)
    .replace(/\{notes\}/g, st.notes || 0)
    .replace(/\{count:([^}]+)\}/g, (_, l) => l.split(',').map(x => x.trim()).filter(f => st.flags[f]).length);
}

let pvToken = 0;
async function preview(ev, note) {
  const token = ++pvToken;
  const pv = $('#pv');
  pv.innerHTML = '';
  const logBox = h('div', { class: 'pv-log' });
  const say = h('div');
  pv.appendChild(say);
  pv.appendChild(logBox);
  const log = (t) => { logBox.appendChild(h('div', {}, '・' + t)); logBox.scrollTop = 1e9; };
  if (note) log(note);
  const st = sbState();

  const waitClick = (el) => new Promise(r => { el.onclick = () => r(); });
  const run = async (steps) => {
    for (const s of steps || []) {
      if (token !== pvToken) return 'stop';
      switch (s.type) {
        case 'say': {
          const name = s.who ? (chars[s.who] ? chars[s.who].name : s.who) : '';
          say.innerHTML = '';
          const box = h('div', { class: 'pv-box' },
            name ? h('div', { class: 'pv-name' }, name + (s.face ? '（' + s.face + '）' : '')) : null,
            h('div', { class: 'pv-text' }, fillText(st, s.text)),
            h('div', { class: 'pv-next' }, 'クリックで次へ ▼'));
          say.appendChild(box);
          await waitClick(box);
          break;
        }
        case 'choice': {
          say.innerHTML = '';
          const box = h('div', { class: 'pv-box pv-choice', style: 'cursor:default' }, h('div', { class: 'pv-text' }, fillText(st, s.text)));
          say.appendChild(box);
          const idx = await new Promise(r => (s.options || []).forEach((o, i) => box.appendChild(h('button', { onclick: () => r(i) }, o.label))));
          log('選択: ' + s.options[idx].label);
          if (await run(s.options[idx].steps) === 'stop') return 'stop';
          break;
        }
        case 'if': {
          const ok = checkCond(st, s.cond);
          log('分岐: 条件に' + (ok ? '合う' : '合わない'));
          if (await run(ok ? s.then : s.else) === 'stop') return 'stop';
          break;
        }
        case 'flag': sb.flags[s.name] = s.value !== false; log('フラグ「' + s.name + '」を' + (s.value === false ? '下ろした' : '立てた')); renderSandbox(); break;
        case 'objective': log('目的 →「' + fillText(st, s.text) + '」'); break;
        case 'give': sb.items.add(s.item); log((GOS.ITEMS[s.item] || {}).name + ' を渡した'); break;
        case 'take': sb.items.delete(s.item); log((GOS.ITEMS[s.item] || {}).name + ' を取り上げた'); break;
        case 'show': log('設置物「' + s.target + '」を出した'); break;
        case 'hide': log('設置物「' + s.target + '」を消した'); break;
        case 'fade': log(s.to ? '暗転' : '明転'); break;
        case 'teleport': log('主人公を (' + s.x + ',' + s.y + ') へ移動'); break;
        case 'travel': log('部屋「' + s.map + '」へ移動'); break;
        case 'wait': log(s.ms + 'ミリ秒待つ'); break;
        case 'se': log('効果音: ' + s.id); break;
        case 'bgm': log('BGM: ' + s.id); break;
        case 'heal': log('HP全回復'); break;
        case 'ending': log('エンディング: ' + s.kind); return 'stop';
        case 'stop': log('イベント終了'); return 'stop';
      }
    }
  };
  await run(ev.steps);
  if (token === pvToken) {
    say.innerHTML = '';
    say.appendChild(h('div', { class: 'pv-box', style: 'cursor:default;color:var(--dim)' }, '（イベント終わり）'));
  }
}

function previewByTrigger() {
  const ev = events[cur];
  if (!ev) return;
  const st = sbState();
  const hit = events.find(e => !e.disabled && e.on === ev.on && e.target === ev.target &&
    !(e.once && st.flags['ev_' + e.id]) && checkCond(st, e.cond));
  if (!hit) { $('#pv').innerHTML = ''; $('#pv').appendChild(h('div', { class: 'pv-log' }, 'この状態では、どのイベントも起きません。')); return; }
  cur = events.indexOf(hit); expanded.add(hit._area); areaFilter = hit._area;
  renderList(); renderCenter();
  preview(hit, '起きたイベント: ' + (hit.memo || hit.id));
}

// ---------------- チェック ----------------
function check() {
  const probs = [];
  const ids = {};
  const sh = shadowed();
  const targets = { talk: targetOptions('talk'), area: targetOptions('area'), pickup: targetOptions('pickup'), defeat: targetOptions('defeat') };
  events.forEach((ev, i) => {
    const name = '「' + (ev.memo || ev.id) + '」';
    if (!ev.id) probs.push('・' + name + ' IDが空です');
    if (ids[ev.id]) probs.push('・ID「' + ev.id + '」が重複しています');
    ids[ev.id] = 1;
    if (!ev.target) probs.push('・' + name + ' 対象が空です');
    else if (targets[ev.on] && !targets[ev.on].has(ev.target)) probs.push('・' + name + ' 対象「' + ev.target + '」がマップに見つかりません（今後作る予定ならOK）');
    if (sh.has(i)) probs.push('・' + name + ' は起きません（同じきっかけで条件なしのイベントが上にあります）');
    const walk = (steps, where) => (steps || []).forEach(s => {
      if (s.type === 'say') {
        if (!String(s.text || '').trim()) probs.push('・' + name + ' 空のセリフがあります');
        if (s.who && !chars[s.who]) probs.push('・' + name + ' 未登録のキャラ「' + s.who + '」');
      }
      if (s.type === 'flag' && !s.name) probs.push('・' + name + ' フラグ名が空です');
      if (s.type === 'choice' && (!s.options || s.options.length < 2)) probs.push('・' + name + ' 選択肢が2つ未満です');
      walk(s.then); walk(s.else); (s.options || []).forEach(o => walk(o.steps));
    });
    walk(ev.steps);
    if (!ev.steps || !ev.steps.length) probs.push('・' + name + ' 中身が空です');
  });
  const box = $('#problems');
  box.textContent = probs.length ? probs.join('\n') : '問題は見つかりませんでした（イベント ' + events.length + ' 件）';
  box.style.color = probs.length ? '#e8b06a' : '#9fd18a';
  return probs;
}

// ---------------- 保存 ----------------
function js(v, ind = '') {
  // 読みやすい JavaScript 形式で書き出す（短いものは1行、長いものは折り返し）
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    const one = '[' + v.map(x => js(x, '')).join(', ') + ']';
    if (one.length < 90 && !one.includes('\n')) return one;
    return '[\n' + v.map(x => ind + '  ' + js(x, ind + '  ') + ',').join('\n') + '\n' + ind + ']';
  }
  if (v && typeof v === 'object') {
    const keys = Object.keys(v).filter(k => v[k] !== undefined);
    const pair = (k, inner) => (/^[A-Za-z_]\w*$/.test(k) ? k : JSON.stringify(k)) + ': ' + js(v[k], inner);
    const one = '{ ' + keys.map(k => pair(k, '')).join(', ') + ' }';
    if (one.length < 110 && !one.includes('\n')) return one;
    return '{\n' + keys.map(k => ind + '  ' + pair(k, ind + '  ') + ',').join('\n') + '\n' + ind + '}';
  }
  return JSON.stringify(v);
}

// エリアのファイル（src/events/<id>.js）の中身
function buildAreaFile(areaId) {
  const list = events.filter(e => e._area === areaId).map(e => {
    const c = JSON.parse(JSON.stringify(e));
    delete c._area;
    return c;
  });
  return [
    'window.GOS = window.GOS || {}; var GOS = window.GOS;',
    '// エリア: ' + areaName(areaId),
    '// このファイルは イベントエディタ（tools/event_editor.html）で編集できます。手で書き換えてもOK。',
    '// 同じきっかけのイベントは、上にあるものから順に条件を調べ、最初に合った1つだけが起きます。',
    '',
    'GOS.EVENT_FILES = GOS.EVENT_FILES || {};',
    "GOS.EVENT_FILES['" + areaId + "'] = " + js(list) + ';',
    '',
  ].join('\n');
}

// 付箋「登場人物」と同じ形で書き出す。
// （どちらの画面から保存しても同じ中身になるようにして、説明文や並びが入れ替わるのを防ぐ）
const CHAR_FIELDS = ['age', 'sex', 'job', 'nature', 'about', 'lines'];
function buildCharsFile() {
  const out = [
    'window.GOS = window.GOS || {}; var GOS = window.GOS;',
    '// 登場人物。制作ノートの付箋「登場人物」で編集できます。',
    '//   左: 人物ID（立ち絵は assets/images/portrait_<ID>.png）',
    '//   name 名前 / age 年齢 / sex 性別 / nature 性格 / job 仕事 /',
    '//   about どんな人物か / lines 会話の参考例',
    '// ゲーム本体が使うのは name と立ち絵だけです。ほかは制作のためのメモです。',
    '',
    'GOS.CHARACTERS = {',
  ];
  for (const id in chars) {
    const c = chars[id] || {};
    const parts = ['name: ' + js(c.name || '')];
    for (const k of CHAR_FIELDS) parts.push(k + ': ' + js(c[k] === undefined ? '' : c[k]));
    for (const k in c) {            // 知らない項目も消さずに残す
      if (k !== 'name' && !CHAR_FIELDS.includes(k)) parts.push(k + ': ' + js(c[k]));
    }
    out.push('  ' + id + ': { ' + parts.join(', ') + ' },');
  }
  out.push('};', '');
  return out.join('\n');
}

function buildAreasFile() {
  const rows = areas.map(a => '  ' + js({ id: a.id, name: a.name, maps: a.maps || [] }) + ',').join('\n');
  const SCRIPT_OPEN = '<scr' + 'ipt src=\\"';
  const SCRIPT_CLOSE = '\\"><\\/scr' + 'ipt>';
  return [
    'window.GOS = window.GOS || {}; var GOS = window.GOS;',
    '// エリアの一覧。イベントはエリアごとのファイル（src/events/<id>.js）に入っています。',
    '// イベントエディタでエリアを追加すると、ここにも自動で書き足されます。',
    '//',
    '//   id   : ファイル名（半角英数）',
    '//   name : エディタに表示する名前',
    '//   maps : このエリアに属する部屋（マップID）。エディタが対象の候補を出すときに使います',
    '//',
    '// ※ 同じきっかけのイベントは「上のエリア → 各ファイルの上から」の順に調べられます。',
    '',
    'GOS.EVENT_AREAS = [',
    rows,
    '];',
    '',
    '// ---- ここから下は読み込みの仕組み（編集不要） ----',
    'GOS.EVENT_FILES = GOS.EVENT_FILES || {};',
    '',
    '(function () {',
    '  const me = document.currentScript && document.currentScript.src;',
    "  const base = me ? me.replace(/areas\\.js(\\?.*)?$/, '') : 'src/events/';",
    "  document.write('" + SCRIPT_OPEN + "' + base + 'characters.js" + SCRIPT_CLOSE + "');",
    "  for (const a of GOS.EVENT_AREAS) document.write('" + SCRIPT_OPEN + "' + base + a.id + '.js" + SCRIPT_CLOSE + "');",
    '})();',
    '',
    '// 全エリアのイベントを、エリアの並び順でひとつにまとめて返す',
    'GOS.getEvents = function () {',
    '  const out = [];',
    '  for (const a of GOS.EVENT_AREAS) {',
    '    for (const ev of (GOS.EVENT_FILES[a.id] || [])) out.push(ev);',
    '  }',
    '  return out;',
    '};',
    '',
  ].join('\n');
}

async function save() {
  const files = [['characters.js', buildCharsFile()], ['areas.js', buildAreasFile()]];
  for (const a of areas) files.push([a.id + '.js', buildAreaFile(a.id)]);

  if (location.protocol.startsWith('http')) {
    let ok = 0;
    for (const [name, text] of files) {
      const res = await fetch('/save?path=' + encodeURIComponent('src/events/' + name), { method: 'POST', body: new Blob([text]) });
      if (res.ok) ok++;
    }
    if (ok === files.length) {
      dirty = false;
      areas.forEach(a => savedAreaIds.add(a.id));
      $('#log').textContent = '保存しました（src/events/ の ' + ok + ' ファイル）';
      try { parent.postMessage({ type: 'gos-saved', what: 'events' }, '*'); } catch (e) { /* 単体で開いている */ }
    } else {
      $('#log').textContent = '一部保存できませんでした（制作ノート.cmd から開いていますか？）';
    }
  } else {
    for (const [name, text] of files) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/javascript' }));
      a.download = name; a.click();
      await new Promise(r => setTimeout(r, 200));
    }
    $('#log').textContent = files.length + ' 個のファイルをダウンロードしました。src/events/ へ上書きしてください';
    dirty = false;
  }
}

// ---------------- 場面の部屋えらび ----------------
function openMapPick(area, after) {
  const maps = allMaps();
  const chosen = new Set(area.maps || []);
  const list = h('div', { style: 'max-height:320px;overflow:auto;margin-top:8px' });
  const line = (id, label, warn) => {
    const cb = h('input', { type: 'checkbox', checked: chosen.has(id) });
    cb.onchange = () => { if (cb.checked) chosen.add(id); else chosen.delete(id); };
    list.appendChild(h('label', {
      class: 'cb', style: 'display:flex;gap:6px;padding:4px 0;cursor:pointer' + (warn ? ';color:#e8b06a' : ''),
    }, cb, label));
  };
  for (const id in maps) line(id, (maps[id].name || id) + '（' + id + '）', false);
  for (const id of (area.maps || [])) if (!maps[id]) line(id, id + '（見つかりません）', true);
  const m = h('div', { class: 'modal', onclick: (e) => { if (e.target === m) m.remove(); } },
    h('div', { class: 'in', style: 'width:min(420px,92vw)' },
      h('div', { class: 'sec', style: 'margin-top:0' }, '「' + area.name + '」の' + PLACE),
      h('div', { class: 'hint' }, 'ここで選んだ' + PLACE + 'のものだけが、この場面のイベントの「どれに？」に出ます。'
        + 'ひとつも選ばなければ、ぜんぶの' + PLACE + 'から選べます。'),
      list,
      h('div', { class: 'row' },
        h('button', { class: 'primary', onclick: () => { area.maps = [...chosen]; touch(); m.remove(); if (after) after(); } }, '決定'),
        h('button', { onclick: () => m.remove() }, 'やめる'),
        h('button', { class: 'mini', onclick: () => { area.maps = []; touch(); m.remove(); if (after) after(); } }, 'しぼらない'))));
  document.body.appendChild(m);
}

// ---------------- エリアの管理 ----------------
function openAreas() {
  const box = h('div');
  const cols = 'display:grid;grid-template-columns:110px 1fr 170px auto;gap:6px;align-items:center;';
  const draw = () => {
    box.innerHTML = '';
    box.appendChild(h('div', { style: cols + 'font-size:11px;color:var(--dim);margin-bottom:4px' },
      h('span', {}, 'ID（ファイル名）'), h('span', {}, '名前'), h('span', {}, 'この場面の' + PLACE), h('span', {}, '')));
    const maps = allMaps();
    areas.forEach((a, i) => {
      const n = events.filter(e => e._area === a.id).length;
      const sel = a.maps || [];
      const miss = sel.filter(id => !maps[id]);
      const names = sel.map(id => (maps[id] && maps[id].name) || id);
      box.appendChild(h('div', { style: cols + 'margin:4px 0' },
        h('input', { type: 'text', value: a.id, disabled: 'disabled', title: 'ファイル名は変更できません' }),
        h('input', { type: 'text', value: a.name, oninput: (e) => { a.name = e.target.value; touch(); } }),
        h('button', {
          class: 'mini', style: 'width:100%;text-align:left;overflow:hidden;white-space:nowrap;text-overflow:ellipsis',
          title: 'この場面のイベントで選べる' + PLACE + 'を決めます',
          onclick: () => openMapPick(a, draw),
        }, sel.length ? names.join('、') : 'ぜんぶの' + PLACE),
        h('div', { style: 'display:flex;gap:3px' },
          h('button', { class: 'mini', title: '上へ（先に調べられる）', onclick: () => { if (i > 0) { [areas[i - 1], areas[i]] = [areas[i], areas[i - 1]]; sortByArea(); touch(); draw(); } } }, '↑'),
          h('button', { class: 'mini', title: '下へ', onclick: () => { if (i < areas.length - 1) { [areas[i + 1], areas[i]] = [areas[i], areas[i + 1]]; sortByArea(); touch(); draw(); } } }, '↓'),
          h('button', { class: 'mini', title: n ? 'イベントが入っているエリアは消せません' : 'エリアを消す', onclick: () => {
            if (n) { alert('「' + a.name + '」にはイベントが ' + n + ' 件あります。先に別のエリアへ移すか削除してください。'); return; }
            areas.splice(i, 1); if (areaFilter === a.id) areaFilter = areas[0] && areas[0].id; touch(); draw();
          } }, '✕'))));
      if (miss.length) {
        box.appendChild(h('div', { style: 'font-size:11px;color:#e8b06a;line-height:1.6;margin:0 0 6px 116px' },
          '⚠ ' + miss.join('・') + ' という' + PLACE + 'は見つかりません。'
          + 'いまは、ぜんぶの' + PLACE + 'から選べるようにしています。 ',
          h('button', {
            class: 'mini', onclick: () => { a.maps = sel.filter(id => maps[id]); touch(); draw(); },
          }, '見つからない分を外す')));
      }
    });
    const idIn = h('input', { type: 'text', placeholder: 'area5 など', style: 'width:110px' });
    const nameIn = h('input', { type: 'text', placeholder: '新しいエリアの名前', style: 'flex:1;min-width:200px' });
    box.appendChild(h('div', { class: 'row', style: 'margin-top:12px' },
      idIn, nameIn,
      h('button', { class: 'primary', onclick: () => {
        const id = idIn.value.trim().replace(/[^A-Za-z0-9_]/g, '_');
        if (!id) { idIn.focus(); return; }
        if (areas.some(a => a.id === id) || ['areas', 'characters'].includes(id)) { alert('そのIDは使えません'); return; }
        areas.push({ id, name: nameIn.value.trim() || id, maps: [] });
        touch(); draw();
      } }, '＋ エリアを追加')));
    box.appendChild(h('div', { style: 'font-size:11px;color:var(--dim);margin-top:8px;line-height:1.6' },
      '保存すると src/events/ に「ID.js」のファイルが作られます。並び順は、同じきっかけのイベントを調べる順番にもなります。'));
  };
  draw();
  const close = () => { modal.remove(); renderAll(); };
  const modal = h('div', { class: 'modal', onclick: (e) => { if (e.target === modal) close(); } },
    h('div', { class: 'in', style: 'width:min(760px,94vw)' },
      h('div', { class: 'sec', style: 'margin-top:0' }, '場面の管理', h('span', { class: 'hint' }, 'イベントをしまう、場面（ファイル）の一覧')),
      box,
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: close }, '閉じる'))));
  document.body.appendChild(modal);
}

// ---------------- 一覧の操作 ----------------
// 新しいイベントを入れるエリア: 絞り込み中ならそのエリア、そうでなければ選択中のイベントと同じエリア
function targetArea() {
  if (areaFilter) return areaFilter;
  return (events[cur] && events[cur]._area) || (areas[0] && areas[0].id);
}
function insertIndexFor(areaId) {
  if (events[cur] && events[cur]._area === areaId) return cur + 1;
  let at = 0;
  events.forEach((e, i) => { if (areaIndex(e._area) <= areaIndex(areaId)) at = i + 1; });
  return at;
}

function init() {
  if (events[cur]) expanded.add(events[cur]._area);
  $('#addEv').onclick = () => {
    const area = targetArea();
    const base = (events[cur] && events[cur]._area === area) ? events[cur] : { on: 'talk', target: '' };
    const at = insertIndexFor(area);
    events.splice(at, 0, { _area: area, id: area + '_event_' + (events.length + 1), memo: '新しいイベント', on: base.on, target: base.target, cond: [], steps: [{ type: 'say', who: '', text: '' }] });
    cur = at; expanded.add(area); areaFilter = area; touch(); renderAll();
  };
  $('#dupEv').onclick = () => {
    if (!events[cur]) return;
    const c = JSON.parse(JSON.stringify(events[cur]));
    c.id += '_copy'; c.memo = (c.memo || '') + '（コピー）';
    events.splice(cur + 1, 0, c); cur++; touch(); renderAll();
  };
  $('#delEv').onclick = () => {
    if (!events[cur]) return;
    if (!confirm('「' + (events[cur].memo || events[cur].id) + '」を削除しますか？')) return;
    events.splice(cur, 1); cur = Math.max(0, cur - 1); touch(); renderAll();
  };
  // 並べ替えは同じエリアの中だけ
  $('#upEv').onclick = () => {
    if (cur > 0 && events[cur - 1]._area === events[cur]._area) { [events[cur - 1], events[cur]] = [events[cur], events[cur - 1]]; cur--; touch(); renderAll(); }
  };
  $('#downEv').onclick = () => {
    if (cur < events.length - 1 && events[cur + 1]._area === events[cur]._area) { [events[cur + 1], events[cur]] = [events[cur], events[cur + 1]]; cur++; touch(); renderAll(); }
  };
  $('#chars').onclick = openChars;
  $('#areaMgr').onclick = openAreas;
  $('#save').onclick = save;
  $('#copy').onclick = () => {
    const area = (events[cur] && events[cur]._area) || targetArea();
    navigator.clipboard.writeText(buildAreaFile(area)).then(() => $('#log').textContent = area + '.js の中身をコピーしました');
  };
  $('#check').onclick = check;
  $('#pvThis').onclick = () => { if (events[cur]) preview(events[cur]); };
  $('#pvTrigger').onclick = previewByTrigger;
  addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  renderAll();
  check();
}

init();
})();
