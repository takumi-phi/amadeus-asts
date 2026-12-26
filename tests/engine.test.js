import test from 'node:test'; import assert from 'node:assert/strict';
import * as E from '../js/engine.js'; import {sample} from '../js/sample.js';
const DAY = '2026-12-26T03:00:00.000Z', NIGHT = '2026-12-26T15:00:00.000Z'; // 12:00 と 00:00 JST
const T = (id, x = {}) => ({id, type: 'task', parent: 'p', dept: 'dev', title: id, status: 'Approved', owner: 'Okabe', kind: 'design', touches: [], attempts: 0, rejects: 0, join: 'all', ...x});
const D = (id, x = {}) => ({id, type: 'decision', parent: 'p', dept: 'dev', title: id, status: 'Approved', options: [{id: 'a', label: 'A'}, {id: 'b', label: 'B'}], chosen: null, join: 'all', ...x});
const base = (nodes = [], edges = [], plan = 'Approved') => ({v: 1, nodes: [{id: 'root', type: 'principle', title: '理念', status: 'Approved'}, {id: 's', type: 'strategy', parent: 'root', dept: 'dev', title: 's', status: 'Approved'}, {id: 'p', type: 'plan', parent: 's', dept: 'dev', title: 'p', status: plan}, ...nodes], edges, log: [], office: {open: null, sessions: []}});
const office = s => E.startOffice(s, DAY), st = (s, id) => E.nodeOf(s, id).status, gate = (s, id) => E.evaluate(s).get(id).gate;
const tr = (s, id, to, actor, now = DAY) => E.transition(s, id, to, {actor, now});

