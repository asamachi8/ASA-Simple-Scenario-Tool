// イベント・会話エディタを、スマホのパッチの上で動かすための下ごしらえ。
// エディタ本体（tools/kit/event_editor.js）は、パソコン版とまったく同じものを使います。
//   1. 読みこんだパッチから GOS.◯◯ を組み立てる
//   2. スマホで保存したぶんを、その上に重ねる
//   3. 「ゲームに保存」は、このスマホの中へしまう（おみやげに入ります）
(function () {

const q = new URLSearchParams(location.search);
let id = q.get('g') || '';
try { if (!id) id = JSON.parse(localStorage.getItem('bgp_cur') || '""'); } catch (e) { id = ''; }
let patches = {};
try { patches = JSON.parse(localStorage.getItem('bgp_patches') || '{}'); } catch (e) { patches = {}; }
const p = patches[id];

window.GOS = window.GOS || {};
const G = window.GOS;

if (!p) {
  addEventListener('DOMContentLoaded', () => {
    document.body.innerHTML = '<div style="padding:24px;color:#e8e2d6;font:15px/1.9 system-ui">'
      + 'ゲームのデータがありません。<br>「おみやげ」の画面で、パッチのファイルを読みこんでください。</div>';
  });
  return;
}

G.PROJECT = p.project || {};
G.CHARACTERS = p.characters || {};
G.EVENT_AREAS = p.areas || [];
G.EVENT_FILES = p.eventFiles || {};
G.ITEMS = p.items || {};
G.FLOWERS = p.flowers || {};
if ((p.game && p.game.kind) === '2.5d') G.STAGES = p.places || {};
else G.MAPS = p.places || {};

// スマホで保存したぶんを重ねる（ファイルの中身は、エディタが書き出したJSそのもの）
const KEY = 'bgp_files_' + id;
let saved = {};
try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { saved = {}; }
const first = ['characters.js', 'areas.js'];
const order = first.concat(Object.keys(saved).filter(n => first.indexOf(n) < 0));
for (const name of order) {
  const text = saved[name];
  if (!text) continue;
  try { (0, eval)(text); } catch (e) { console.warn('読み直せませんでした: ' + name, e); }
}

// 「ゲームに保存」を、このスマホの中へ
const realFetch = window.fetch ? window.fetch.bind(window) : null;
window.fetch = function (url, opt) {
  const u = String(url);
  const m = /^\/save\?path=(.+)$/.exec(u);
  if (m && opt && String(opt.method).toUpperCase() === 'POST') {
    const name = decodeURIComponent(m[1]).split('/').pop();
    const body = opt.body;
    const asText = (body && typeof body.text === 'function') ? body.text() : Promise.resolve(String(body));
    return asText.then((text) => {
      let cur = {};
      try { cur = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { cur = {}; }
      cur[name] = text;
      try { localStorage.setItem(KEY, JSON.stringify(cur)); }
      catch (e) { alert('スマホの保存領域がいっぱいです。先におみやげを書き出してください。'); return new Response('full', { status: 507 }); }
      try { parent.postMessage({ type: 'bgp-saved', name }, '*'); } catch (e) { /* 単体で開いたとき */ }
      return new Response('ok', { status: 200 });
    });
  }
  return realFetch ? realFetch(url, opt) : Promise.reject(new Error('fetch がありません'));
};

// 部屋・ステージづくりは、スマホには入っていない
window.open = function () {
  alert('部屋・ステージづくりは、パソコンの制作ノートからひらいてください。');
  return null;
};

})();
