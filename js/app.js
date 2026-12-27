import * as E from './engine.js'; import {sample} from './sample.js'; import {MODE} from './config.js';
const LIVE = MODE === 'live', KEY = 'amadeus-asts.v1', $ = q => document.querySelector(q), now = () => new Date().toISOString();
const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const TONE = {decide: 'ask', approve: 'ask', final: 'ask', instruct: 'ask', blocked: 'stop', auto: 'go', running: 'go', review: 'go', team: 'go', active: 'go', self: 'ask', dead: 'off', cancelled: 'off', wait: '', later: '', done: '', principle: ''};
let S, saved = true, undo = [], night = false, view = null, broken = null;

// ---- 保存。読めないデータは消さずに残し、上書きもしない ----
function load() {
  let raw = null; try { raw = localStorage.getItem(KEY); } catch { saved = false; }
  if (raw) { try { const s = JSON.parse(raw), e = E.validate(s); if (e.length) throw new Error(e[0]); return s; } catch (e) { broken = raw; saved = false; alertBar(`保存データを読めなかった（${e.message}）。元のデータは残してある。いまの変更は保存されない。LOG から控えを取り出せる。`); } }
  return sample(now());
}
function save() { if (broken) return; try { localStorage.setItem(KEY, JSON.stringify(S)); saved = true; } catch { saved = false; } }
function commit(next, msg) { if (LIVE) throw new Error('この版は読むだけ。変更は Notion で行う'); undo.push(S); if (undo.length > 30) undo.shift(); S = next; save(); render(); say(msg); }
function say(m) { const e = $('#status'); e.textContent = (m || '') + (saved ? '' : '（未保存）'); e.classList.toggle('warn', !saved); }
function alertBar(m) { const a = $('#alert'); a.textContent = m || ''; a.hidden = !m; }
const N = id => E.nodeOf(S, id), ph = (n, ev) => { const p = E.phase(S, n, ev || E.evaluate(S, now())), [t, m] = E.PHASE[p]; return {p, t, m, tone: TONE[p]}; };
const stat = p => `<span class="st ${p.tone ? 't-' + p.tone : 't-off'}">${p.m} ${p.t}</span>`;
const pathOf = n => E.ancestorsOf(S, n.id).filter(x => x.type !== 'principle').reverse().map(x => x.title).join(' › ');
const sampleNote = () => S.sample ? '<p class="sample">いま入っているのは架空の見本。LOG の「空から始める」で消せる。</p>' : '';

