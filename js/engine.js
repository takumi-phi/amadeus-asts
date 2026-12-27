// AStS の判定の正本。画面も通信も知らない純粋関数だけを置く。
// 状態を変える関数は、元の state を書き換えず新しい state を返す。できない操作は理由つきの Error にする。
// 規則の出典：班間タスクキューの運用規則（第5・8・10節）と AStS 議案書 v0.1。

export const VERSION = '0.8.0';
export const DEPTS = {research: '研究部門', dev: '開発部門', life: '生活部門', work: '業務部門'};
export const TYPES = {principle: '理念', strategy: '戦略', plan: '計画', task: '業務', decision: '判断'};
export const OWNERS = {Takumi: '拓未', Okabe: '岡部班', Kurisu: '紅莉栖班'};
export const TEAMS = ['Okabe', 'Kurisu'];
export const KINDS = {design: '設計', review: 'レビュー', report: '報告', implement: '実装', test: '試験'};
export const AUTO_KINDS = ['review', 'report', 'design'];
// 一つでも当てはまれば自動では進めない
export const TOUCHES = {
  code: 'GitHub・コード', production: '本番データ', publish: '公開', permission: '権限',
  billing: '課金', external: '外部送信', workplace: '勤務先の情報',
};
// 状態名は班間タスクキューの Status と同じ綴りにする
export const STATUS = {
  Proposed: '提案中', Approved: '承認済み', Claimed: '取得済み', InProgress: '実行中', InReview: 'レビュー待ち', Accepted: '最終承認待ち',
  Done: '完了', Blocked: '停止中', Rejected: '差し戻し', Cancelled: '取りやめ',
};
export const LIMITS = {attempts: 3, lockMinutes: 45, autoApprovePerDay: 3, agenda: 3};
export const PATROL = {Okabe: ['08:17', '11:17', '14:17', '17:17', '20:17'], Kurisu: ['09:47', '12:47', '15:47', '18:47', '21:47']};
// 夜間稼働を許した場合の仮定。現行規則ではない（試走の比較にだけ使う）
export const NIGHT_PATROL = {Okabe: ['23:17', '02:17', '05:17'], Kurisu: ['00:47', '03:47', '06:47']};

const fail = m => { throw new Error(m); };
const clone = s => structuredClone(s);
const jst = iso => new Date(new Date(iso).getTime() + 9 * 36e5);
export const jstDate = iso => jst(iso).toISOString().slice(0, 10);
export const jstTime = iso => jst(iso).toISOString().slice(11, 16);
export const isQuiet = iso => { const h = jst(iso).getUTCHours(); return h >= 22 || h < 7; };
export const nodeOf = (s, id) => s.nodes.find(n => n.id === id);
const need = (s, id) => nodeOf(s, id) || fail(`「${id}」が見つからない`);
export const childrenOf = (s, id) => s.nodes.filter(n => n.parent === id);
export const ancestorsOf = (s, id) => { const out = [], seen = new Set([id]); let n = nodeOf(s, id); while (n?.parent && !seen.has(n.parent)) { seen.add(n.parent); n = nodeOf(s, n.parent); if (n) out.push(n); } return out; };
const over = n => n.status === 'Done' || n.status === 'Cancelled';
export const needsFinal = n => Boolean(n.approvalNeeded || n.touches?.length);

// ---- 循環の検査 --------------------------------------------------------------
// 「始まり」と「終わり」を別の点として扱う。親の始まり→子の始まり、子の終わり→親の終わり、前提の終わり→後続の始まり。
// これで「自分の親の完了を待つ業務」のような、線だけ見ても気づけない行き止まりも見つかる。
export function findCycle(s) {
  const next = new Map(), add = (a, b) => next.set(a, [...(next.get(a) || []), b]);
  for (const n of s.nodes) { add('S:' + n.id, 'E:' + n.id); if (n.parent) { add('S:' + n.parent, 'S:' + n.id); add('E:' + n.id, 'E:' + n.parent); } }
  for (const e of s.edges) add('E:' + e.from, 'S:' + e.to);
  const color = new Map(), path = [];
  const visit = v => {
    color.set(v, 1); path.push(v);
    for (const w of next.get(v) || []) {
      if (color.get(w) === 1) return [...new Set(path.slice(path.indexOf(w)).map(x => x.slice(2)))];
      if (!color.has(w)) { const c = visit(w); if (c) return c; }
    }
    color.set(v, 2); path.pop(); return null;
  };
  for (const n of s.nodes) if (!color.has('S:' + n.id)) { const c = visit('S:' + n.id); if (c) return c; }
  return null;
}

