# 読み取り専用版の設定（Cloudflare Workers＋Access）

このリポジトリは公開なので、秘密と個人の値（トークン、メール、Notion の番号）は Cloudflare の設定画面にだけ入れる。

| 名前 | 種類 | 中身 |
| --- | --- | --- |
| `NOTION_TOKEN` | シークレット | 読み取りだけの内部連携のトークン |
| `NOTION_ITEMS_ID` | テキスト | 「AStS項目」のデータソース番号（`collection://` の後ろ） |
| `ACCESS_TEAM_DOMAIN` | テキスト | `<チーム名>.cloudflareaccess.com`（AMSと同じ） |
| `ACCESS_AUD` | テキスト | AStS 用の Access アプリの AUD タグ（AMSとは別の値） |
| `ALLOWED_EMAIL` | テキスト | 通してよいメールアドレス1つ |

1. Notion の「開発者向けの接続」で、内部連携「AStS 読み取り」を作る。機能は「コンテンツを読み取る」だけ、ユーザー機能は「ユーザー情報なし」にする。
2. 同じ連携のコンテンツへのアクセスで、「AStS項目」だけを選ぶ。業務をキューに載せ始めたら「班間タスクキュー」も足す。
3. Cloudflare の Workers & Pages で、このリポジトリを取り込む。Project name は `amadeus-asts` のまま、Preview builds はオフ。開くと `AStS: not configured`（503）になる。
4. Worker の **Domains** で Preview のスイッチを切り、Production の **Enable Access** を押す（**Security** タブからも有効にできる）。許可は本人のメールだけにする。
5. **Settings** → Runtime variables and secrets の Production に上の値を入れ、Deploy を押す。
6. 確認：ログインして Notion と同じ項目が並ぶ。プライベートタブではログイン画面で止まる。

画面の名前は 2026-12-26 時点。

| 表示 | 直すところ |
| --- | --- |
| `AStS: not configured` | 値が足りないか、名前が違う |
| `Forbidden (…)` | `ACCESS_TEAM_DOMAIN`・`ACCESS_AUD`・`ALLOWED_EMAIL` のどれかが違う |
| （401） | `NOTION_TOKEN` を入れ直す |
| （403） | 連携に「コンテンツを読み取る」がない |
| （404） | 連携に「AStS項目」が付いていないか、`NOTION_ITEMS_ID` が違う（ページのURLの番号とは別） |
