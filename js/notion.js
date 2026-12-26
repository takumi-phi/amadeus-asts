// Notion の「AStS項目」の行を、engine.js が読む形にそろえる純粋関数。通信はしない。
// 読み違いを黙って通さない。おかしな行があれば理由つきの Error にする。
import {validate, evaluate, STATUS} from './engine.js';
const text = a => (a || []).map(t => t.plain_text || '').join('');
const val = p => { switch (p?.type) { case 'title': return text(p.title); case 'rich_text': return text(p.rich_text); case 'select': return p.select?.name || ''; case 'multi_select': return p.multi_select.map(o => o.name); case 'number': return p.number ?? undefined; case 'checkbox': return p.checkbox; case 'url': return p.url || ''; case 'date': return p.date?.start?.slice(0, 10) || ''; case 'unique_id': return p.unique_id ? `${p.unique_id.prefix || 'ASTS'}-${p.unique_id.number}` : '';
  case 'relation': if (p.has_more) throw new Error('つながりが多すぎて、すべては読めなかった'); return p.relation.map(r => r.id.replaceAll('-', '')); default: return undefined; } };
const pairs = (s, what, title) => s.split('\n').map(x => x.trim()).filter(Boolean).map(l => { const m = /^([\w-]+)\s*[=＝]\s*(.+)$/.exec(l); if (!m) throw new Error(`「${title}」：${what}の書き方が正しくない（${l}）`); return [m[1], m[2].trim()]; });

// queue：班間タスクキューの行。ページ番号（ハイフンなし）→ {status, attempts}
export function toState(pages, queue = new Map()) {
  const rows = pages.map(p => ({key: p.id.replaceAll('-', ''), g: k => { if (!(k in p.properties)) throw new Error(`列「${k}」がない`); return val(p.properties[k]); }}));
  const id = new Map(rows.map(r => [r.key, r.g('ItemID')])), edges = [], find = (k, t) => id.get(k) || (() => { throw new Error(`「${t}」：つながる先の行が読めない`); })();
  const nodes = rows.map(({key, g}) => {
    const title = g('Title').trim(), type = g('Type'), me = id.get(key), parent = g('Parent'), q = g('QueueTask'), when = new Map(pairs(g('When'), '条件', title || me));
    if (parent.length > 1) throw new Error(`「${title}」：上位の項目は一つだけにする`);
    if (q.length > 1) throw new Error(`「${title}」：キューの行は一つだけにする`);
    const reqs = g('Requires').map(k => find(k, title));
    for (const w of when.keys()) if (!reqs.includes(w)) throw new Error(`「${title}」：条件の ${w} が前提に入っていない`);
    for (const from of reqs) edges.push({from, to: me, ...(when.has(from) ? {when: when.get(from)} : {})});
    const n = {id: me, type, title, status: g('Status'), note: g('Note'), prio: g('Priority') || 2, join: g('Join') || 'all', approvedBy: g('ApprovedBy'), source: g('Source'), due: g('Due') || undefined, start: g('Start') || undefined, ...(g('Dept') ? {dept: g('Dept')} : {}), ...(parent.length ? {parent: find(parent[0], title)} : {})};
    if (type === 'plan') Object.assign(n, {gain: g('GainHours'), self: g('SelfHours')});
    if (type === 'task') {
      Object.assign(n, {owner: g('Owner'), kind: g('Kind'), touches: g('Touches'), approvalNeeded: g('ApprovalNeeded'), done: g('DoneWhen'), attempts: 0, rejects: 0});
      if (q.length) { const t = queue.get(q[0]); if (!t || !Object.hasOwn(STATUS, t.status)) throw new Error(`「${title}」：キューの状態が読めない`); Object.assign(n, {status: t.status, attempts: t.attempts || 0, queued: true}); }
    }
    if (type === 'decision') { const chosen = g('Chosen').trim(); Object.assign(n, {options: pairs(g('Options'), '選択肢', title).map(([id, label]) => ({id, label})), chosen: chosen || null, recommend: g('Recommend').trim() || undefined, ...(chosen ? {status: 'Done'} : {})}); if (!chosen && n.status === 'Done') throw new Error(`「${title}」：完了なのに選択が書かれていない`); }
    return n;
  });
  const s = {v: 1, nodes, edges, log: [], office: {open: null, sessions: []}}, e = validate(s); if (e.length) throw new Error(e[0]);
  evaluate(s); return s;
}
