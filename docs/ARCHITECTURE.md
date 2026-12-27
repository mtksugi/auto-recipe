# アーキテクチャ

## 全体構成

```text
Cloudflare Access
  ↓
Cloudflare Worker
  ├─ Static Assets: web/
  ├─ Hono API: worker/
  ├─ Durable Object: ユーザー単位の保存直列化
  ├─ R2: ユーザー別レシピJSONと保存履歴
  └─ OpenAI Responses API
```

公開バックエンドはTypeScriptとし、Python Workersには依存しない。Pythonはローカルの一括変換や過去データの移行ツールに限定する。

## コンポーネント

### フロントエンド

`web/`のHTML、CSS、JavaScriptをCloudflare Workers Static Assetsで配信する。

小規模な個人用アプリであり、現時点ではフレームワークを導入しない。画面ロジックと純粋なドメインロジックは`web/js/`内で分離し、後者をVitestで検証する。

### Worker API

`worker/`にHonoを使ったAPIを置く。

- `POST /api/normalize`: URLまたはファイルをレシピJSONへ変換
- `POST /api/save`: 確認済みレシピをR2へ保存
- `DELETE /api/recipes/:id`: レシピ本体と保存履歴を完全削除
- `GET /data/recipes.json`: レシピ一覧を返す
- `GET /api/ingredients`: 食材リストと、未整理の表記の数を返す
- `POST /api/ingredients/organize`: 保存済みのレシピにある未整理の表記を、1回分だけ整理する
- `GET /api/step-amounts`: 手順の分量の印を付けていないレシピの数を返す
- `POST /api/step-amounts/convert`: 保存済みのレシピに、1回分だけ印を付ける
- `POST /api/step-amounts/check`: 変換前の控えと今の一覧を照らし合わせる

OpenAI APIキーはWorker Secretだけに保存し、ブラウザ、Git、R2には保存しない。

### レシピのスキーマ

`schemas/recipe.schema.json`に共通の定義を置き、`worker/recipe-schema.ts`が用途ごとに分ける。

- OpenAIへの出力指定: 共通の定義をそのまま使う。strictモードの制約により、すべての項目を必須にする
- 保存データの検証: 共通の定義に、保存データだけで認める任意の項目を加える

編集画面は、画面で扱わない項目も残したまま保存する。検証側は、どちらの定義にもない項目を拒否する。

### 引用元

引用元はタグにせず、レシピの`source`に持つ。取り込みでは、利用者が入力したURLとファイル名をWorkerがそのまま記録し、AIの出力で上書きさせない。`site`には、説明やキャッチコピーを除いた短い名前を入れる。サイト名はAIが読み取り、YouTubeのチャンネル名は動画のURLを使ってYouTubeのoEmbedから取得する。チャンネル名を取得できなくても取り込みは続ける。

利用者がYouTubeの引用元の名前を短く直していれば、次に取り込む動画にもその名前を使い、絞り込みで分かれないようにする。その利用者の保存済みのYouTubeのレシピから、説明やかっこ書きを除いたチャンネル名に含まれる2文字以上の名前を探し、最も長いものを選ぶ。長い名前のレシピが1件でも残っていれば、長い名前が選ばれる。別のチャンネルの名前に偶然含まれた場合や、除いた部分にしか名前がない場合は、保存前の確認画面で直す。

`tools/`で一括移行したレシピなど、`site`にドメインが入っているものもある。

### 食材の整理

レシピを保存すると、応答を返したあとで、そのレシピの材料名のうち未整理の表記だけをOpenAIで整理し、表記ごとに次の3つを食材リストへ加える。名前をそろえるため、整理済みの名前と区分の一覧も一緒に送る。出力の形は`schemas/ingredient-list.schema.json`、決め方は`prompts/ingredient_organizer.md`に置く。

- `name`: 同じ食材の表記ゆれをそろえた名前。「人参」は「にんじん」
- `filter_name`: 絞り込みのボタンにまとめる名前。「ペンネ」は「パスタ」
- `group`: ボタンを並べる区分

整理に失敗しても、レシピの保存は成功のままにする。未整理の表記は、そのレシピを次に保存したときか、一覧の「食材名を整理する」で整理し直す。整理済みの表記は上書きしない。そのため、誤った整理結果や、同時に保存して分かれた名前は、自動では直らない。レシピの材料名は書き換えないため、食材リストを消しても「食材名を整理する」で作り直せる。

この仕組みの導入前に保存したレシピと、`tools/`から直接R2へ入れたレシピは、保存し直すか「食材名を整理する」を押すまで整理されない。この操作は40件ずつOpenAIへ送り、画面が残りを続けて頼む。途中で止まっても、終わった分は残る。

画面は、材料名を食材リストで引いて検索と絞り込みに使う。検索語が登録済みの表記と同じなら、そろえた名前でも探す。全角と半角、ひらがなとカタカナの違いは、食材リストがなくても`web/js/normalize.js`でそろえる。

### 手順の分量

手順には、任意の項目として分量の印(`amounts`)を持てる。印は、分量を添える材料名か、文中に書かれた分量の位置を指す。手順の文そのものは書き換えず、表示のたびに材料欄の値と人数から計算する。数字を印に持たせないため、材料欄を直せば手順の表示も変わる。計算は`web/js/step-amounts.js`に置く。

- 印の語が文と合わないときや、指す材料がないときは、その印を使わず元の文を表示する。
- 印の割合や回数はレシピ全体で決まる。編集画面で材料か手順の文を変えると、すべての手順の印を捨てる。
- `amounts_off`が`true`の手順には、印を使わない。
- `amounts`がない手順は、まだ印を付けていない。空の配列は、付ける箇所がなかったことを表す。