// ---- 実行条件の判定 ----------------------------------------------------------
// gate: open（始められる）／wait（前提か開始日を待つ）／dead（分岐で選ばれなかった、または前提が取りやめ）
// 開始日は下の項目にも効く。now を渡さないときは、開始日のある項目をまだ始められないものとして扱う
export function evaluate(s, now) {
  const today = now ? jstDate(now) : '';
  const by = new Map(s.nodes.map(n => [n.id, n])), into = new Map(), memo = new Map(), busy = new Set();
  for (const e of s.edges) into.set(e.to, [...(into.get(e.to) || []), e]);
  const edge = e => {
    const f = by.get(e.from); if (!f) return 'wait';
    if (f.status === 'Cancelled' || get(f.id).gate === 'dead') return 'dead';
    if (f.type === 'decision') return !f.chosen ? 'wait' : !e.when || e.when === f.chosen ? 'met' : 'dead';
    return f.status === 'Done' ? 'met' : 'wait';
  };
  const get = id => {
    if (memo.has(id)) return memo.get(id);
    if (busy.has(id)) return {gate: 'wait', waitingFor: [], unapproved: [], startsAt: null, lost: []};
    busy.add(id);
    // lost＝Notion から読めなかった前提。ないことにすると始められてしまうので、終わっていない前提として数える
    const n = by.get(id), es = into.get(id) || [], st = [...es.map(edge), ...(n.lost || []).map(() => 'wait')], any = n.join === 'any';
    let gate = !st.length ? 'open'
      : any ? (st.includes('met') ? 'open' : st.every(x => x === 'dead') ? 'dead' : 'wait')
        : st.includes('dead') ? 'dead' : st.every(x => x === 'met') ? 'open' : 'wait';
    let lost = gate === 'wait' ? n.lost || [] : [], waitingFor = gate === 'wait' ? es.filter((_, i) => st[i] === 'wait').map(e => e.from) : [], unapproved = [];
    let startsAt = n.start && n.start > today ? n.start : null;
    const p = n.parent && by.get(n.parent);
    if (p) {
      const up = get(p.id);
      if (p.status === 'Cancelled' || up.gate === 'dead') gate = 'dead';
      else if (gate !== 'dead' && up.gate === 'wait') { gate = 'wait'; waitingFor = [...new Set([...waitingFor, ...up.waitingFor])]; lost = [...new Set([...lost, ...up.lost])]; }
      if (up.startsAt && (!startsAt || up.startsAt > startsAt)) startsAt = up.startsAt;
      unapproved = [...up.unapproved, ...(['Approved', 'Done'].includes(p.status) ? [] : [p.id])];
    }
    if (gate === 'dead') startsAt = null; else if (startsAt) gate = 'wait';
    busy.delete(id);
    const r = {gate, waitingFor: gate === 'dead' ? [] : waitingFor, unapproved, startsAt, lost: gate === 'dead' ? [] : lost}; memo.set(id, r); return r;
  };
  for (const n of s.nodes) get(n.id);
  return memo;
}

// 待っている理由。どちらも承認の妨げにはならない（承認しておいて、時が来たら始める）
const waits = v => [...(v.waitingFor.length || v.lost.length || !v.startsAt ? ['前提が終わっていない'] : []), ...(v.startsAt ? [`開始日（${v.startsAt}）の前`] : [])];
const onlyWaits = w => w === '前提が終わっていない' || w.startsWith('開始日（');

// 自動で進めてよいか。だめなら理由をすべて返す
export function authority(s, id, {now, night = false, ev = evaluate(s, now)} = {}) {
  const n = need(s, id), v = ev.get(id), why = [];
  if (n.type !== 'task') return {ok: false, why: ['業務ではない']};
  if (n.owner === 'Takumi') why.push('拓未本人の業務');
  if (!['Approved', 'Rejected'].includes(n.status)) why.push(`状態が「${STATUS[n.status]}」`);
  if (v.unapproved.length) why.push('上位の計画・戦略が未承認');
  if (v.gate === 'wait') why.push(...waits(v));
  if (v.gate === 'dead') why.push('選ばれなかった経路にある');
  if (!AUTO_KINDS.includes(n.kind)) why.push(`「${KINDS[n.kind] || n.kind}」は自動処理の対象外`);
  for (const t of n.touches || []) why.push(`${TOUCHES[t] || t}に触れる`);
  if (n.approvalNeeded) why.push('本人承認が要る指定');
  if ((n.attempts || 0) >= LIMITS.attempts) why.push(`試行が上限の${LIMITS.attempts}回に達した`);
  if (now && n.lockUntil && n.lockUntil > now && n.lockedBy !== n.owner) why.push('ほかの班が処理中');
  if (now && !night && isQuiet(now)) why.push('22:00〜07:00は動かさない');
  return {ok: !why.length, why};
}

