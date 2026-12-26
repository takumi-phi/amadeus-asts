// 架空の見本。実在の案件・予定・勤務先とは関係ない。公開リポジトリなので実データは入れない。
import {jstDate} from './engine.js';
export function sample(now = new Date().toISOString()) {
  const day = d => jstDate(new Date(new Date(now).getTime() + d * 864e5).toISOString()), ok = '拓未（見本）';
  const top = (id, type, parent, dept, title, status, x = {}) => ({id, type, parent, dept, title, status, prio: 2, note: '', join: 'all', ...(status === 'Approved' ? {approvedBy: ok} : {}), ...x});
  const task = (id, parent, dept, title, owner, kind, status, x = {}) => top(id, 'task', parent, dept, title, status, {owner, kind, touches: [], attempts: 0, rejects: 0, ...x});
  const pick = (id, parent, dept, title, options, x = {}) => top(id, 'decision', parent, dept, title, 'Approved', {options: options.map((label, i) => ({id: 'abc'[i], label})), chosen: null, ...x});
  const nodes = [
    {id: 'root', type: 'principle', title: '貴族的生の実現', status: 'Approved', note: '人間の知的活動を拡張し、自由な探究のための時間を創出する。', prio: 1},

    top('r', 'strategy', 'root', 'research', '読むから書くへ移る', 'Approved'),
    top('r1', 'plan', 'r', 'research', '発表原稿を仕上げる', 'Approved', {self: 12}),
    task('r11', 'r1', 'research', '先行研究の論点を表にする', 'Okabe', 'report', 'Approved', {done: '論点ごとに肯定・反論・出典がそろう'}),
    pick('r12', 'r1', 'research', '原稿の軸をどちらに置くか', ['概念史から入る', '現代の事例から入る'], {recommend: 'b', note: '見本の推奨：聞き手が専門外を含むため事例から。', due: day(0)}),
    task('r13', 'r1', 'research', '概念史の年表を下書きする', 'Kurisu', 'design', 'Approved', {done: '年代・人物・概念の3列が埋まる'}),
    task('r14', 'r1', 'research', '事例を3つ選び比較する', 'Kurisu', 'design', 'Approved', {done: '3事例を同じ4項目で比べる'}),
    task('r15', 'r1', 'research', '本文を書く', 'Takumi', 'design', 'Approved', {join: 'any', prio: 1}),
    task('r16', 'r1', 'research', '論証の穴を洗い出す', 'Okabe', 'review', 'Approved', {done: '反論を重い順に3つ挙げる'}),

    top('d', 'strategy', 'root', 'dev', '手作業を減らす道具をつくる', 'Approved'),
    top('d1', 'plan', 'd', 'dev', '文献整理の自動化', 'Approved', {gain: 3, self: 2}),
    task('d11', 'd1', 'dev', '要件と画面を設計する', 'Kurisu', 'design', 'Approved', {done: '入力・出力・失敗時の扱いが書いてある'}),
    task('d12', 'd1', 'dev', '設計を別の班が確かめる', 'Okabe', 'review', 'Approved', {done: '受入可か差し戻しを理由つきで出す'}),
    task('d13', 'd1', 'dev', '試作を実装する', 'Okabe', 'implement', 'Approved', {touches: ['code'], done: '架空データで試験が通る'}),
    task('d14', 'd1', 'dev', '公開版に反映する', 'Okabe', 'implement', 'Proposed', {touches: ['code', 'publish'], done: '公開版が開き、試験が通る'}),
    top('d2', 'plan', 'd', 'dev', '夜のあいだに進む仕組み', 'Proposed', {gain: 4, self: 3, note: '夜間の巡回は現行規則では禁止。許すかどうかを先に決める。'}),
    task('d21', 'd2', 'dev', '夜間稼働の上限と停止条件をまとめる', 'Kurisu', 'design', 'Approved', {done: '費用・回数・通知・停止の4点が決まる'}),
    pick('d22', 'd2', 'dev', '夜間の巡回を許すか', ['文書の業務だけ許す', '今は許さない'], {recommend: 'a'}),
    task('d23', 'd2', 'dev', '2週間の試行を評価する', 'Okabe', 'report', 'Approved', {done: '進んだ件数・差し戻し・費用を並べる'}),

    top('l', 'strategy', 'root', 'life', '体力の土台を保つ', 'Approved'),
    top('l1', 'plan', 'l', 'life', '睡眠と鍛錬の記録を一つにする', 'Approved', {gain: 1.5, self: 1}),
    task('l11', 'l1', 'life', '記録の重なりを洗い出す', 'Okabe', 'report', 'InReview', {attempts: 1, done: '同じ値を2か所に書く項目がすべて挙がる'}),
    pick('l12', 'l1', 'life', 'どの記録を残すか', ['睡眠と鍛錬だけ', '食事も含める'], {recommend: 'a'}),
    task('l13', 'l1', 'life', '新しい記録表を設計する', 'Kurisu', 'design', 'Approved', {done: '1日30秒以内で書ける'}),

    top('w', 'strategy', 'root', 'work', '職能を伸ばす', 'Approved'),
    top('w1', 'plan', 'w', 'work', '資格の学習計画', 'Approved', {self: 20}),
    task('w11', 'w1', 'work', '公開されている出題範囲をまとめる', 'Okabe', 'report', 'Done', {attempts: 1, done: '範囲と配点が表になる'}),
    task('w12', 'w1', 'work', '模擬問題を1回解く', 'Takumi', 'test', 'Approved', {due: day(2)}),
    task('w13', 'w1', 'work', '弱点から学習順を組む', 'Kurisu', 'design', 'Approved', {done: '週ごとの範囲が決まる'}),
  ];
  const E = (from, to, when) => ({from, to, ...(when ? {when} : {})});
  return {v: 1, sample: true, nodes, edges: [
    E('r11', 'r12'), E('r12', 'r13', 'a'), E('r12', 'r14', 'b'), E('r13', 'r15'), E('r14', 'r15'), E('r15', 'r16'),
    E('d11', 'd12'), E('d12', 'd13'), E('d13', 'd14'), E('d21', 'd22'), E('d22', 'd23', 'a'), E('l11', 'l12'), E('l12', 'l13'), E('w11', 'w12'), E('w12', 'w13'),
  ], log: [], office: {open: null, sessions: []}};
}
