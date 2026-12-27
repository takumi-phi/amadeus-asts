# AStS 開発メモ（エージェント向け）

- 判定の正本は `js/engine.js`。画面は判定を持たない。規則を変えるときは、先に `tests/engine.test.js` に例を足す。
- 権限の規則は Notion「自律型研究開発システム」第5・8・10節の写し。ここだけで緩めない。先に原典で拓未が決裁する。
- 状態名・担当名・種別は「班間タスクキュー」DBの選択肢と同じ綴りにする。
- 試走（`simulate`）は複製の上だけで動かす。結果を保存データに書かない。
- `css/style.css` は Amadeus の複製で、ここだけで変えない（全アプリをそろえて変える）。固有の分は `css/asts.css`。
- 公開リポジトリに実データ・個人情報・勤務先の情報を入れない。見本は架空。
- ビルドなし・外部ライブラリなし（数式の KaTeX を除く）（試験の Playwright を除く）。変更したら `npm test`。
- 保存キー `amadeus-asts.v1` と項目の id は変えない。形を変えるなら移行を書く。
- `worker/access.js` は amadeus-ams の複製。直すときは両方を直す。
- Notion の列を変えたら `js/notion.js` と `tests/live.test.js` を同時に直す。
- 画面の明るさは `js/theme.js`（全アプリで同じファイル）が `<html data-tone>` に入れる。明るい表示の色は `css/style.css` の末尾の `:root[data-tone=light]` に集める。色を直に書かず、`var(--名前,暗い表示の色)` で書く。直すときは全アプリをそろえる。
- 時計・ニキシー管の数字・世界線は `js/nixie.js` と `css/nixie.css`（全アプリで同じファイル）。直すときは全アプリをそろえる。
- 文章の中の数式は `js/math.js`・`css/math.css`・`js/katex.min.js`（全アプリで同じファイル）。KaTeX は数式の表示だけに使う外部ライブラリの例外（2026-12-27 拓未の依頼）。保存は LaTeX のまま。MathML で出し、CSP を変えない。数式を書ける欄は `<html data-math>` に挙げる。直すときは全アプリをそろえる。