// 提案中の業務のうち、第10.2節で班が承認してよいもの（前提待ちは問わない）。拓未の議題には出さない
export function teamCanApprove(s, n, opt = {}) {
  if (n.type !== 'task' || n.status !== 'Proposed') return false;
  return authority({...s, nodes: s.nodes.map(x => x.id === n.id ? {...x, status: 'Approved'} : x)}, n.id, opt).why.every(onlyWaits);
}

// 画面に出す一語の状況
export function phase(s, n, ev = evaluate(s)) {
  const v = ev.get(n.id), hold = v.startsAt && !v.waitingFor.length && !v.lost.length && !v.unapproved.length ? 'later' : 'wait';
  if (n.status === 'Cancelled') return 'cancelled';
  if (n.status === 'Done' || n.type === 'decision' && n.chosen) return 'done';
  if (v.gate === 'dead') return 'dead';
  if (n.type === 'principle') return 'principle';
  if (n.status === 'Blocked') return 'blocked';
  if (n.status === 'Accepted') return 'final';
  if (n.status === 'InReview') return 'review';
  if (['InProgress', 'Claimed'].includes(n.status)) return 'running';
  if (n.type === 'decision') return v.gate === 'open' && !v.unapproved.length ? 'decide' : hold;
  if (n.status === 'Proposed') return v.unapproved.length ? 'wait' : !teamCanApprove(s, n, {ev}) ? 'approve' : v.gate === 'open' ? 'team' : hold;
  if (n.type !== 'task') return v.gate === 'open' && !v.unapproved.length ? 'active' : hold;
  if (v.gate !== 'open' || v.unapproved.length) return hold;
  if (n.owner === 'Takumi') return 'self';
  return authority(s, n.id, {ev}).ok ? 'auto' : 'instruct';
}
export const PHASE = {
  principle: ['理念', '◆'], done: ['完了', '●'], cancelled: ['取りやめ', '—'], dead: ['選ばれなかった経路', '—'], blocked: ['停止中', '×'],
  final: ['最終承認待ち', '◇'], review: ['レビュー待ち', '◐'], running: ['実行中', '▶'], decide: ['判断待ち', '◇'], approve: ['承認待ち', '◇'],
  team: ['班が承認できる', '▷'], active: ['進行中', '▶'], wait: ['前提待ち', '○'], later: ['開始日待ち', '◷'], self: ['拓未の番', '★'], auto: ['自動で進む', '▷'], instruct: ['指示待ち', '◇'],
};

// この先でつながっている、まだ終わっていない項目の数
export function downstream(s, id, ev = evaluate(s)) {
  const seen = new Set([id]), q = [id];
  while (q.length) {
    const c = q.pop();
    for (const t of [...s.edges.filter(e => e.from === c).map(e => e.to), ...childrenOf(s, c).map(n => n.id)]) if (!seen.has(t)) { seen.add(t); q.push(t); }
  }
  seen.delete(id);
  return [...seen].filter(x => { const n = nodeOf(s, x); return n && !over(n) && !n.chosen && ev.get(x).gate !== 'dead'; });
}

// Office Time に出す議題。期限切れ・本日期限 → 先に控える件数 → 優先度の順
const ASK = {decide: '選ぶ', approve: '承認するか決める', final: '最終承認するか決める', blocked: '再開するか決める', instruct: '着手を指示する'};
export function agenda(s, now) {
  const ev = evaluate(s, now), today = jstDate(now), items = [], self = [];
  for (const n of s.nodes) {
    const ph = phase(s, n, ev);
    if (ph === 'self') { self.push({id: n.id, phase: ph, late: Boolean(n.due && n.due <= today)}); continue; }
    if (ASK[ph]) items.push({id: n.id, phase: ph, ask: ASK[ph], late: Boolean(n.due && n.due <= today), impact: downstream(s, n.id, ev).length});
  }
  const pr = x => nodeOf(s, x.id).prio || 2, cmp = (a, b) => b.late - a.late || (b.impact || 0) - (a.impact || 0) || pr(a) - pr(b) || a.id.localeCompare(b.id);
  items.sort(cmp); self.sort(cmp);
  return {top: items.slice(0, LIMITS.agenda), rest: items.slice(LIMITS.agenda), self};
}

