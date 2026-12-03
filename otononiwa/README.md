# 音の庭 / 共通配布版

MacとWindowsで同じアプリを動かすための共通ソースです。アプリ本体の更新だけを共有し、音源・録音・プリセットを同期する機能はありません。

## Windowsで使う

1. Windows版ZIPをすべて展開する。
2. `Start-Otononiwa.cmd`をダブルクリックする。
3. 自動で開くブラウザからアプリを選ぶ。

起動中の黒いウィンドウは開いたままにしてください。閉じると終了します。Windows x64用のNode.jsを同梱しているため、PythonやNode.jsの別途インストールは不要です。Windows 10/11 x64が対象で、実機確認は未実施です。

WindowsのChatGPTでも、サーバー起動後に `http://127.0.0.1:8787/` を開けます。チャットで頼むだけでPC上のファイルを実行できるかどうかは、その環境のローカル操作機能によります。

## Macで使う

Mac用ZIPを展開し、`Start-Otononiwa.command`を開きます。Apple Silicon版とIntel版は別の配布ファイルです。初回の実行可否はmacOSのダウンロードしたファイルに対する保護設定によります。

## 更新の扱い

このフォルダは[eoumuse/eoumuse](https://github.com/eoumuse/eoumuse)の`otononiwa/`として管理します。アプリの編集用ファイルと実際に配信するファイルの両方を記録し、変更前の見た目・音・動作へ戻せるようにします。`git log --oneline -- otononiwa`で履歴、`git status`で未保存の変更を確認できます。

共有ブランチは`claude/ableton-slink-filter-m4l-3I4nL`です。ルートのGrainWeaver・M4Lとは別に、音の庭の7アプリをこのフォルダで管理します。Gitの同期対象はアプリ本体と同梱素材だけで、ユーザー音源・録音・ブラウザ保存データは同期しません。

配布用設定はリポジトリの`.github/workflows/otononiwa-release.yml`にあります。Actionsの`Publish Otononiwa update`を手動実行すると、Windows版とMac Apple Silicon版を同じバージョンのReleaseとして配布できます。更新ごとに`otononiwa/package.json`のバージョンを上げてください。タグは`otononiwa-v<version>`で、同じバージョンの上書き公開はしません。このブランチへのpushだけでは配布処理を実行しません。GitHubの手動実行メニューを使うには、このワークフローが既定ブランチにも登録されている必要があります。既定ブランチへのマージ・Releaseの作成は今回行っていません。

更新時は録音を保存して音の庭を終了し、新しいZIPを別のフォルダに展開して起動してください。旧フォルダを残せば、そのまま以前の版に戻せます。

ブラウザ内のプリセット保存はアプリによって異なります。既存Mac版からこの共通版への初回移行ではURLが変わるため、既存プリセットが自動で引き継がれるとは限りません。

## 開発と配布

- `public/`: 音の庭の画面と和音の輪
- `apps/`: 7つのアプリのブラウザ実行ファイル（bio + m(e)、Isoloopな、GrainWeaver、Granular Orbit、Star Looper、波間、loopな）
- `sources/grainweaver/`: 旧GrainWeaverの編集用ソース
- `npm test`: 共通サーバーと全アプリの配信確認
- `npm run pack:windows`: Windows x64版を作る
- `npm run pack:mac`: Mac Apple Silicon版を作る
- `node scripts/package.mjs darwin-x64`: Mac Intel版を作る

ランタイムはNode.js公式配布から取得してSHA-256を照合します。配布作成はmacOS/Linuxのzip・tarが必要です。7つのアプリは同じ8787番で配信するため、個別サーバーを起動しません。

音の庭のGrainWeaverは、`apps/grainweaver/index.html`に置いた`GrainWeaver_Harmony.zip`の単一HTML版を配信します。Harmony版を更新する場合は、更新版ZIPのHTMLと同梱の案内・ライセンス文書を反映してください。`sources/grainweaver`のビルドは旧版なので、Harmony版を上書きしないでください。他の6アプリは`apps/`が直接編集するソースです。

loopなは `/apps/loopna/` で開きます。指を離して確定する4層ループと、サイン波アルペジオのプリセットを同梱しています。外部サイトへのログインなしで使えます。描いたループ・音量・BPM・視点はブラウザのローカル保存、読み込んだ音源はIndexedDBで保存します。編集元の断片は `apps/loopna/app.fragment.html`、実行用の同梱ページは `apps/loopna/index.html` です。

他のチャットで作業する際も、この共通フォルダを作業対象に指定してください。元のプロジェクトフォルダの変更は自動では取り込まれません。個人音源・APIキー・録音は配布物に含めないでください。

bio + m(e) は、2026年11月29日に現行の波音版へ更新しました。波音サンプル、砂浜の合成音、HARMONY・SWELL、録音の聴き返しと保存、iPhone向けの画面調整を含みます。音の庭では従来どおり `/apps/bio-me/` から開けます。