// ---- FLOW ----
// 部門の切り替え。ふだんは一つの部門だけを出し、選んだ部門はこの端末で覚える
const DKEY = 'amadeus-asts.dept'; let dept = null; try { dept = localStorage.getItem(DKEY); } catch {}
const deptNow = () => dept === 'all' || Object.hasOwn(E.DEPTS, dept || '') ? dept : Object.keys(E.DEPTS).find(d => S.nodes.some(n => n.dept === d)) || 'all';
function part(d) { // その部門の項目と、線で直接つながるほかの部門の項目だけを残す。状態の判定には使わない
  if (d === 'all') return S; const ids = new Set(S.nodes.filter(n => n.dept === d).map(n => n.id)), own = new Set(ids);
  for (const e of S.edges) if (own.has(e.from) || own.has(e.to)) { ids.add(e.from); ids.add(e.to); }
  return {...S, nodes: S.nodes.filter(n => ids.has(n.id)).map(n => ids.has(n.parent) ? n : {...n, parent: undefined}), edges: S.edges.filter(e => ids.has(e.from) && ids.has(e.to))};
}
function depts(cur) {
  const ev = E.evaluate(S, now()), all = S.nodes.filter(n => ph(n, ev).tone === 'ask');
  return `<div class="depts" role="group" aria-label="部門">${[...Object.entries(E.DEPTS), ['all', '全部']].map(([d, name]) => { const k = d === 'all' ? 0 : all.filter(n => n.dept === d).length; return `<button data-dept="${d}" aria-pressed="${d === cur}" aria-label="${name}${k ? `、拓未の番${k}件` : ''}">${name.replace('部門', '')}${k ? `<small class="t-ask">◇${k}</small>` : ''}</button>`; }).join('')}</div>`;
}
const W = 200, H = 74, GX = 72, GY = 26, PX = 28, TAIL = 84, HEAD = 34, FIELD = {research: 'α', dev: 'β', life: 'γ', work: 'δ'};
// ダイバージェンスメーター：その部門の業務と判断のうち、終わった割合。1.000000 ですべて完了。取りやめと選ばれなかった経路は数えない
function meter(d) {
  const ev = E.evaluate(S, now()), ns = S.nodes.filter(n => ['task', 'decision'].includes(n.type) && (d === 'all' || n.dept === d) && !['dead', 'cancelled'].includes(E.phase(S, n, ev))), done = ns.filter(n => E.phase(S, n, ev) === 'done').length;
  const v = ns.length ? (done === ns.length ? 1 : Math.floor(done / ns.length * 1e6) / 1e6).toFixed(6) : '-.------';
  return `<div class="meter" role="img" aria-label="${ns.length ? `完了の割合 ${v}。業務と判断${ns.length}件のうち${done}件が完了` : '業務と判断はまだない'}"><div class="tubes" aria-hidden="true">${[...v].map(c => `<i${c === '.' ? ' class="dot"' : ''}>${c}</i>`).join('')}</div><small aria-hidden="true">完了 ${done}／${ns.length}</small></div>`;
}
// 世界線の束。両端で収束し、途中でふくらむ
const strand = (x1, y1, x2, y2, s = 0) => { const k = (x2 - x1) * .5; return `M${x1} ${y1}C${x1 + k} ${y1 + s} ${x2 - k} ${y2 + s} ${x2} ${y2}`; };
// 部門の背景に流す線。戦略の一点に集まり、各段へ分かれ、右端でまた収束する。飾りなので状態は表さない。乱数は使わず、描き直しても同じ形にする
function field(l, y0, col0, cols, w) {
  const row = r => y0 + HEAD + r * (H + GY) + H / 2, n = Math.min(44, 12 + l.rows * 7), cx = c => PX + c * (W + GX), end = row((l.rows - 1) / 2), top = y0 + 6, bot = y0 + HEAD + l.rows * (H + GY) - 4; let out = '';
  for (let i = 0; i < n; i++) {
    const h = k => { const v = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); }, clamp = v => Math.max(top, Math.min(bot, v)).toFixed(1), r = i % l.rows, pts = [[0, row(0) + (h(1) - .5) * 80], [cx(col0), row(0) + (h(2) - .5) * 8], [cx(col0) + W, row(0) + (h(2) - .5) * 8]];
    for (let c = col0 + 1; c < cols; c++) pts.push([cx(c) + W / 2, row(r) + (h(c + 3) - .5) * (H + GY) * 1.1]);
    pts.push([w - 26, end + (h(9) - .5) * 5], [w, end + (h(9) - .5) * 44]);
    out += pts.reduce((d, [x, y], j) => { y = clamp(y); if (!j) return `M${x} ${y}`; const [px, py] = pts[j - 1], k = (x - px) / 2; return `${d}C${px + k} ${clamp(py)} ${x - k} ${y} ${x} ${y}`; }, '');
  }
  return `<path class="wl" d="${out}"/><circle class="conv" cx="${w - 26}" cy="${end}" r="3"/>`;
}
function flow() {
  const narrow = innerWidth < 760, mode = view || (narrow ? 'list' : 'map'), d = deptNow();
  $('#main').innerHTML = `<div class="creed">${E.principles(S).map(n => `<section><h1><button data-open="${n.id}">${esc(n.title)}</button></h1><p class="sub1">${esc(n.note)}</p></section>`).join('')}</div>
    ${sampleNote()}<div class="top">${depts(d)}${meter(d)}<div class="row seg"><button data-view="map" aria-pressed="${mode === 'map'}">図</button><button data-view="list" aria-pressed="${mode === 'list'}">一覧</button>${LIVE ? '' : `<button data-undo ${undo.length ? '' : 'disabled'}>元に戻す</button><button class="primary" data-new>追加</button>`}</div></div>
    ${mode === 'map' ? map(d) : list(d)}`;
}
function map(d) {
  const V = part(d); if (!V.nodes.length) return NONE;
  const ev = E.evaluate(S, now()), {pos, lanes, cols} = E.layout(V), x = p => PX + p.col * (W + GX), laneY = new Map(); let y = 0;
  for (const l of lanes) { laneY.set(l.dept, y); y += l.rows * (H + GY) + HEAD; }
  const top = p => laneY.get(p.dept) + HEAD + p.row * (H + GY), w = PX + cols * (W + GX) - GX + TAIL, wrap = (t, rows) => { // 全角を1、半角を.55と数えて折り返す。入りきらない分だけ「…」にする
    const out = ['']; let n = 0; for (const c of t) { const k = /[\x20-\x7e]/.test(c) ? .55 : 1; if (n + k > (out.length === rows ? 12.4 : 13.4)) { if (out.length === rows) { out[rows - 1] += '…'; break; } out.push(''); n = 0; } out[out.length - 1] += c; n += k; } return out; };
  const wire = (a, b, cls) => { const A = pos.get(a), B = pos.get(b), x1 = x(A) + W, y1 = top(A) + H / 2, x2 = x(B), y2 = top(B) + H / 2, g = `data-a="${a}" data-b="${b}"`;
    return {svg: `<g class="e ${cls}" ${g}><path class="halo" d="${strand(x1, y1, x2, y2)}"/><path class="side" d="${[-16, -8, 8, 16].map(k => strand(x1, y1, x2, y2, k)).join('')}"/><path class="core" d="${strand(x1, y1, x2, y2)}"/></g>`, lx: x2 + 2, ly: top(B) - 6}; };
  const par = V.nodes.filter(n => n.parent && !V.edges.some(e => e.to === n.id)).map(n => wire(n.parent, n.id, 'par').svg).join('');
  const dep = V.edges.map(e => { const f = N(e.from), off = E.phase(S, f, ev) === 'dead' || f.status === 'Cancelled' || f.chosen && e.when && f.chosen !== e.when, met = f.type === 'decision' ? f.chosen && !off : f.status === 'Done', lab = e.when && f.options.find(o => o.id === e.when)?.label, p = wire(e.from, e.to, off ? 'dead' : ph(N(e.to), ev).tone === 'ask' ? 'ask' : met ? 'met' : '');
    return `${p.svg}${lab ? `<text class="el" data-a="${e.from}" data-b="${e.to}" x="${p.lx}" y="${p.ly}">${esc(wrap(lab, 1)[0])}</text>` : ''}`; }).join('');
  // 判断の右に、続く項目がまだない選択肢の分だけ枝を出す。選んだ枝は濃く、選ばなかった枝は破線
  const fork = V.nodes.filter(n => n.type === 'decision').map(n => { const p = pos.get(n.id), x1 = x(p) + W, y1 = top(p) + H / 2, os = n.options, dead = ['dead', 'cancelled'].includes(E.phase(S, n, ev));
    return os.map((o, i) => S.edges.some(e => e.from === n.id && (!e.when || e.when === o.id)) ? '' : `<path class="fork ${dead || n.chosen && n.chosen !== o.id ? 'dead' : n.chosen ? 'met' : ''}" d="${strand(x1, y1, x1 + 48, y1 + (i - (os.length - 1) / 2) * Math.min(24, 64 / os.length))}"/>`).join(''); }).join('');
  const nodes = V.nodes.map(n => { const p = pos.get(n.id), h = ph(n, ev), who = n.type === 'task' ? ' ・ ' + E.OWNERS[n.owner] : '';
    return `<g class="n ${h.tone} ${['strategy', 'plan', 'principle'].includes(n.type) ? 'head' : ''}" data-id="${n.id}" tabindex="0" role="button" aria-label="${esc(`${E.TYPES[n.type]} ${n.title}、${h.t}`)}" transform="translate(${x(p)} ${top(p)})"><title>${esc(n.title)}</title><rect width="${W}" height="${H}" rx="${n.type === 'decision' ? 18 : 4}"/><circle class="port" cx="0" cy="${H / 2}" r="2.5"/><circle class="port" cx="${W}" cy="${H / 2}" r="2.5"/>${wrap(n.title, 2).map((l, i) => `<text x="12" y="${23 + i * 18}">${esc(l)}</text>`).join('')}<text class="ph" x="12" y="62">${h.m} ${h.t}${who}</text></g>`; }).join('');
  const ls = lanes.map(l => `${l.dept ? `<g aria-hidden="true">${field(l, laneY.get(l.dept), Math.min(...V.nodes.filter(n => n.dept === l.dept).map(n => pos.get(n.id).col)), cols, w)}</g>` : ''}<path class="lane" d="M0 ${laneY.get(l.dept) + .5}H${w}"/><text class="lname" x="${PX}" y="${laneY.get(l.dept) + 20}">${l.dept ? `${FIELD[l.dept]} ${E.DEPTS[l.dept]}` + (d !== 'all' && l.dept !== d ? '（つながる項目だけ）' : '') : '理念'}</text>`).join('');
  return `<div class="flow" id="map" tabindex="0" aria-label="戦略フロー。左から右へ進む"><svg width="${w}" height="${y}" viewBox="0 0 ${w} ${y}">${ls}${par}${dep}${fork}${nodes}</svg></div>
    <p class="key"><span class="t-ask">◇★ 拓未の番</span><span class="t-go">▷▶◐ 班で進む</span><span class="t-stop">× 停止中</span><span>○ 前提待ち</span><span>◷ 開始日待ち</span><span>● 完了</span><span>破線＝選ばれなかった経路</span></p>`;
}
const NONE = '<p class="muted">まだ戦略がない</p>';
function list(only) {
  const ev = E.evaluate(S, now()), kids = (id, dept, d) => E.childrenOf(S, id).filter(n => !dept || n.dept === dept).map(n => `<li class="d${d} ${ph(n, ev).tone || ''}"><button data-open="${n.id}"><span>${esc(n.title)}</span>${stat(ph(n, ev))}</button></li>${kids(n.id, null, Math.min(3, d + 1))}`).join('');
  const roots = E.principles(S);
  return Object.entries(E.DEPTS).filter(([d]) => only === 'all' || d === only).map(([d, name]) => { const k = roots.map(r => kids(r.id, d, 1)).join(''); return `${only === 'all' ? `<h2 class="dept">${name}</h2>` : ''}${k ? `<ul class="tree">${k}</ul>` : NONE}`; }).join('');
}
function trace(id) { // 選んだ項目の前後だけを残して、ほかを沈める
  const m = $('#map'); if (!m) return; m.classList.toggle('pick', Boolean(id)); if (!id) return;
  const on = new Set([id]), walk = back => { const q = [id], seen = new Set([id]); while (q.length) { const c = q.pop(); const nx = back ? S.edges.filter(e => e.to === c).map(e => e.from).concat(N(c).parent || []) : S.edges.filter(e => e.from === c).map(e => e.to).concat(E.childrenOf(S, c).map(n => n.id)); for (const t of nx) if (!seen.has(t)) { seen.add(t); on.add(t); q.push(t); } } };
  walk(true); walk(false);
  m.querySelectorAll('.n').forEach(g => g.classList.toggle('on', on.has(g.dataset.id))); m.querySelectorAll('.e,.el').forEach(e => e.classList.toggle('on', on.has(e.dataset.a) && on.has(e.dataset.b)));
}