// ---- 状態を変える -------------------------------------------------------------
const log = (s, now, actor, id, what, reason) => { s.log.unshift({at: now, actor, id, what, ...(reason ? {reason} : {})}); s.log.length = Math.min(s.log.length, 500); };
const inOffice = s => s.office.open || fail('Office Time を始めてから決める');

export function startOffice(s, now) { if (s.office.open) fail('すでに Office Time の中'); s = clone(s); s.office.open = now; log(s, now, 'Takumi', null, 'Office Time を開始'); return s; }
export function endOffice(s, now) {
  inOffice(s); s = clone(s); const from = s.office.open;
  const count = s.log.filter(l => l.at >= from && l.decision).length;
  s.office.sessions.unshift({from, to: now, count}); s.office.open = null;
  log(s, now, 'Takumi', null, `Office Time を終了（決定 ${count}件）`); return s;
}

export function decide(s, id, option, {now, reason = ''} = {}) {
  inOffice(s); const n = need(s, id), v = evaluate(s, now).get(id);
  if (n.type !== 'decision') fail('判断の項目ではない');
  if (n.chosen) fail('すでに決めてある。変えるときは決定を取り消す');
  if (v.unapproved.length) fail('上位の計画・戦略が未承認');
  if (v.gate !== 'open') fail(v.gate === 'wait' ? `まだ決められない：${waits(v).join('、')}` : '選ばれなかった経路にある');
  const o = n.options.find(x => x.id === option) || fail('その選択肢はない');
  s = clone(s); Object.assign(nodeOf(s, id), {chosen: option, status: 'Done', reason});
  log(s, now, 'Takumi', id, `「${o.label}」に決定`, reason); s.log[0].decision = true; return s;
}
export function undecide(s, id, {now, reason = ''} = {}) {
  inOffice(s); const n = need(s, id); if (!n.chosen) fail('まだ決めていない');
  const hot = downstream(s, id).concat(s.nodes.filter(x => x.status === 'Done').map(x => x.id)).filter(x => x !== id && reaches(s, id, x) && ['InProgress', 'Claimed', 'InReview', 'Accepted', 'Done'].includes(nodeOf(s, x).status));
  if (hot.length) fail(`この決定をもとに「${nodeOf(s, hot[0]).title}」が動いているので取り消せない`);
  s = clone(s); Object.assign(nodeOf(s, id), {chosen: null, status: 'Approved', reason: ''});
  log(s, now, 'Takumi', id, '決定を取り消し', reason); s.log[0].decision = true; return s;
}
function reaches(s, from, to) { const seen = new Set(), q = [from]; while (q.length) { const c = q.pop(); if (c === to) return true; if (seen.has(c)) continue; seen.add(c); for (const e of s.edges) if (e.from === c) q.push(e.to); for (const k of childrenOf(s, c)) q.push(k.id); } return false; }

