# 音の庭

- このフォルダが共通版の管理対象。`apps/`の7アプリ、`public/`のランチャー、`server.mjs`を一緒に管理する。
- 現行GrainWeaverは`apps/grainweaver/index.html`のHarmony版。`sources/grainweaver/`は旧版の保管用で、ビルドして現行版を上書きしない。
- ユーザーが依頼した変更だけを行い、配色や音響挙動を勝手に変更しない。
- 個人の音源・録音・ブラウザ保存データ・APIキーは追加しない。`apps/bio-me/samples/`は既存プリセットの実行に必要な同梱素材で、出典は同フォルダの`SOURCE.txt`を参照する。
- `releases/`、`.runtime-cache/`、`node_modules/`、未使用の`vendor/`はGit管理対象外。
- `npm test`でアプリの配信を確認する。外部リポジトリへの公開・pushは別途ユーザーの依頼がある時だけ行う。