// ---- OFFICE ----
function buttons(n, p) {
  if (LIVE) return p === 'decide' ? `<p class="meta">${n.options.map(o => `${esc(o.label)}${n.recommend === o.id ? '（推奨）' : ''}`).join('　／　')}</p>` : ''; const off = S.office.open ? '' : 'disabled', b = (to, t, c = '') => `<button class="${c}" data-to="${to}" data-id="${n.id}" ${off}>${t}</button>`;
  if (p === 'decide') return n.options.map(o => `<button data-pick="${esc(o.id)}" data-id="${n.id}" ${off}>${esc(o.label)}${n.recommend === o.id ? '<small>推奨</small>' : ''}</button>`).join('');
  if (p === 'approve') return b('Approved', '承認する', 'primary') + b('Cancelled', '取りやめる');
  if (p === 'final') return b('Done', '最終承認する', 'primary') + b('Rejected', '差し戻す');
  if (p === 'blocked') return b('Approved', '再開を認める', 'primary') + b('Cancelled', '取りやめる');
  if (p === 'instruct') return n.touches.includes('workplace') ? '<p class="meta">勤務先の情報に触れるため、班には渡せない。担当を拓未に変える。</p>' : b('InProgress', '着手を指示する', 'primary') + b('Cancelled', '取りやめる');
  return '';
}
function office() {
  const a = E.agenda(S, now()), open = S.office.open, total = a.top.length + a.rest.length;
  const card = (i, k) => { const n = N(i.id), why = i.phase === 'instruct' ? '自動で進まない理由：' + E.authority(S, n.id, {ev: E.evaluate(S, now())}).why.join('、') : '';
    return `<article class="ask1 ${k ? '' : 'first'}"><div class="meta">${esc(E.DEPTS[n.dept])} ・ ${i.ask}${i.late ? ' ・ <b>期限が来ている</b>' : ''}${i.impact ? ` ・ この先に${i.impact}件` : ''}</div><h3>${esc(n.title)}</h3>${n.note ? `<p>${esc(n.note)}</p>` : ''}${why ? `<p class="meta">${esc(why)}</p>` : ''}<div class="opts">${buttons(n, i.phase)}</div><button class="linky meta" data-open="${n.id}">詳しく見る</button></article>`; };
  $('#main').innerHTML = `<h1>${total ? `決めることは${total}件` : S.skipped?.length ? '読めた分には、決めることはない' : '決めることはない'}</h1><p class="sub1">期限、先に控える件数、優先度の順。上から最大3件を大きく出す。</p>${sampleNote()}
    ${LIVE ? '<div class="office"><p>この版は読むだけ。決めたら岡部班に伝えるか、Notion に書く。</p></div>' : `<div class="office"><p>${open ? `<b>Office Time</b>　${E.jstTime(open)} から` : '見るだけなら、このままでよい。決めるときに始める。'}</p><button class="${open ? '' : 'primary'}" data-office>${open ? 'Office Time を終える' : 'Office Time を始める'}</button></div>`}
    ${total ? a.top.map(card).join('') : `<div class="empty"><b>いま判断を待っている項目はない</b>前提待ちの項目は FLOW に残っている。</div>`}
    ${a.rest.length ? `<h2>ほか${a.rest.length}件</h2><ul class="rows">${a.rest.map(i => `<li><span class="meta">${i.ask}</span><button class="linky" data-open="${i.id}">${esc(N(i.id).title)}</button><span class="st meta">この先に${i.impact}件</span></li>`).join('')}</ul>` : ''}
    <h2>拓未にしかできない業務</h2>${a.self.length ? `<ul class="rows">${a.self.map(i => { const n = N(i.id); return `<li><span class="t-ask">★</span><button class="linky" data-open="${n.id}">${esc(n.title)}<small>${esc(pathOf(n))}${n.due ? ` ・ 期限 ${esc(n.due)}` : ''}</small></button>${LIVE ? '' : `<button class="st" data-to="Done" data-id="${n.id}">完了にする</button>`}</li>`; }).join('')}</ul>` : '<p class="muted">いま始められるものはない。</p>'}
    ${hours()}`;
}
function hours() { // 理念に照らした評価：件数ではなく、戻ってくる時間で見る
  const ps = S.nodes.filter(n => n.type === 'plan' && !['Done', 'Cancelled'].includes(n.status) && (n.gain || n.self)); if (!ps.length) return '';
  return `<h2>戻ってくる時間（見積もり）</h2><ul class="rows">${ps.sort((a, b) => (b.gain || 0) - (a.gain || 0)).map(n => `<li><span class="meta">${E.DEPTS[n.dept]}</span><button class="linky" data-open="${n.id}">${esc(n.title)}</button><span class="st">${n.gain ? `週 +${n.gain}時間` : '時間の還元なし'}${n.self ? `<small>本人の手間 ${n.self}時間</small>` : ''}</span></li>`).join('')}</ul>`;
}