// actor は Takumi か班。班は許可の範囲だけ、拓未の決裁は Office Time の中だけ
export function transition(s, id, to, {actor, now, reason = '', night = false} = {}) {
  const n = need(s, id), ev = evaluate(s, now), v = ev.get(id), me = actor === 'Takumi', from = n.status; let decision = false, note = '';
  if (!STATUS[to]) fail(`「${to}」という状態はない`);
  if (!OWNERS[actor]) fail('操作した人が分からない');
  if (n.type === 'principle') fail('理念は画面から変えない');
  if (n.type === 'decision' && to !== 'Cancelled') fail('判断は選択肢から決める');
  const set = {status: to}, is = (...x) => x.includes(from);
  const ready = () => { if (v.unapproved.length) fail('上位の計画・戦略が未承認'); if (v.gate === 'wait') fail(waits(v).join('、')); if (v.gate === 'dead') fail('選ばれなかった経路にある'); };

  if (to === 'Cancelled' && me && !over(n)) { inOffice(s); decision = true; }
  else if (to === 'Proposed' && me && is('Cancelled', 'Approved')) { inOffice(s); decision = true; }
  else if (to === 'Approved' && is('Proposed', 'Blocked')) {
    if (me) { inOffice(s); if (v.unapproved.length) fail('先に上位の計画・戦略を承認する'); decision = true; Object.assign(set, {approvedBy: `拓未 ${jstDate(now)} ${jstTime(now)}`}); if (is('Blocked')) Object.assign(set, {attempts: 0, rejects: 0}); }
    else {
      if (!is('Proposed') || n.type !== 'task') fail('班が承認できるのは提案中の業務だけ');
      const r = authority({...s, nodes: s.nodes.map(x => x === n ? {...x, status: 'Approved'} : x)}, id, {now, night});
      const why = r.why.filter(w => !onlyWaits(w)); if (why.length) fail('自動承認できない：' + why.join('、'));
      const used = s.log.filter(l => l.actor === actor && l.auto && jstDate(l.at) === jstDate(now)).length;
      if (used >= LIMITS.autoApprovePerDay) fail(`自動承認は1日${LIMITS.autoApprovePerDay}件まで`);
      set.approvedBy = `自動承認／${OWNERS[actor]}／${jstDate(now)} ${jstTime(now)}／親 ${n.parent}`; note = 'auto';
    }
  }
  else if (n.type !== 'task') {
    if (!(to === 'Done' && me && is('Approved'))) fail(`「${STATUS[from]}」から「${STATUS[to]}」へは進められない`);
    inOffice(s); ready(); if (childrenOf(s, id).some(c => !over(c) && !c.chosen && ev.get(c.id).gate !== 'dead')) fail('終わっていない項目が残っている'); decision = true;
  }
  else if (to === 'InProgress' && is('Approved', 'Rejected')) {
    if (n.owner === 'Takumi') fail('拓未本人の業務は、終わったら「完了」にする');
    if (me) { inOffice(s); ready(); if ((n.touches || []).includes('workplace')) fail('勤務先の情報に触れる業務は班に渡さない'); decision = true; note = '対話で着手を指示'; }
    else { if (actor !== n.owner) fail('担当の班だけが着手できる'); const a = authority(s, id, {now, night, ev}); if (!a.ok) fail('自動では進められない：' + a.why.join('、')); }
    Object.assign(set, {attempts: (n.attempts || 0) + 1, lockedBy: n.owner, lockUntil: new Date(new Date(now).getTime() + LIMITS.lockMinutes * 6e4).toISOString()});
  }
  else if (to === 'InReview' && is('InProgress', 'Claimed')) { if (!me && actor !== n.owner) fail('担当の班だけが報告できる'); Object.assign(set, {lockedBy: null, lockUntil: null}); }
  else if (is('InReview') && ['Done', 'Accepted', 'Rejected', 'Blocked'].includes(to)) {
    if (actor === n.owner) fail('自分の班の成果は自分でレビューできない');
    if (to === 'Done' && needsFinal(n)) { if (!me) fail('最終承認が要るので、班は「最終承認待ち」までしか進められない'); }
    if (to === 'Rejected') { if ((n.rejects || 0) >= 1) { set.status = 'Blocked'; note = '2回目の差し戻しのため停止'; } set.rejects = (n.rejects || 0) + 1; }
    if (me) { inOffice(s); decision = true; }
  }
  else if (to === 'Done' && is('Accepted') && me) { inOffice(s); decision = true; }
  else if (to === 'Rejected' && is('Accepted') && me) { inOffice(s); set.rejects = (n.rejects || 0) + 1; if (set.rejects > 1) { set.status = 'Blocked'; note = '2回目の差し戻しのため停止'; } decision = true; }
  else if (to === 'Done' && is('Approved') && me && n.owner === 'Takumi') ready();
  else if (to === 'Blocked' && is('InProgress', 'Claimed', 'Approved', 'Rejected') && (me || actor === n.owner)) Object.assign(set, {lockedBy: null, lockUntil: null});
  else fail(`「${STATUS[from]}」から「${STATUS[to]}」へは進められない`);

  s = clone(s); Object.assign(nodeOf(s, id), set);
  log(s, now, actor, id, `${STATUS[from]} → ${STATUS[set.status]}`, [note === 'auto' ? '自動承認' : note, reason].filter(Boolean).join('。'));
  if (decision) s.log[0].decision = true; if (note === 'auto') s.log[0].auto = true;
  return s;
}

// ---- 編集。承認した内容を変えたら承認は外れる ---------------------------------
const CONTENT = ['type', 'title', 'note', 'dept', 'parent', 'owner', 'kind', 'touches', 'approvalNeeded', 'options', 'join', 'done', 'start'];
const FROZEN = ['InProgress', 'Claimed', 'InReview', 'Accepted', 'Done'];
const reopen = n => { if (n.status === 'Approved' && n.type !== 'decision') { n.status = 'Proposed'; n.approvedBy = ''; return true; } return false; };
const settle = s => { const e = validate(s); if (e.length) fail(e[0]); return s; };