印は、レシピを取り込んだときと保存するときに、印のない手順があるレシピだけに付ける。OpenAIには材料が出てくる語と文中の分量を挙げさせ、`worker/step-amounts.ts`で文中に実在するか、人数で変わる量かを確かめてから印に直す。「Aを加える」のあとに「残りのA」が続くときのように、全量か一部かを見分けられない箇所には印を付けない。材料や分量に漏れがあれば、一度だけ見直させる。出力の形は`schemas/step-amounts.schema.json`、決め方は`prompts/step_amounts.md`、モデルは`OPENAI_STEP_MODEL`に置く。

保存では、先に印のないレシピを書き込み、印はあとから書き足す。そのため、履歴には印のない版とある版が残る。その間にレシピが消えたり変わったりしていたら、書き足さない。付ける処理は20秒で諦め、失敗しても保存は成功のままにして、次に保存したときに付け直す。AIが見直しのあとも何も挙げなかった手順には空の配列を保存し、材料か手順を変えるまで付け直さない。

この仕組みの前に保存したレシピと、`tools/`から直接R2へ入れたレシピは、登録画面の「保存済みレシピの手順に分量を添える」でまとめて変換する。画面が5件ずつ頼み、`worker/step-amounts-conversion.ts`が保存と同じ処理で印だけを書き足す。最初に一覧を`backups/step-amounts.json`へ控え、終わったときと途中で止まったときに、なくなったレシピと、印のほかが変わったレシピがないかを照らし合わせる。控えは最初の1回だけ取り、続きから変換しても上書きしない。

### R2

当面は単一ユーザー・JSON中心のため、データベースを導入せずR2を使用する。

```text
users/{access-sub}/data/recipes.json
users/{access-sub}/recipes/{recipe-id}.json
users/{access-sub}/history/{recipe-id}/{timestamp}.json
users/{access-sub}/data/ingredients.json
users/{access-sub}/backups/step-amounts.json
```

- `users/{access-sub}/data/recipes.json`: ユーザーごとの一覧・検索用レシピ
- `users/{access-sub}/recipes/`: ユーザーごとの各レシピ最新版
- `users/{access-sub}/history/`: ユーザーごとの保存時点スナップショット
- `users/{access-sub}/data/ingredients.json`: ユーザーごとの食材リスト。どのレシピの材料かは持たず、レシピを削除しても残す
- `users/{access-sub}/backups/step-amounts.json`: 手順の分量をまとめて変換する前の一覧。完全に削除したレシピは、ここからも除く

`access-sub`はブラウザから受け取らず、WorkerがCloudflare Access JWTの署名、issuer、AUDを検証した後に`sub` claimから取得する。メールアドレスはR2キーに使わない。

保存処理は`access-sub`ごとのDurable Objectを経由し、同じユーザーによる複数端末からの保存を直列化する。
編集も既存IDへの保存として同じ経路を通す。完全削除もDurable Objectで直列化し、対象を一覧JSONから除き、個別JSONと`history/{recipe-id}/`以下の全スナップショットを削除する。ゴミ箱や復元用データは作成しない。

R2が空の場合は、デプロイに同梱した`web/data/recipes.json`を返す。初回保存時にこの一覧を基にR2の一覧を作る。

公開Repositoryに実レシピを含めないため、同梱データは架空サンプルだけとする。本人用データはR2を正本とする。

複雑な検索やユーザー横断の管理機能が必要になった時点でD1などのDBを再検討する。

## データの流れ

### 閲覧

```text
ブラウザ → Worker → R2の一覧JSON → ブラウザ内で検索・表示・人数換算
```

閲覧時にはOpenAIを呼ばない。利用者が一覧で「食材名を整理する」を押したときだけ、未整理の食材名を送る。検索条件だけをブラウザの`localStorage`に保存し、レシピの内容は保存しない。

### 登録

```text
URLまたはファイル
  → Worker
  → OpenAI Responses API
  → 編集可能な候補JSON
  → ユーザーが確認
  → Worker
  → R2へ確定保存
  → 応答後に未整理の食材名をOpenAIで整理 → R2の食材リストへ追加
```

## セキュリティ

- アプリ全体をCloudflare Accessで保護する
- 本人のメールアドレスだけをAllowする
- WorkerでもAccess JWTの署名、issuer、AUDを検証する
- R2キーはAccess JWTの`sub`でユーザー分離する
- `OPENAI_API_KEY`はWorker Secretで管理する
- GitHub Actionsのデプロイ資格情報はGitHub Secretsで管理する
- `workers.dev`を使う場合も、公開前にWorker自体をAccessの対象にする

登録APIを認証なしで公開すると第三者がOpenAI APIを利用できるため、試験URLであってもAccessを先に設定する。

## 現在の制約

- ファイル入力はBase64処理の負荷を考慮し15MBまで
- 長い変換処理はブラウザ切断の影響を受ける可能性がある
- 手順の分量の印は、`tools/`から直接R2へ入れたレシピと、この仕組みの前に保存したレシピには、保存し直すか、登録画面で変換するまで付かない

## フロントエンドの画面状態

選択中のレシピは `/?recipe={recipe-id}` で表現し、History APIでブラウザの戻る・進む操作と同期する。クエリーパラメーター方式とすることで、Static Assetsのルーティングを追加せず直接アクセスとブックマークに対応する。

料理中の画面消灯防止にはScreen Wake Lock APIを使用する。このAPIは任意の機能として扱い、非対応、端末設定、ページの非表示などにより取得できない場合も閲覧機能を継続する。

取り込み元のURL・ファイルは画面上でタブを分けるが、バックエンドでは引き続き共通の `POST /api/normalize` を使用する。
