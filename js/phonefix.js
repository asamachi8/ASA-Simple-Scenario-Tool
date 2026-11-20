// スマホの縦画面用。エディタ本体には手を入れず、上に「一覧／書く／ためす」の
// 切りかえバーを足して、3つの列を1つずつ見せます。
// 横に広い画面では、何もしません（パソコンと同じ3列のまま）。
(function () {

if (!matchMedia('(max-width: 760px)').matches) return;

const body = document.body;
const COLS = [['left', '一覧'], ['center', '書く'], ['right', 'ためす']];
const bar = document.createElement('div');
bar.id = 'pfbar';
const btns = {};
for (const [key, label] of COLS) {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = () => show(key);
  btns[key] = b;
  bar.appendChild(b);
}
body.appendChild(bar);

function show(key) {
  for (const [k] of COLS) body.classList.toggle('pf-' + k, k === key);
  for (const k in btns) btns[k].classList.toggle('on', k === key);
  scrollTo(0, 0);
}

// 一覧で話をえらんだら、そのまま「書く」へ移る
const later = (fn) => setTimeout(fn, 0);
const list = document.getElementById('list');
if (list) list.addEventListener('click', () => later(() => show('center')));
for (const id of ['addEv', 'dupEv']) {
  const b = document.getElementById(id);
  if (b) b.addEventListener('click', () => later(() => show('center')));
}
// 「このイベントを再生」などを押したら「ためす」へ
for (const id of ['pvThis', 'pvTrigger', 'check']) {
  const b = document.getElementById(id);
  if (b) b.addEventListener('click', () => later(() => show('right')));
}

show('left');

})();