export function addNode(s, n, {now}) {
  s = clone(s); let i = s.nodes.length + 1; while (nodeOf(s, 'n' + i)) i++;
  const node = {id: 'n' + i, prio: 2, note: '', join: 'all', ...n, status: n.type === 'decision' ? 'Approved' : 'Proposed'};
  if (node.type === 'principle') fail('理念は画面から足せない');
  if (node.type === 'task') Object.assign(node, {owner: node.owner || 'Okabe', kind: node.kind || 'design', touches: node.touches || [], attempts: 0, rejects: 0});
  if (node.type === 'decision') Object.assign(node, {chosen: null, options: node.options || []});
  s.nodes.push(node); log(s, now, 'Takumi', node.id, '追加'); return {state: settle(s), id: node.id};
}
export function editNode(s, id, patch, {now}) {
  const n = need(s, id), changed = CONTENT.filter(k => k in patch && JSON.stringify(patch[k]) !== JSON.stringify(n[k]));
  if (n.type === 'principle') fail('理念は画面から変えない');
  if ('status' in patch || 'chosen' in patch || 'approvedBy' in patch) fail('状態は編集では変えられない');
  if (changed.length && (FROZEN.includes(n.status) || n.chosen)) fail('動き始めた項目や決めた項目の内容は変えられない');
  s = clone(s); const m = nodeOf(s, id); Object.assign(m, patch);
  if (n.type === 'decision') for (const e of s.edges) if (e.from === id && e.when && !m.options.some(o => o.id === e.when)) fail('使われている選択肢は消せない。先に、つながっている項目の条件を外す');
  const re = changed.length && reopen(m); log(s, now, 'Takumi', id, re ? '内容を変更（承認を外した）' : '編集'); return settle(s);
}
export function removeNode(s, id, {now}) {
  const n = need(s, id); if (n.type === 'principle') fail('理念は消せない');
  if (childrenOf(s, id).length) fail('下に項目がある。先に移すか消す');
  if (FROZEN.includes(n.status) && !n.chosen) fail('動き始めた項目は消せない。「取りやめ」にする');
  if (s.edges.some(e => e.from === id)) fail('この項目を前提にしている項目がある。先に線を外す');
  s = clone(s); s.nodes = s.nodes.filter(x => x.id !== id); s.edges = s.edges.filter(e => e.to !== id); log(s, now, 'Takumi', null, `「${n.title}」を削除`); return s;
}
export function link(s, from, to, when, {now}) {
  need(s, from); const t = need(s, to); if (FROZEN.includes(t.status) || t.chosen) fail('動き始めた項目の前提は変えられない');
  if (s.edges.some(e => e.from === from && e.to === to)) fail('すでにつながっている');
  s = clone(s); s.edges.push({from, to, ...(when ? {when} : {})}); reopen(nodeOf(s, to)); log(s, now, 'Takumi', to, `前提「${nodeOf(s, from).title}」を追加`); return settle(s);
}
export function unlink(s, from, to, {now}) {
  const t = need(s, to); if (FROZEN.includes(t.status) || t.chosen) fail('動き始めた項目の前提は変えられない');
  s = clone(s); s.edges = s.edges.filter(e => !(e.from === from && e.to === to)); reopen(nodeOf(s, to)); log(s, now, 'Takumi', to, `前提「${need(s, from).title}」を外した`); return s;
}

