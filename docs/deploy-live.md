# 読み取り専用版の設定（Cloudflare Workers＋Access）

このリポジトリは公開なので、秘密と個人の値（トークン、メール、Notion の番号）は Cloudflare の設定画面にだけ入れる。

| 名前 | 種類 | 中身 |
| --- | --- | --- |
| `NOTION_TOKEN` | シークレット | 読み取りだけの内部連携のトークン |
| `NOTION_ITEMS_ID` | テキスト | 「AStS項目」のデータソース番号（`collection://` の後ろ） |
| `ACCESS_TEAM_DOMAIN` | テキスト | `<チーム名>.cloudflareaccess.com`（AMSと同じ） |
| `ACCESS_AUD` | テキスト | AStS 用の Access アプリの AUD タグ（AMSとは別の値） |
| `ALLOWED_EMAIL` | テキスト | 通してよいメールアドレス1つ |

1. Notion で、読み取りだけの内部連携「AStS 読み取り」を作り、「AStS項目」だけに共有する。業務をキューに載せ始めたら「班間タスクキュー」にも共有する。
2. Cloudflare の Workers で、このリポジトリを取り込む。設定が空のあいだは 503 になる。
3. workers.dev の URL に Access を有効にし、許可は本人のメールだけにする。
4. 上の値を入れて配信し直す。
5. 確認：ログインして Notion と同じ項目が並ぶ。プライベートタブではログイン画面で止まる。