// ---- AUTO ----
function auto() {
  const from = now(), a = E.simulate(S, {from}), b = E.simulate(S, {from, night: true}), r = night ? b : a, extra = b.finished.length - a.finished.length, stop = r.agenda.top.concat(r.agenda.rest);
  const box = (x, on, t, s) => `<button data-night="${on ? 1 : ''}" aria-pressed="${night === on}"><span>${t}</span><b>${x.finished.length}<small>件完了</small></b><span>${s}</span><span>巡回${x.ticks}回のうち${x.idle}回は仕事なし</span></button>`;
  const VERB = {Approved: '自動承認する', InProgress: '着手し、レビュー待ちにする', Done: 'レビューして完了', Accepted: 'レビュー済み。最終承認待ちにする'};
  $('#main').innerHTML = `<h1>いま席を外すと、24時間でどこまで進むか</h1><p class="sub1">複製した流れの上での試走。実際の業務も保存データも動かない。着手した業務はその巡回で終わり、レビューは一度で通ると仮定する。</p>${sampleNote()}
    <div class="cmp">${box(a, false, '現行の規則', '7:00〜22:00に巡回')}${box(b, true, '夜間も許した場合', '仮定。現行では禁止')}</div>
    <p class="find">${extra > 0 ? `夜間も動かすと、24時間で${extra}件多く終わる。` : '夜間に動かしても、終わる件数は変わらない。'}${stop.length ? `そのあとは${stop.length}件が拓未の判断を待って止まる。` : ''}</p>
    <h2>進み方</h2>${r.events.length ? `<ul class="rows">${r.events.map(e => `<li><time>${E.jstDate(e.at) === E.jstDate(from) ? '' : '翌 '}${E.jstTime(e.at)}</time><button class="linky" data-open="${e.id}">${esc(N(e.id).title)}<small>${E.OWNERS[e.team]}が${VERB[e.to]}</small></button><span class="st ${e.to === 'Done' ? 't-go' : 'meta'}">${E.STATUS[e.to === 'InProgress' ? 'InReview' : e.to]}</span></li>`).join('')}</ul>` : '<div class="empty"><b>自動で進められる業務がない</b>OFFICE で判断か承認をすると動き出す。</div>'}
    <h2>24時間後に判断を待つもの</h2>${stop.length ? `<ul class="rows">${stop.map(i => `<li><span class="t-ask">◇</span><button class="linky" data-open="${i.id}">${esc(N(i.id).title)}</button><span class="st meta">${i.ask}</span></li>`).join('')}</ul>` : '<p class="muted">なし</p>'}`;
}

// ---- LOG ----
function logs() {
  if (LIVE) { $('#main').innerHTML = `<h1>決めたことと、その理由</h1><p class="sub1">記録は Notion の「AStS決定」にある。この画面にはまだ出せない。</p><p class="hint">AStS v${E.VERSION}。Notion を読むだけの版。</p>`; return; }
  $('#main').innerHTML = `<div class="top"><div><h1>決めたことと、その理由</h1><p class="sub1">決定・承認・編集の記録。新しい順に500件まで残る。</p></div></div>
    ${S.log.length ? `<ul class="rows">${S.log.slice(0, 100).map(l => `<li><time>${E.jstDate(l.at).slice(5).replace('-', '/')} ${E.jstTime(l.at)}</time><div>${l.id && N(l.id) ? `<button class="linky" data-open="${l.id}">${esc(N(l.id).title)}</button>` : ''}<small>${esc(l.what)}${l.reason ? '：' + esc(l.reason) : ''}</small></div><span class="st ${l.decision ? 't-ask' : 'meta'}">${esc(E.OWNERS[l.actor] || l.actor)}${l.decision ? ' ・ 決定' : ''}</span></li>`).join('')}</ul>` : '<div class="empty"><b>まだ記録がない</b>OFFICE で最初の判断をすると、ここに残る。</div>'}
    <h2>控え</h2><p class="hint">データはこのブラウザの中だけにある。ほかの端末には届かず、閲覧データを消すと失われる。残したいときは控えを取る。</p>
    <div class="actions"><button data-export>控えをコピーする</button><button data-import>控えから戻す</button><button data-blank>空から始める</button><button data-sample>見本に戻す</button></div>
    <p class="hint">AStS v${E.VERSION}。Notion・班間タスクキューとはまだつながっていない。</p>`;
}