// ---- 保存データの検査。取り込みと編集の両方で通す ------------------------------
export const validate = s => problems(s).map(p => p.m);
// 形の誤りを、原因の項目の番号つきで返す。ids が空なら全体の誤り
export function problems(s) {
  const e = [], add = (m, ...ids) => e.push({m, ids}), str = x => typeof x === 'string';
  if (!s || s.v !== 1 || !Array.isArray(s.nodes) || !Array.isArray(s.edges) || !Array.isArray(s.log) || !s.office || !Array.isArray(s.office.sessions)) return [{m: 'AStS のデータではない', ids: []}];
  const by = new Map();
  for (const n of s.nodes) {
    if (!n || !str(n.id) || !/^[\w-]+$/.test(n.id)) { add('項目の番号が正しくない', n?.id); continue; }
    if (by.has(n.id)) add(`番号 ${n.id} が重複している`, n?.id); by.set(n.id, n);
    if (!str(n.title) || !n.title.trim()) add(`${n.id}：名前がない`, n?.id);
    if (!Object.hasOwn(TYPES, n.type)) add(`${n.id}：種類が正しくない`, n?.id);
    if (!Object.hasOwn(STATUS, n.status)) add(`${n.id}：状態が正しくない`, n?.id);
    if (n.type !== 'principle' && !Object.hasOwn(DEPTS, n.dept)) add(`${n.id}：部門が正しくない`, n?.id);
    if (n.type === 'task' && (!Object.hasOwn(OWNERS, n.owner) || !Object.hasOwn(KINDS, n.kind) || !Array.isArray(n.touches) || n.touches.some(t => !Object.hasOwn(TOUCHES, t)))) add(`${n.id}：担当・種別・触れるもののどれかが正しくない`, n?.id);
    if (n.type === 'decision') {
      if (!Array.isArray(n.options) || n.options.length < 2 || n.options.some(o => !o || !str(o.id) || !str(o.label) || !o.label.trim()) || new Set(n.options.map(o => o.id)).size !== n.options.length) add(`「${n.title}」：選択肢が2つ以上要る`, n?.id);
      else if (n.chosen && !n.options.some(o => o.id === n.chosen)) add(`${n.id}：決定が選択肢にない`, n?.id);
    }
    if (n.due && !/^\d{4}-\d\d-\d\d$/.test(n.due)) add(`${n.id}：期限が正しくない`, n?.id);
    if (n.start && !/^\d{4}-\d\d-\d\d$/.test(n.start)) add(`${n.id}：開始日が正しくない`, n?.id);
    if (n.start && n.due && n.start > n.due) add(`「${n.title}」：開始日が期限より後になっている`, n?.id);
  }
  if (!s.nodes.some(n => n?.type === 'principle')) add('理念がない');
  const up = {strategy: ['principle'], plan: ['strategy'], task: ['plan'], decision: ['principle', 'strategy', 'plan']};
  for (const n of by.values()) if (n.type !== 'principle') { const p = by.get(n.parent); if (!p) add(`「${n.title}」：上位の項目がない`, n.id); else if (up[n.type] && !up[n.type].includes(p.type)) add(`「${n.title}」：${TYPES[n.type]}は${up[n.type].map(t => TYPES[t]).join('・')}の下に置く`, n.id); }
  const seen = new Set();
  for (const x of s.edges) {
    const f = by.get(x?.from), t = by.get(x?.to); if (!f || !t) { add('つながる先のない線がある', ...(t ? [t.id] : [])); continue; }
    if (x.from === x.to) add('自分自身を前提にはできない', x.to); const k = x.from + '>' + x.to; if (seen.has(k)) add('同じ線が重複している', x.to); seen.add(k);
    if (x.when && !(f.type === 'decision' && f.options?.some(o => o.id === x.when))) add(`「${t.title}」：条件の選択肢がない`, x.to);
  }
  if (!e.length) { const c = findCycle(s); if (c) add('前提が一周して、どれも始められなくなる：' + c.map(i => by.get(i).title).join(' → '), ...c); }
  return e;
}

// ---- 試走。複製した state の上だけで、巡回の時刻どおりに進めてみる -------------
// 仮定：着手した業務はその巡回で終わる。レビューは一度で通る。1回の巡回で着手するのは1件。
// 提案中の業務は、第10.2節の範囲なら担当の班が承認する（実際は、その行を作った班が承認する）。
export function simulate(s0, {from, hours = 24, night = false} = {}) {
  let s = clone(s0); const events = [], ticks = [], start = new Date(from).getTime(), day0 = jstDate(from);
  for (const team of TEAMS) for (const [list, isNight] of [[PATROL[team], false], [night ? NIGHT_PATROL[team] : [], true]]) for (const t of list)
    for (let d = 0; d <= Math.ceil(hours / 24); d++) { const at = new Date(`${day0}T${t}:00+09:00`).getTime() + d * 864e5; if (at > start && at <= start + hours * 36e5) ticks.push({at: new Date(at).toISOString(), team, night: isNight}); }
  ticks.sort((a, b) => a.at.localeCompare(b.at));
  for (const t of ticks) {
    const go = (id, to) => { s = transition(s, id, to, {actor: t.team, now: t.at, night}); events.push({...t, id, to}); };
    for (const n of s.nodes.filter(n => n.type === 'task' && n.status === 'InReview' && n.owner !== t.team && n.owner !== 'Takumi')) go(n.id, needsFinal(n) ? 'Accepted' : 'Done');
    for (const n of s.nodes.filter(n => n.owner === t.team && phase(s, n, evaluate(s, t.at)) === 'team')) { // 担当の班が、1日の上限まで自動承認する
      if (s.log.filter(l => l.actor === t.team && l.auto && jstDate(l.at) === jstDate(t.at)).length < LIMITS.autoApprovePerDay) go(n.id, 'Approved');
    }
    const ev = evaluate(s, t.at), c = s.nodes.filter(n => n.owner === t.team && authority(s, n.id, {now: t.at, night, ev}).ok)
      .map(n => ({n, d: downstream(s, n.id, ev).length})).sort((a, b) => b.d - a.d || (a.n.prio || 2) - (b.n.prio || 2) || a.n.id.localeCompare(b.n.id))[0];
    if (c) { go(c.n.id, 'InProgress'); s = transition(s, c.n.id, 'InReview', {actor: t.team, now: t.at}); }
  }
  const finished = events.filter(e => e.to === 'Done').map(e => e.id);
  return {events, ticks: ticks.length, idle: ticks.filter(t => !events.some(e => e.at === t.at)).length, finished, end: s, agenda: agenda(s, new Date(start + hours * 36e5).toISOString())};
}

