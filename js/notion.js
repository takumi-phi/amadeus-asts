// Notion の「AStS項目」の行を、engine.js が読む形にそろえる純粋関数。通信はしない。
// 読み違いを黙って通さない。おかしな行は理由つきで skipped に入れて外し、それを前提にする項目は「前提待ち」で止める。
// 列がない、理念が読めないなど、全体が読めないときは Error にする。
import {problems, evaluate, STATUS} from './engine.js';
const text = a => (a || []).map(t => t.plain_text || '').join('');
const val = p => { switch (p?.type) { case 'title': return text(p.title); case 'rich_text': return text(p.rich_text); case 'select': return p.select?.name || ''; case 'multi_select': return p.multi_select.map(o => o.name); case 'number': return p.number ?? undefined; case 'checkbox': return p.checkbox; case 'url': return p.url || ''; case 'date': return p.date?.start?.slice(0, 10) || ''; case 'unique_id': return p.unique_id ? `${p.unique_id.prefix || 'ASTS'}-${p.unique_id.number}` : '';
  case 'relation': if (p.has_more) throw new Error('つながりが多すぎて、すべては読めなかった'); return p.relation.map(r => r.id.replaceAll('-', '')); default: return undefined; } };
const pairs = (s, what, title) => s.split('\n').map(x => x.trim()).filter(Boolean).map(l => { const m = /^([\w-]+)\s*[=＝]\s*(.+)$/.exec(l); if (!m) throw new Error(`「${title}」：${what}の書き方が正しくない（${l}）`); return [m[1], m[2].trim()]; });

class Whole extends Error {} // 一行だけの誤りではないもの

// queue：班間タスクキューの行。ページ番号（ハイフンなし）→ {status, attempts}
export function toState(pages, queue = new Map()) {
  const rows = pages.map(p => ({key: p.id.replaceAll('-', ''), url: p.url || '', g: k => { if (!(k in p.properties)) throw new Whole(`列「${k}」がない`); return val(p.properties[k]); }}));
  const id = new Map(rows.map(r => [r.key, r.g('ItemID')])), info = new Map(rows.map(r => [id.get(r.key), {title: r.g('Title').trim(), url: r.url}])), skipped = [], out = new Set(), name = i => info.get(i)?.title || i || '見えない行';
  const skip = (i, why) => { if (out.has(i)) return; out.add(i); skipped.push({id: i, title: name(i), url: info.get(i)?.url || '', why}); };
  let nodes = [], edges = [];
  for (const {key, g} of rows) {
    const me = id.get(key), title = g('Title').trim();
    try {
      const type = g('Type'), parent = g('Parent'), q = g('QueueTask'), when = new Map(pairs(g('When'), '条件', title || me)), mine = [], lost = [];
      if (parent.length > 1) throw new Error('上位の項目は一つだけにする');
      if (q.length > 1) throw new Error('キューの行は一つだけにする');
      if (parent.length && !id.has(parent[0])) throw new Error('上位の行が見えない');
      for (const k of g('Requires')) { const from = id.get(k); if (!from) { lost.push('見えない行'); continue; } mine.push({from, to: me, ...(when.has(from) ? {when: when.get(from)} : {})}); }
      for (const w of when.keys()) if (!mine.some(e => e.from === w)) throw new Error(`条件の ${w} が前提に入っていない`);
      const n = {id: me, type, title, status: g('Status'), note: g('Note'), prio: g('Priority') || 2, join: g('Join') || 'all', approvedBy: g('ApprovedBy'), source: g('Source'), due: g('Due') || undefined, start: g('Start') || undefined, ...(g('Dept') ? {dept: g('Dept')} : {}), ...(parent.length ? {parent: id.get(parent[0])} : {}), ...(lost.length ? {lost} : {})};
      if (type === 'plan') Object.assign(n, {gain: g('GainHours'), self: g('SelfHours')});
      if (type === 'task') {
        Object.assign(n, {owner: g('Owner'), kind: g('Kind'), touches: g('Touches'), approvalNeeded: g('ApprovalNeeded'), done: g('DoneWhen'), attempts: 0, rejects: 0});
        if (q.length) { const t = queue.get(q[0]); if (!t || !Object.hasOwn(STATUS, t.status)) throw new Error('キューの状態が読めない'); Object.assign(n, {status: t.status, attempts: t.attempts || 0, queued: true}); }
      }
      if (type === 'decision') { const chosen = g('Chosen').trim(); Object.assign(n, {options: pairs(g('Options'), '選択肢', title).map(([id, label]) => ({id, label})), chosen: chosen || null, recommend: g('Recommend').trim() || undefined, ...(chosen ? {status: 'Done'} : {})}); if (!chosen && n.status === 'Done') throw new Error('完了なのに選択が書かれていない'); }
      nodes.push(n); edges.push(...mine);
    } catch (e) { if (e instanceof Whole) throw e; skip(me, e.message); }
  }
  for (;;) { // 外した行につながるものを整え、残りにも誤りがあれば外す。誤りがなくなるまで繰り返す
    for (const n of nodes) { if (out.has(n.parent)) skip(n.id, `上位の「${name(n.parent)}」を読めない`); const l = edges.filter(e => e.to === n.id && out.has(e.from)).map(e => name(e.from)); if (l.length) n.lost = [...(n.lost || []), ...l]; }
    nodes = nodes.filter(n => !out.has(n.id)); edges = edges.filter(e => !out.has(e.from) && !out.has(e.to));
    if (nodes.some(n => out.has(n.parent))) continue;
    const p = problems({v: 1, nodes, edges, log: [], office: {open: null, sessions: []}}), bad = p.filter(x => x.ids.length);
    if (bad.length) { for (const x of bad) for (const i of x.ids) skip(i, x.m.replace(`「${name(i)}」：`, '').replace(`${i}：`, '')); continue; }
    if (p.length) throw new Error(skipped.length ? `${p[0].m}（読めない行：${skipped[0].title}、${skipped[0].why}）` : p[0].m); break;
  }
  const s = {v: 1, nodes, edges, log: [], office: {open: null, sessions: []}, skipped}; evaluate(s); return s;
}
