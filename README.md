# AStS｜Amadeus Strategy System

理念から戦略・計画・業務までを、前提と分岐を持つ流れとして管理する。このリポジトリの公開版は**架空の見本**で動く。実データは、本人認証付きの別の配信先が Notion から**読むだけ**で、リポジトリには入らない（[設定手順](docs/deploy-live.md)、2026-12-26から配信）。

| 画面 | できること |
| --- | --- |
| FLOW | 四部門の流れを図と一覧で見る。項目と前提の追加・編集・削除 |
| OFFICE | Office Time に、判断・承認・再開・着手指示をまとめて決める。上から最大3件を大きく出す |
| AUTO | 席を外したあとの24時間を試走し、何が進み、どこで止まるかを見る |
| LOG | 決定とその理由の記録、控えの書き出しと復元 |

## 動かす

```sh
python3 -m http.server   # http://localhost:8000
npm install && npx playwright install chromium   # 初回のみ
npm test
```

設計の理由と未決事項は [docs/design.md](docs/design.md)。
Claude の Artifact に載せるときは、`index.html` の CSP の行を外す。