test('見本は検査を通る', () => assert.deepEqual(E.validate(sample(DAY)), []));
test('前提が終わるまで始められず、終われば開く', () => {
  const s = base([T('a'), T('b')], [{from: 'a', to: 'b'}]); assert.equal(gate(s, 'b'), 'wait'); assert.deepEqual(E.evaluate(s).get('b').waitingFor, ['a']);
  s.nodes.find(n => n.id === 'a').status = 'Accepted'; assert.equal(gate(s, 'b'), 'wait', '最終承認前は完了に数えない');
  s.nodes.find(n => n.id === 'a').status = 'Done'; assert.equal(gate(s, 'b'), 'open');
});
test('分岐：選んだ側だけ開き、もう一方とその先は閉じる', () => {
  let s = office(base([D('d'), T('x'), T('y'), T('y2'), T('m', {join: 'any'}), T('all')], [{from: 'd', to: 'x', when: 'a'}, {from: 'd', to: 'y', when: 'b'}, {from: 'y', to: 'y2'}, {from: 'x', to: 'm'}, {from: 'y', to: 'm'}, {from: 'x', to: 'all'}, {from: 'y', to: 'all'}]));
  s = E.decide(s, 'd', 'a', {now: DAY});
  assert.deepEqual(['x', 'y', 'y2', 'm', 'all'].map(i => gate(s, i)), ['open', 'dead', 'dead', 'wait', 'dead']);
});
test('計画の前提は、その下の業務にも効く', () => {
  const s = base([T('a'), {id: 'p2', type: 'plan', parent: 's', dept: 'dev', title: 'p2', status: 'Approved'}, T('b', {parent: 'p2'})], [{from: 'p', to: 'p2'}]); assert.equal(gate(s, 'b'), 'wait'); assert.deepEqual(E.evaluate(s).get('b').waitingFor, ['p']);
});
test('循環を断る。親の完了を子が待つ形も断る', () => {
  assert.throws(() => E.link(base([T('a'), T('b')], [{from: 'a', to: 'b'}]), 'b', 'a', '', {now: DAY}), /一周/);
  assert.throws(() => E.link(base([T('a')]), 'p', 'a', '', {now: DAY}), /一周/);
});
test('自動で進められるのは、承認済み計画の下の文書業務だけ', () => {
  const ok = (x, plan, now = DAY) => E.authority(base([T('a', x)], [], plan), 'a', {now}).ok;
  assert.equal(ok({}), true); assert.equal(ok({}, 'Proposed'), false);
  for (const kind of ['implement', 'test']) assert.equal(ok({kind}), false);
  for (const t of Object.keys(E.TOUCHES)) assert.equal(ok({touches: [t]}), false, t);
  assert.equal(ok({approvalNeeded: true}), false); assert.equal(ok({owner: 'Takumi'}), false); assert.equal(ok({attempts: 3}), false); assert.equal(ok({status: 'Proposed'}), false);
});
test('夜間は動かさない。境目は22:00と07:00', () => {
  const at = t => E.isQuiet(`2026-12-26T${t}:00+09:00`); assert.deepEqual(['21:59', '22:00', '06:59', '07:00'].map(at), [false, true, true, false]);
  assert.throws(() => tr(base([T('a')]), 'a', 'InProgress', 'Okabe', NIGHT), /22:00/);
});
test('班は承認・最終承認・取りやめができない', () => {
  assert.throws(() => tr(base([T('a', {status: 'Accepted', touches: ['code']})]), 'a', 'Done', 'Kurisu')); assert.throws(() => tr(base([T('a')]), 'a', 'Cancelled', 'Okabe'));
  assert.throws(() => tr(base([T('a', {status: 'Blocked'})]), 'a', 'Approved', 'Okabe')); assert.throws(() => tr(base([], [], 'Proposed'), 'p', 'Approved', 'Okabe'));
  assert.throws(() => tr(base([T('a', {status: 'InReview', touches: ['publish']})]), 'a', 'Done', 'Kurisu'), /最終承認/);
});
test('班の自動承認は文書業務だけ、1日3件まで', () => {
  let s = base([1, 2, 3, 4].map(i => T('a' + i, {status: 'Proposed'}))); for (const i of [1, 2, 3]) s = tr(s, 'a' + i, 'Approved', 'Okabe');
  assert.match(E.nodeOf(s, 'a1').approvedBy, /^自動承認/); assert.doesNotMatch(E.nodeOf(s, 'a1').approvedBy, /拓未/);
  assert.throws(() => tr(s, 'a4', 'Approved', 'Okabe'), /1日3件/); assert.equal(st(tr(s, 'a4', 'Approved', 'Okabe', '2026-12-27T03:00:00.000Z'), 'a4'), 'Approved');
  assert.throws(() => tr(base([T('a', {status: 'Proposed', kind: 'implement'})]), 'a', 'Approved', 'Okabe'), /対象外/);
});
test('拓未の決裁は Office Time の中だけ', () => {
  const s = base([T('a', {status: 'Proposed'}), D('d')]); assert.throws(() => tr(s, 'a', 'Approved', 'Takumi'), /Office Time/); assert.throws(() => E.decide(s, 'd', 'a', {now: DAY}), /Office Time/);
  assert.equal(st(tr(office(s), 'a', 'Approved', 'Takumi'), 'a'), 'Approved');
});
test('自分の班の成果は自分でレビューできない。2回目の差し戻しは停止', () => {
  let s = tr(tr(base([T('a')]), 'a', 'InProgress', 'Okabe'), 'a', 'InReview', 'Okabe'); assert.throws(() => tr(s, 'a', 'Done', 'Okabe'), /自分の班/);
  s = tr(s, 'a', 'Rejected', 'Kurisu'); assert.equal(st(s, 'a'), 'Rejected'); s = tr(tr(s, 'a', 'InProgress', 'Okabe'), 'a', 'InReview', 'Okabe'); assert.equal(st(tr(s, 'a', 'Rejected', 'Kurisu'), 'a'), 'Blocked');
});
test('勤務先の情報に触れる業務は、拓未の指示でも班に渡さず、キューにも載せない', () => {
  const s = office(base([T('a', {touches: ['workplace']})])); assert.throws(() => tr(s, 'a', 'InProgress', 'Takumi'), /勤務先/); assert.throws(() => E.toQueueRow(s, 'a'), /勤務先/);
});
test('承認した内容を変えると承認が外れる。優先度だけなら外れない', () => {
  const s = base([T('a'), T('b')]); assert.equal(st(E.editNode(s, 'a', {title: '別の仕事'}, {now: DAY}), 'a'), 'Proposed'); assert.equal(st(E.editNode(s, 'a', {prio: 1}, {now: DAY}), 'a'), 'Approved');
  assert.equal(st(E.link(s, 'b', 'a', '', {now: DAY}), 'a'), 'Proposed'); assert.throws(() => E.editNode(s, 'a', {status: 'Done'}, {now: DAY}));
  assert.throws(() => E.editNode(base([T('a', {status: 'InReview'})]), 'a', {title: 'x'}, {now: DAY}), /動き始めた/);
});
test('決定の取り消しは、その先が動く前だけ', () => {
  let s = E.decide(office(base([D('d'), T('x')], [{from: 'd', to: 'x', when: 'a'}])), 'd', 'a', {now: DAY}); assert.equal(E.nodeOf(E.undecide(s, 'd', {now: DAY}), 'd').chosen, null);
  s = tr(s, 'x', 'InProgress', 'Okabe'); assert.throws(() => E.undecide(s, 'd', {now: DAY}), /動いている/);
});
test('議題は3件まで。残りの件数を隠さない。期限が先', () => {
  const s = base([1, 2, 3, 4].map(i => D('d' + i, i === 4 ? {due: '2026-12-26'} : {}))), a = E.agenda(s, DAY); assert.equal(a.top.length, 3); assert.equal(a.rest.length, 1); assert.equal(a.top[0].id, 'd4');
});
test('完了にできるのは、残りがないときだけ', () => {
  const s = office(base([T('a')])); assert.throws(() => tr(s, 'p', 'Done', 'Takumi'), /残って/); assert.equal(st(tr(office(base([T('a', {status: 'Done'})])), 'p', 'Done', 'Takumi'), 'p'), 'Done');
});
test('元の state を書き換えない', () => { const s = base([T('a')]), b = JSON.stringify(s); tr(s, 'a', 'InProgress', 'Okabe'); E.simulate(s, {from: DAY}); assert.equal(JSON.stringify(s), b); });
test('試走：夜は動かず、承認の要る業務は最終承認待ちで止まる', () => {
  const s = sample(DAY), r = E.simulate(s, {from: DAY}); assert.ok(r.events.length > 0); assert.ok(r.events.every(e => !E.isQuiet(e.at)));
  for (const e of r.events) { const n = E.nodeOf(s, e.id); assert.ok(E.AUTO_KINDS.includes(n.kind) && !n.touches.length, e.id); }
  assert.equal(E.nodeOf(r.end, 'd13').status, 'Approved'); assert.equal(E.nodeOf(r.end, 'r12').chosen, null, '判断を代わりにしない');
  const n = E.simulate(s, {from: DAY, night: true}); assert.equal(n.ticks, 16); assert.equal(r.ticks, 10);
});
test('キューの行：前提がそろった承認済みの業務だけ。列名は既存DBのまま', () => {
  const s = base([T('a'), T('b')], [{from: 'a', to: 'b'}]); assert.deepEqual(Object.keys(E.toQueueRow(s, 'a')).sort(), ['ApprovalNeeded', 'ApprovedBy', 'Attempts', 'Budget', 'Kind', 'Owner', 'Scope', 'SourceRef', 'Status', 'TaskID']); assert.throws(() => E.toQueueRow(s, 'b'), /前提/);
});
test('壊れたデータや別のデータを断る', () => {
  for (const x of [null, {}, {v: 1}, {...base(), v: 2}]) assert.ok(E.validate(x).length); assert.ok(E.validate(base([T('a', {status: 'constructor'})])).length); assert.ok(E.validate(base([T('a')], [{from: 'a', to: 'zz'}])).length); assert.ok(E.validate(base([T('a', {parent: 's'})])).length);
});
test('配置：前提は必ず後続より左。重なりなし', () => {
  const s = sample(DAY), {pos} = E.layout(s); for (const e of s.edges) assert.ok(pos.get(e.from).col < pos.get(e.to).col); assert.equal(new Set([...pos.values()].map(p => p.col + ',' + p.y)).size, s.nodes.length);
});