// ---- 班間タスクキューとの接続口 -----------------------------------------------
// 前提と承認がそろった業務だけを行にする。キュー側に依存関係の列を足さなくても、順序は AStS が守れる。
export function toQueueRow(s, id, {taskId, now} = {}) {
  const n = need(s, id), v = evaluate(s, now).get(id);
  if (n.type !== 'task' || !TEAMS.includes(n.owner)) fail('班の業務だけをキューに載せる');
  if (n.status !== 'Approved') fail('承認済みの業務だけをキューに載せる');
  if (v.gate !== 'open' || v.unapproved.length) fail('前提と開始日がそろうまでキューに載せない');
  if (n.touches.includes('workplace')) fail('勤務先の情報に触れる業務はキューに載せない');
  return {TaskID: taskId || 'RD-（登録時に採番）', Status: 'Approved', Owner: n.owner, Kind: n.kind, Scope: [n.title, n.note, `完了条件：${n.done || '未記入'}`, `AStS:${n.id}`].filter(Boolean).join('\n'),
    SourceRef: n.source || '', ApprovalNeeded: needsFinal(n), ApprovedBy: n.approvedBy || '', Budget: `試行${LIMITS.attempts}回まで`, Attempts: 0};
}

// 図の配置。列＝始められる順番、段＝部門
// 理念は複数あってよい。どれも同じ重さの基本理念として、番号の若い順に並べる（Notion の返す順には頼らない）
export const principles = s => s.nodes.filter(n => n.type === 'principle').sort((a, b) => a.id.localeCompare(b.id, 'en', {numeric: true}));
export function layout(s) {
  const S = new Map(), E = new Map(), into = id => s.edges.filter(e => e.to === id);
  const start = id => { if (S.has(id)) return S.get(id); S.set(id, 0); const n = nodeOf(s, id), r = Math.max(0, n.parent ? start(n.parent) + 1 : 0, ...into(id).map(e => end(e.from) + 1)); S.set(id, r); return r; };
  const end = id => { if (E.has(id)) return E.get(id); E.set(id, 0); const r = Math.max(start(id), ...childrenOf(s, id).map(c => end(c.id))); E.set(id, r); return r; };
  const pos = new Map(), lanes = []; let y = 0;
  for (const dept of [null, ...Object.keys(DEPTS)]) {
    const used = new Map(), ns = s.nodes.filter(n => (n.dept || null) === dept && (dept !== null || n.type === 'principle')).sort((a, b) => start(a.id) - start(b.id)); let rows = 0;
    for (const n of ns) { const c = start(n.id), want = [n.parent, ...into(n.id).map(e => e.from)].map(p => pos.get(p)).filter(p => p && p.dept === dept).map(p => p.row).at(-1) || 0; const col = used.get(c) || new Set(); let r = want; while (col.has(r)) r++; col.add(r); used.set(c, col); pos.set(n.id, {col: c, row: r, dept}); rows = Math.max(rows, r + 1); }
    if (rows) { lanes.push({dept, y, rows}); y += rows; }
  }
  const top = new Map(lanes.map(l => [l.dept, l.y]));
  for (const p of pos.values()) p.y = top.get(p.dept) + p.row;
  return {pos, lanes, cols: Math.max(0, ...[...pos.values()].map(p => p.col)) + 1, rows: y};
}