// ---- 項目の小窓 ----
const dlg = $('#dlg'); let cur = null;
function show(html) { dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; $('#dlgTitle').focus({preventScroll: true}); }
const err = '<p class="err" id="dErr" role="alert" hidden></p>';
const attempt = f => { try { f(); return true; } catch (e) { const d = dlg.open && $('#dErr'); if (d) { d.textContent = e.message; d.hidden = false; d.scrollIntoView({block: 'nearest'}); } else say(e.message); return false; } };
const optionList = (nodes, sel) => nodes.map(n => `<option value="${esc(n.id)}" ${n.id === sel ? 'selected' : ''}>${esc(n.title)}</option>`).join('');
const choices = (o, sel) => Object.entries(o).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${v}</option>`).join('');
function detail(id) {
  const n = N(id); if (!n) return; cur = id; const ev = E.evaluate(S, now()), v = ev.get(id), p = ph(n, ev), pre = S.edges.filter(e => e.to === id), post = S.edges.filter(e => e.from === id), au = n.type === 'task' && n.status !== 'Done' && n.status !== 'Cancelled' ? E.authority(S, id, {ev}) : null;
  const locked = LIVE || ['InProgress', 'Claimed', 'InReview', 'Accepted', 'Done', 'Cancelled'].includes(n.status) || n.chosen, others = S.nodes.filter(x => x.id !== id && x.type !== 'principle' && x.type !== 'strategy' && !pre.some(e => e.from === x.id));
  let row = ''; try { row = Object.entries(E.toQueueRow(S, id, {now: now()})).map(([k, x]) => `${k}: ${x === true ? 'はい' : x === false ? 'いいえ' : x}`).join('\n'); } catch {}
  const act = buttons(n, p.p), extra = []; if (!LIVE) {
  if (n.type === 'task' && n.owner !== 'Takumi') { if (n.status === 'InProgress') extra.push(['InReview', '班の報告を受けた：レビュー待ちへ']); if (n.status === 'InReview') extra.push([E.needsFinal(n) ? 'Accepted' : 'Done', 'レビュー済みにする'], ['Rejected', '差し戻す']); }
  if (n.type === 'task' && n.status === 'Proposed' && p.p !== 'approve') extra.push(['Approved', '承認する']); if (p.p === 'self') extra.push(['Done', '完了にする']); if (['plan', 'strategy'].includes(n.type) && n.status === 'Approved') extra.push(['Done', '完了にする']); if (n.status === 'Cancelled') extra.push(['Proposed', '提案に戻す']);
  if (n.status === 'Approved' && n.type !== 'principle' && !n.chosen && !act.includes('Cancelled')) extra.push(['Cancelled', '取りやめる']); }
  show(`<div class="meta">${E.TYPES[n.type]}${n.dept ? ' ・ ' + E.DEPTS[n.dept] : ''}${pathOf(n) ? ' ・ ' + esc(pathOf(n)) : ''}</div><h2 id="dlgTitle" tabindex="-1" autofocus>${esc(n.title)}</h2><p>${stat(p)}${n.start ? `　<span class="meta">開始日 ${esc(n.start)}</span>` : ''}${n.due ? `　<span class="meta">期限 ${esc(n.due)}</span>` : ''}</p>${n.note ? `<p>${esc(n.note)}</p>` : ''}${n.done ? `<p class="meta">完了条件：${esc(n.done)}</p>` : ''}
    ${n.chosen ? `<p><b>「${esc(n.options.find(o => o.id === n.chosen).label)}」に決定</b>${n.reason ? `<br>理由：${esc(n.reason)}` : '<br><span class="meta">理由の記録なし</span>'}</p>` : ''}
    ${v.waitingFor.length || v.unapproved.length || v.startsAt || v.lost.length ? `<h3>始められない理由</h3><ul class="why">${v.lost.map(t => `<li>前提「${esc(t)}」を Notion から読めない</li>`).join('')}${v.unapproved.map(i => `<li>上位の「${esc(N(i).title)}」が未承認</li>`).join('')}${v.waitingFor.map(i => `<li>「${esc(N(i).title)}」を待っている</li>`).join('')}${v.startsAt ? `<li>${esc(v.startsAt)} まで始めない</li>` : ''}</ul>` : ''}
    ${n.type === 'task' ? `<h3>担当と権限</h3><p>${E.OWNERS[n.owner]} ・ ${E.KINDS[n.kind]}${n.approvedBy ? `<br><span class="meta">承認：${esc(n.approvedBy)}</span>` : ''}</p>${au && n.owner !== 'Takumi' && !['InProgress', 'InReview', 'Accepted'].includes(n.status) ? au.ok ? '<p class="t-go">次の巡回で自動で進められる</p>' : `<p class="meta">自動で進まない理由：${esc(au.why.join('、'))}</p>` : ''}` : ''}
    ${p.p === 'decide' && S.office.open ? '<label for="dReason">決める理由（任意）</label><input id="dReason" maxlength="300">' : ''}
    ${act || extra.length ? `<div class="opts">${act}${extra.map(([t, l]) => `<button data-to="${t}" data-id="${id}" ${LIVE || S.office.open || p.p === 'self' || t === 'InReview' ? '' : 'disabled'}>${l}</button>`).join('')}</div>${LIVE || S.office.open || p.p === 'self' && !act && extra.length < 2 ? '' : '<p class="hint">決めるには、先に OFFICE で Office Time を始める。</p>'}` : ''}
    ${n.chosen && !LIVE ? `<div class="opts"><button data-undecide="${id}" ${S.office.open ? '' : 'disabled'}>決定を取り消す</button></div>` : ''}${err}
    ${n.type === 'principle' ? '' : `<h3>前提${pre.length > 1 ? `（${n.join === 'any' ? 'どれか一つ' : 'すべて'}がそろえば始まる）` : ''}</h3>${pre.length ? `<ul class="deps">${pre.map(e => { const f = N(e.from); return `<li><button class="linky" data-open="${f.id}">${esc(f.title)}${e.when ? `<small class="meta">「${esc(f.options.find(o => o.id === e.when)?.label)}」を選んだとき</small>` : ''}</button>${locked ? '' : `<button data-unlink="${f.id}" aria-label="前提「${esc(f.title)}」を外す">外す</button>`}</li>`; }).join('')}</ul>` : '<p class="muted">なし</p>'}
      ${locked || !others.length ? '' : `<div class="row"><select id="dFrom" aria-label="前提にする項目"><option value="">前提を足す…</option>${optionList(others)}</select><select id="dWhen" aria-label="どの選択のとき" hidden></select><button data-link>足す</button></div>`}`}
    ${post.length ? `<h3>これを待っている項目</h3><ul class="deps">${post.map(e => `<li><button class="linky" data-open="${e.to}">${esc(N(e.to).title)}</button></li>`).join('')}</ul>` : ''}
    ${row ? `<details><summary class="linky">班間タスクキューに載せる行</summary><pre id="qRow">${esc(row)}</pre><button data-copyrow>コピーする</button><p class="hint">自動では登録しない。</p></details>` : ''}
    ${n.source && /^https:\/\//.test(n.source) ? `<p><a href="${esc(n.source)}" target="_blank" rel="noopener noreferrer">原典を開く</a></p>` : ''}<div class="actions">${n.type === 'principle' || LIVE ? '' : `${locked ? '' : `<button data-edit="${id}">編集</button>`}${n.type === 'task' || n.type === 'decision' ? '' : `<button data-new="${id}">この下に追加</button>`}<button class="danger" data-del="${id}">削除</button>`}<button data-close>閉じる</button></div>`);
}
const DRAFT = 'amadeus-asts.draft', draft = { get: k => { try { const d = JSON.parse(sessionStorage.getItem(DRAFT)); return d?.k === k ? d.v : null; } catch { return null; } }, set: (k, v) => { try { v ? sessionStorage.setItem(DRAFT, JSON.stringify({k, v})) : sessionStorage.removeItem(DRAFT); } catch {} } };
function form(id, parent) {
  const n = id ? N(id) : null, key = id || 'new', type = n?.type || {principle: 'strategy', strategy: 'plan'}[N(parent)?.type] || 'task'; cur = id;
  const parents = S.nodes.filter(x => ['principle', 'strategy', 'plan'].includes(x.type) && x.id !== id);
  show(`<form id="f" data-key="${key}" data-id="${id || ''}"><h2 id="dlgTitle" tabindex="-1" autofocus>${n ? '編集' : '追加'}</h2>${n?.status === 'Approved' && n.type !== 'decision' ? '<p class="hint">内容を変えると承認が外れ、提案中に戻る。優先度・期限・時間の見積もりだけなら外れない。</p>' : ''}
    <div class="two">${n ? '' : `<div><label for="fType">種類</label><select id="fType" name="type">${choices({strategy: '戦略', plan: '計画', task: '業務', decision: '判断（分岐）'}, type)}</select></div>`}<div><label for="fParent">上位の項目</label><select id="fParent" name="parent">${optionList(parents, n?.parent || parent)}</select></div><div id="gDept"><label for="fDept">部門</label><select id="fDept" name="dept">${choices(E.DEPTS, n?.dept || N(parent)?.dept)}</select></div></div>
    <label for="fTitle">名前</label><input id="fTitle" name="title" required maxlength="120" value="${esc(n?.title)}"><label for="fNote">メモ</label><textarea id="fNote" name="note" rows="2" maxlength="1000">${esc(n?.note)}</textarea>
    <div data-for="task"><div class="two"><div><label for="fOwner">担当</label><select id="fOwner" name="owner">${choices(E.OWNERS, n?.owner || 'Okabe')}</select></div><div><label for="fKind">種別</label><select id="fKind" name="kind">${choices(E.KINDS, n?.kind)}</select></div></div><label for="fDone">完了条件</label><input id="fDone" name="done" maxlength="300" value="${esc(n?.done)}"><fieldset><legend>触れるもの（一つでもあれば自動では進まない）</legend><div class="ticks">${Object.entries(E.TOUCHES).map(([k, t]) => `<label class="tick"><input type="checkbox" id="fT-${k}" name="touches" value="${k}" ${n?.touches?.includes(k) ? 'checked' : ''}>${t}</label>`).join('')}</div></fieldset><label class="tick"><input type="checkbox" id="fApp" name="approvalNeeded" ${n?.approvalNeeded ? 'checked' : ''}>終わったあとに最終承認する</label></div>
    <div data-for="decision"><label for="fOpts">選択肢（1行に1つ、2つ以上）</label><textarea id="fOpts" name="options" rows="3">${esc(n?.options?.map(o => o.label).join('\n'))}</textarea></div>
    <div class="two" data-for="plan"><div><label for="fGain">戻ってくる時間（週あたり）</label><input id="fGain" name="gain" inputmode="decimal" value="${esc(n?.gain)}"></div><div><label for="fSelf">本人の手間（時間）</label><input id="fSelf" name="self" inputmode="decimal" value="${esc(n?.self)}"></div></div>
    <div class="two"><div><label for="fPrio">優先度</label><select id="fPrio" name="prio">${choices({1: '高', 2: '中', 3: '低'}, String(n?.prio || 2))}</select></div><div><label for="fStart">開始日（それまで始めない）</label><input id="fStart" name="start" type="date" value="${esc(n?.start)}"></div><div><label for="fDue">期限</label><input id="fDue" name="due" type="date" value="${esc(n?.due)}"></div><div><label for="fJoin">前提が複数あるとき</label><select id="fJoin" name="join">${choices({all: 'すべてそろえば始まる', any: 'どれか一つで始まる'}, n?.join)}</select></div></div>
    ${err}<div class="actions"><button class="primary" type="submit">${n ? '保存する' : '追加する'}</button><button type="button" data-close>やめる</button></div></form>`);
  const f = $('#f'), d = draft.get(key); if (d) for (const el of f.elements) if (el.id in d) el.type === 'checkbox' ? el.checked = d[el.id] : el.value = d[el.id];
  const adapt = () => { const t = n?.type || f.type.value; f.querySelectorAll('[data-for]').forEach(e => e.hidden = e.dataset.for !== t); $('#gDept').hidden = t !== 'strategy'; const ok = {strategy: ['principle'], plan: ['strategy'], task: ['plan'], decision: ['principle', 'strategy', 'plan']}[t], sel = f.parent, was = sel.value; sel.innerHTML = optionList(parents.filter(x => ok.includes(x.type)), was); };
  adapt(); f.oninput = e => { if (e.target.name === 'type') adapt(); draft.set(key, Object.fromEntries([...f.elements].filter(x => x.id).map(x => [x.id, x.type === 'checkbox' ? x.checked : x.value]))); };
}
function submit(f) {
  const id = f.dataset.id, n = id ? N(id) : null, type = n?.type || f.type.value, val = k => f.elements[k].value.trim(), num = k => { const x = val(k); if (!x) return undefined; const v = Number(x.normalize('NFKC')); if (!(v >= 0 && v < 1000)) throw new Error('時間は0以上の数字で入れる'); return v; };
  attempt(() => {
    const p = {title: val('title'), note: val('note'), parent: val('parent'), prio: Number(val('prio')), join: val('join'), due: val('due') || undefined, start: val('start') || undefined};
    if (!p.parent) throw new Error('上位の項目がない。先に戦略か計画を追加する');
    p.dept = type === 'strategy' ? val('dept') : N(p.parent)?.dept || val('dept');
    if (type === 'task') Object.assign(p, {owner: val('owner'), kind: val('kind'), done: val('done') || undefined, touches: [...f.querySelectorAll('[name=touches]:checked')].map(x => x.value), ...(f.approvalNeeded.checked || n?.approvalNeeded ? {approvalNeeded: f.approvalNeeded.checked} : {})});
    if (type === 'plan') Object.assign(p, {gain: num('gain'), self: num('self')});
    if (type === 'decision') { const old = n?.options || [], lines = val('options').split('\n').map(x => x.trim()).filter(Boolean), used = new Set(old.map(o => o.id)); let c = 0; const fresh = () => { let k; do k = 'o' + ++c; while (used.has(k)); used.add(k); return k; };
      // 同じ文言は同じ番号。行数が同じなら、直しただけの行も元の番号を保つ
      const same = lines.length === old.length; p.options = lines.map((label, i) => ({id: old.find(o => o.label === label)?.id || same && !lines.includes(old[i].label) && old[i].id || fresh(), label})); if (n?.recommend && !p.options.some(o => o.id === n.recommend)) p.recommend = undefined; }
    let next, nid = id; if (n) next = E.editNode(S, id, p, {now: now()}); else ({state: next, id: nid} = E.addNode(S, {type, ...p}, {now: now()}));
    draft.set(null); commit(next, n ? '保存した' : '追加した'); detail(nid);
  });
}
function backup() { show(`<h2 id="dlgTitle" tabindex="-1" autofocus>控えから戻す</h2><p class="hint">いまの内容は置き換わる。直後なら FLOW の「元に戻す」で戻せる。</p><label for="bText">控えの中身を貼り付ける</label><textarea id="bText" rows="6"></textarea>${err}<div class="actions"><button class="primary" data-restore>戻す</button><button data-close>やめる</button></div>`); }
async function copy(text, done) { try { await navigator.clipboard.writeText(text); say(done); } catch { show(`<h2 id="dlgTitle" tabindex="-1" autofocus>コピーできなかった</h2><p class="hint">下を全部選んでコピーする。</p><textarea id="cText" rows="8" readonly>${esc(text)}</textarea><div class="actions"><button data-close>閉じる</button></div>`); $('#cText').select(); } }
function blank() { const s = sample(now()); return {v: 1, nodes: [s.nodes[0]], edges: [], log: [], office: {open: null, sessions: []}}; }