test('開始日までは、本人の指示でも班の巡回でも始まらない。承認は先にできる', () => {
  const s = base([T('a', {start: '2026-12-28'}), T('b')], [{from: 'a', to: 'b'}]), at = d => `2026-12-${d}T03:00:00.000Z`, ph = d => E.phase(s, E.nodeOf(s, 'a'), E.evaluate(s, at(d)));
  assert.equal(ph(27), 'later'); assert.equal(ph(28), 'auto'); assert.equal(E.evaluate(s).get('a').gate, 'wait', '時刻が分からなければ始めない');
  assert.throws(() => tr(E.startOffice(s, at(27)), 'a', 'InProgress', 'Takumi', at(27)), /開始日/); assert.throws(() => tr(s, 'a', 'InProgress', 'Okabe', at(27)), /開始日/); assert.throws(() => E.toQueueRow(s, 'a', {now: at(27)}), /開始日/); assert.ok(E.toQueueRow(s, 'a', {now: at(28)}));
  assert.equal(E.simulate(s, {from: at(26)}).events.length, 0); assert.ok(E.simulate(s, {from: at(28)}).events.length > 0);
  const p = base([T('a', {status: 'Proposed', start: '2026-12-28'})]); assert.equal(st(tr(p, 'a', 'Approved', 'Okabe', at(27)), 'a'), 'Approved'); assert.equal(E.agenda(p, at(27)).top.length, 0);
});
test('計画の開始日は下の項目にも効く。早めると承認が外れる。期限より後は断る', () => {
  const s = base([T('a')]); E.nodeOf(s, 'p').start = '2026-12-28'; assert.equal(E.phase(s, E.nodeOf(s, 'a'), E.evaluate(s, DAY)), 'later');
  const x = base([T('a', {start: '2026-12-28'})]); assert.equal(st(E.editNode(x, 'a', {start: undefined}, {now: DAY}), 'a'), 'Proposed'); assert.throws(() => E.editNode(x, 'a', {due: '2026-12-27'}, {now: DAY}), /期限より後/);
});

test('理念は複数あってよい。番号の若いものが先頭で、一つもなければ止める', () => {
  const s = base(); s.nodes[0].id = 'ASTS-2'; s.nodes[1].parent = 'ASTS-2'; s.nodes.unshift({id: 'ASTS-10', type: 'principle', title: '作動の原理', status: 'Approved'});
  assert.deepEqual(E.validate(s), []); assert.deepEqual(E.principles(s).map(n => n.id), ['ASTS-2', 'ASTS-10']);
  const l = E.layout(s); assert.notEqual(l.pos.get('ASTS-2').y, l.pos.get('ASTS-10').y); E.evaluate(s, '2026-12-26T00:00:00Z');
  s.nodes = s.nodes.filter(n => n.type !== 'principle'); assert.ok(E.validate(s).includes('理念がない'));
});
