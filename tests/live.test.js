// Notion の読み取りと Worker の試験。応答も鍵もすべて架空。
import test, {beforeEach} from 'node:test'; import assert from 'node:assert/strict';
import {toState} from '../js/notion.js'; import {agenda, evaluate, phase, nodeOf, simulate} from '../js/engine.js'; import {handle, REQUIRED} from '../worker/index.js'; import {resetCertCache} from '../worker/access.js';
const NOW = Date.parse('2026-12-26T03:00:00Z'), pid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`, rt = s => ({type: 'rich_text', rich_text: s ? [{plain_text: s}] : []}), sel = s => ({type: 'select', select: s ? {name: s} : null}), rel = a => ({type: 'relation', relation: a.map(n => ({id: pid(n)})), has_more: false});
const row = (n, Type, x = {}) => ({id: pid(n), properties: {Title: {type: 'title', title: [{plain_text: x.Title || '項目' + n}]}, ItemID: {type: 'unique_id', unique_id: {prefix: 'ASTS', number: n}}, Type: sel(Type), Dept: sel(Type === 'principle' ? '' : 'work'), Status: sel(x.Status || 'Approved'), Owner: sel(x.Owner), Kind: sel(x.Kind), Touches: {type: 'multi_select', multi_select: (x.Touches || []).map(name => ({name}))}, ApprovalNeeded: {type: 'checkbox', checkbox: false}, Join: sel(x.Join), When: rt(x.When), Options: rt(x.Options), Recommend: rt(''), Chosen: rt(x.Chosen), DoneWhen: rt(''), Note: rt(''), Priority: {type: 'number', number: null}, Due: {type: 'date', date: null}, Start: {type: 'date', date: x.Start ? {start: x.Start} : null}, GainHours: {type: 'number', number: null}, SelfHours: {type: 'number', number: null}, ApprovedBy: rt(''), Source: {type: 'url', url: null}, QueueTask: rel(x.Queue || []), Parent: rel(x.Parent || []), Requires: rel(x.Requires || [])}});
const T = {Owner: 'Okabe', Kind: 'report', Parent: [3]};
// 実際に登録した計画と同じ形
const flow = (o = {}) => [row(1, 'principle'), row(2, 'strategy', {Parent: [1], Status: o.up || 'Approved'}), row(3, 'plan', {Parent: [2], Status: o.up || 'Approved'}), row(4, 'task', {...T, ...o.t4}), row(5, 'decision', {Parent: [3], Requires: [4], Options: 'a=ST\nb=SA\nc=受けない', Chosen: o.chosen}), row(6, 'task', {...T, Requires: [5], When: o.when || 'ASTS-5=a'}), row(7, 'task', {...T, Requires: [5], When: 'ASTS-5=b'}), row(8, 'task', {...T, Requires: [6, 7], Join: 'any'})];
const ph = (s, n) => phase(s, nodeOf(s, 'ASTS-' + n));

test('提案中のあいだは、承認の議題だけが出て業務は動かない', () => { const s = toState(flow({up: 'Proposed', t4: {Status: 'Proposed'}})); assert.deepEqual(agenda(s, new Date(NOW).toISOString()).top.map(i => i.id), ['ASTS-2']); assert.equal(ph(s, 4), 'wait'); });
test('班が承認できる文書業務は、拓未の議題に出さない。公開に触れるものは出す', () => {
  const at = new Date(NOW).toISOString(), s = toState(flow({t4: {Status: 'Proposed'}})); assert.equal(ph(s, 4), 'team'); assert.equal(agenda(s, at).top.length, 0);
  assert.deepEqual(agenda(toState(flow({t4: {Status: 'Proposed', Touches: ['publish']}})), at).top.map(i => i.id), ['ASTS-4']);
  const r = simulate(s, {from: at}); assert.equal(nodeOf(r.end, 'ASTS-4').status, 'Done'); assert.deepEqual(r.agenda.top.map(i => i.id), ['ASTS-5']);
});
test('Notion の開始日を読み、その日まで始めない', () => {
  const s = toState(flow({t4: {Start: '2027-12-01'}})), n = nodeOf(s, 'ASTS-4'); assert.equal(phase(s, n, evaluate(s, '2027-11-30T14:59:00Z')), 'later'); assert.equal(phase(s, n, evaluate(s, '2027-11-30T15:00:00Z')), 'auto');
});
test('分岐の条件を読む', () => { const s = toState(flow({t4: {Status: 'Done'}, chosen: 'b'})); assert.deepEqual([6, 7, 8].map(n => ph(s, n)), ['dead', 'auto', 'wait']); });
test('キューに載せた業務は、キューの状態を正とする。読めなければ止める', () => {
  const p = flow({t4: {Queue: [90]}}); assert.equal(ph(toState(p, new Map([[pid(90).replaceAll('-', ''), {status: 'InReview', attempts: 1}]])), 4), 'review'); assert.throws(() => toState(p), /キューの状態/);
});
test('書き方の誤りを黙って通さない', () => {
  assert.throws(() => toState(flow({when: 'ASTS-5'})), /書き方/); assert.throws(() => toState(flow({when: 'ASTS-4=a'})), /前提に入っていない/); assert.throws(() => toState(flow({when: 'ASTS-5=z'})), /選択肢がない/); assert.throws(() => toState(flow({chosen: 'z'})), /選択肢にない/); assert.throws(() => toState(flow().slice(0, 3).concat(flow().slice(4))), /つながる先/);
  const p = flow(); delete p[3].properties.Owner; assert.throws(() => toState(p), /列「Owner」/); const q = flow(); q[7].properties.Requires.has_more = true; assert.throws(() => toState(q), /多すぎ/);
});

const TEAM = 'example.cloudflareaccess.com', alg = {name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256'}, good = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']), bad = await crypto.subtle.generateKey(alg, true, ['sign', 'verify']), jwk = {...await crypto.subtle.exportKey('jwk', good.publicKey), kid: 'k'};
const b = x => Buffer.from(x).toString('base64url'), jwt = async (c = {}, key = good) => { const h = b(JSON.stringify({alg: 'RS256', kid: 'k'})) + '.' + b(JSON.stringify({aud: ['aud'], iss: 'https://' + TEAM, email: 'owner@example.com', exp: NOW / 1000 + 600, ...c})); return h + '.' + b(await crypto.subtle.sign(alg.name, key.privateKey, new TextEncoder().encode(h))); };
const env = x => ({NOTION_TOKEN: 'fictional-token', NOTION_ITEMS_ID: 'items', ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: 'aud', ALLOWED_EMAIL: 'owner@example.com', ASSETS: {fetch: async () => new Response('asset')}, ...x});
const net = (calls, notion) => async (u, i = {}) => { calls.push([i.method || 'GET', String(u)]); return String(u).includes('/access/certs') ? Response.json({keys: [jwk]}) : notion(String(u), i); };
const call = async (path, {token, e = env(), notion = () => Response.json({results: flow(), has_more: false}), method = 'GET', calls = []} = {}) => { const r = await handle(new Request('https://x.example' + path, {method, headers: token ? {'Cf-Access-Jwt-Assertion': token} : {}}), e, {fetchImpl: net(calls, notion), now: NOW}); return {status: r.status, body: await r.text(), h: r.headers, calls}; };
beforeEach(resetCertCache);
test('設定が一つでも欠ければ 503', async () => { for (const k of REQUIRED) assert.equal((await call('/', {token: await jwt(), e: env({[k]: ''})})).status, 503); });
test('本人以外には画面もデータも返さず、Notion も読まない', async () => {
  for (const token of [null, 'a.b.c', await jwt({}, bad), await jwt({email: 'other@example.com'}), await jwt({aud: ['ams']}), await jwt({exp: 1}), await jwt({iss: 'https://evil.example'})]) for (const p of ['/', '/api/state', '/js/config.js']) { const r = await call(p, {token}); assert.equal(r.status, 403); assert.ok(!r.calls.some(c => c[1].includes('notion'))); }
});
test('本人には流れを返す。端末に残させない。Notion へは照会だけ', async () => {
  const r = await call('/api/state', {token: await jwt()}), o = JSON.parse(r.body); assert.equal(o.ok, true); assert.equal(o.state.nodes.length, 8); assert.equal(r.h.get('cache-control'), 'no-store'); assert.ok(r.calls.filter(c => c[1].includes('notion')).every(c => c[0] === 'POST' && c[1].endsWith('/query'))); assert.ok(!r.body.includes('fictional-token'));
  assert.match((await call('/js/config.js', {token: await jwt()})).body, /'live'/); assert.equal((await call('/api/state', {token: await jwt(), method: 'POST'})).status, 405); assert.equal((await call('/api/x', {token: await jwt()})).status, 404);
});
test('複数ページを最後まで読む。読み切れなければ途中の流れを返さない', async () => {
  let n = 0; const r = await call('/api/state', {token: await jwt(), notion: () => Response.json(n++ ? {results: flow().slice(4), has_more: false} : {results: flow().slice(0, 4), has_more: true, next_cursor: 'c'})}); assert.equal(JSON.parse(r.body).state.nodes.length, 8);
  const x = await call('/api/state', {token: await jwt(), notion: () => Response.json({results: [], has_more: true, next_cursor: 'c'})}); assert.equal(x.status, 502); assert.equal(JSON.parse(x.body).state, undefined);
});
test('Notion の失敗は理由だけを返す', async () => { for (const s of [400, 401, 403, 404, 429, 500]) { const r = await call('/api/state', {token: await jwt(), notion: () => new Response('secret detail', {status: s})}); assert.equal(r.status, 502); assert.ok(!r.body.includes('secret detail')); if (s < 429) assert.ok(JSON.parse(r.body).error.includes(`（${s}）`)); } });