// ---- 操作 ----
const VIEWS = {flow, office, auto, log: logs};
function render() { if (!S) return; const v = VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'flow', m = $('#map'), keep = m && [m.scrollLeft, m.scrollTop]; VIEWS[v](); document.querySelectorAll('#tabs a').forEach(a => a.hash === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')); const m2 = $('#map'); if (keep && m2) [m2.scrollLeft, m2.scrollTop] = keep; }
document.addEventListener('click', e => {
  const g = e.target.closest('.flow .n'); if (g) { trace(g.dataset.id); detail(g.dataset.id); return; }
  const b = e.target.closest('button'); if (!b || b.disabled) return; const d = b.dataset, inside = dlg.contains(b);
  if ('reload' in d) location.reload(); else if ('open' in d) detail(d.open); else if ('skipped' in d) skippedList();
  else if ('view' in d) { view = d.view; render(); }
  else if ('dept' in d) { dept = d.dept; try { localStorage.setItem(DKEY, dept); } catch {} $('#map')?.scrollTo(0, 0); render(); document.querySelector(`[data-dept="${dept}"]`)?.focus(); }
  else if ('undo' in d) { if (undo.length) { S = undo.pop(); save(); render(); say('一つ前に戻した'); } }
  else if ('new' in d) form(null, d.new || E.principles(S)[0].id);
  else if ('edit' in d) form(d.edit);
  else if ('close' in d) { draft.set(null); dlg.close(); }
  else if ('office' in d) attempt(() => commit(S.office.open ? E.endOffice(S, now()) : E.startOffice(S, now()), S.office.open ? `終えた。決めたことは${S.log.filter(l => l.at >= S.office.open && l.decision).length}件` : '始めた'));
  else if ('pick' in d) attempt(() => { commit(E.decide(S, d.id, d.pick, {now: now(), reason: (inside && $('#dReason')?.value.trim()) || ''}), '決定を記録した'); if (inside) detail(d.id); });
  else if ('undecide' in d) attempt(() => { commit(E.undecide(S, d.undecide, {now: now()}), '決定を取り消した'); detail(d.undecide); });
  else if ('to' in d) attempt(() => { commit(E.transition(S, d.id, d.to, {actor: 'Takumi', now: now()}), `「${E.STATUS[d.to]}」にした`); if (inside) detail(d.id); });
  else if ('link' in d) attempt(() => { const f = $('#dFrom').value; if (!f) throw new Error('前提にする項目を選ぶ'); commit(E.link(S, f, cur, $('#dWhen').hidden ? '' : $('#dWhen').value, {now: now()}), '前提を足した'); detail(cur); });
  else if ('unlink' in d) attempt(() => { commit(E.unlink(S, d.unlink, cur, {now: now()}), '前提を外した'); detail(cur); });
  else if ('del' in d) attempt(() => { commit(E.removeNode(S, d.del, {now: now()}), '削除した。「元に戻す」で戻せる'); dlg.close(); });
  else if ('night' in d) { night = Boolean(d.night); render(); }
  else if ('export' in d) copy(broken || JSON.stringify(S), '控えをコピーした');
  else if ('copyrow' in d) copy($('#qRow').textContent, '行をコピーした');
  else if ('import' in d) backup();
  else if ('restore' in d) attempt(() => { let s; try { s = JSON.parse($('#bText').value); } catch { throw new Error('控えの形が正しくない'); } const er = E.validate(s); if (er.length) throw new Error(er[0]); broken = null; alertBar(''); commit(s, '控えから戻した'); dlg.close(); });
  else if ('blank' in d || 'sample' in d) { if (b.dataset.sure) { broken = null; alertBar(''); commit('blank' in d ? blank() : sample(now()), '入れ替えた。FLOW の「元に戻す」で戻せる'); } else { b.dataset.sure = 1; b.textContent = 'もう一度押すと入れ替わる'; } }
});
dlg.addEventListener('submit', e => { e.preventDefault(); submit(e.target); });
dlg.addEventListener('change', e => { if (e.target.id !== 'dFrom') return; const n = N(e.target.value), w = $('#dWhen'); w.hidden = n?.type !== 'decision'; if (!w.hidden) w.innerHTML = `<option value="">どれを選んでも</option>${n.options.map(o => `<option value="${esc(o.id)}">「${esc(o.label)}」のとき</option>`).join('')}`; });
dlg.addEventListener('close', () => trace(null)); dlg.addEventListener('cancel', () => draft.set(null));
document.addEventListener('keydown', e => { const g = e.target.closest?.('.flow .n'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); trace(g.dataset.id); detail(g.dataset.id); } });
addEventListener('hashchange', () => { if (dlg.open) dlg.close(); render(); scrollTo(0, 0); });
// 別のタブで変えたら、古い内容で上書きしないよう読み直す
addEventListener('storage', e => { if (!LIVE && e.key === KEY && e.newValue && !broken) { S = load(); undo = []; render(); say('別のタブの変更を読み込んだ'); } });
let narrow = innerWidth < 760; addEventListener('resize', () => { if (narrow !== innerWidth < 760) { narrow = !narrow; if (!dlg.open) render(); } });

// ---- A-UI-01 起動演出（Amadeus 共通の様式） ----
async function splash() {
  try { if (sessionStorage.getItem('amadeus-asts.splash')) return; sessionStorage.setItem('amadeus-asts.splash', '1'); } catch {}
  const s = $('#splash'), w = ms => new Promise(r => setTimeout(r, ms)), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let skip; const skipped = new Promise(r => skip = r); s.hidden = false; s.addEventListener('pointerdown', skip, {once: true}); addEventListener('keydown', skip, {once: true});
  await Promise.race([w(calm ? 400 : 1900), skipped]); removeEventListener('keydown', skip); s.classList.add('out'); await w(calm ? 0 : 350); s.hidden = true;
}
// 読めない行があるときは、どの画面でも上に出し続ける
function warnSkipped() { const k = S.skipped?.length, a = $('#alert'); a.innerHTML = k ? `<span>読めない行が${k}件ある。その行は出していない。判断待ちが隠れているかもしれない。</span> <button data-skipped>どの行か見る</button>` : ''; a.hidden = !k; }
function skippedList() { show(`<h2 id="dlgTitle" tabindex="-1" autofocus>読めない行</h2><p>Notion で直して開き直すと、元どおり出る。これを前提にする項目は「前提待ち」で止めてある。</p><ul class="rows skipped">${S.skipped.map(x => `<li><div><b>${esc(x.title)}</b><small>${esc(x.id)} ・ ${esc(x.why)}</small></div>${/^https:\/\//.test(x.url) ? `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">Notion で開く</a>` : ''}</li>`).join('')}</ul><div class="actions"><button data-close>閉じる</button></div>`); }
const READ_LIMIT = 20000, READ_GAP = 10000; let readAt = 0, reading = false, shownAt = '', held = null;
async function readLive() {
  const c = new AbortController(), t = setTimeout(() => c.abort(), READ_LIMIT); readAt = Date.now(); reading = true;
  try { const x = await fetch('./api/state', {cache: 'no-store', redirect: 'manual', signal: c.signal}); const r = x.type === 'opaqueredirect' || x.status === 401 || x.status === 403 ? {error: 'ログインが切れた。開き直す'} : await x.json(); const e = r.ok && E.validate(r.state); return e?.length ? {error: e[0]} : r; } catch { return {error: '通信できなかった'}; } finally { clearTimeout(t); reading = false; }
}
function showLive(r) { const y = scrollY; S = r.state; shownAt = r.fetchedAt; warnSkipped(); render(); scrollTo(0, y); say(`Notion ${E.jstTime(shownAt)} 時点`); }
// 画面に戻ったら読み直す。小窓を開いている間は入れ替えず、閉じてから出す
async function refresh() {
  if (!LIVE || !S || reading || document.hidden || Date.now() - readAt < READ_GAP) return;
  say(`Notion ${E.jstTime(shownAt)} 時点・更新中`); const r = await readLive();
  if (r.ok) { if (dlg.open) { held = r; say(`Notion ${E.jstTime(shownAt)} 時点・閉じると更新`); } else showLive(r); return; }
  // 読めなかったら前の表示を残し、古いことをはっきり出す
  held = null; const at = `${E.jstDate(shownAt)} ${E.jstTime(shownAt)}`, a = $('#alert'); a.innerHTML = `<span>最新を読めなかった（${esc(r.error || '理由は分からない')}）。いまの表示は ${at} 時点のもの。</span> <button data-reload>もう一度読む</button>`; a.hidden = false; say(`Notion ${E.jstTime(shownAt)} 時点`);
}
document.addEventListener('visibilitychange', refresh); addEventListener('pageshow', e => { if (e.persisted) refresh(); });
dlg.addEventListener('close', () => { if (held) { const r = held; held = null; showLive(r); } });
async function boot() {
  if (!LIVE) { S = load(); render(); say(''); return; }
  const r = await readLive(); if (r.ok) { showLive(r); return; }
  // 読めないときは「決めることはない」と見せず、読めなかったとだけ出す
  $('#main').innerHTML = `<div class="empty"><b>戦略フローを読めなかった</b><p>${esc(r.error || '理由は分からない')}</p><p>判断待ちがないという意味ではない。</p><button data-reload>もう一度読む</button></div>`;
}
const booted = boot(); splash(); await booted;
const k = (() => { try { return JSON.parse(sessionStorage.getItem(DRAFT))?.k; } catch { return null; } })(); if (S && !LIVE && k && (k === 'new' || N(k))) form(k === 'new' ? null : k, E.principles(S)[0].id); // 途中の入力を戻す
