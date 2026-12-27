# 公開・運用手順

## 方針

- GitHub Repositoryをコードの正本とする
- Pull Requestでは検証だけを行い、デプロイしない
- mainへのpushでは、テスト成功後にCloudflareへデプロイする
- 最初は無料の`workers.dev` URLを利用する
- 独自ドメインは必要になってから追加する

## 1. Cloudflareの初回準備

R2バケットとOpenAI Secretは初回だけ作成する。

```bash
pnpm exec wrangler login
pnpm exec wrangler r2 bucket create auto-recipe
pnpm exec wrangler secret put OPENAI_API_KEY
```

`OPENAI_API_KEY`はGitHub Actionsに渡さない。Worker側へ登録済みのSecretは、通常の再デプロイでも維持される。

Access JWT検証に使う次の値は秘密情報ではないため、`wrangler.jsonc`の`vars`で管理する。

- `TEAM_DOMAIN`: Zero Trustのteam domain
- `POLICY_AUD`: Access applicationのAudience tag

## 2. workers.devでの試験公開

独自ドメインがなくても、Cloudflareが割り当てる`*.workers.dev`で公開できる。

このアプリはOpenAIを呼ぶ登録APIを含むため、次の順番を守る。

1. Cloudflare Zero TrustのAccess controlsからSelf-hosted applicationを作る
2. DestinationにWorker `auto-recipe`を指定する
3. PolicyをAllow、自分のメールアドレスだけを対象にする
4. `wrangler.jsonc`の`workers_dev`を`true`へ変更する
5. デプロイし、未認証ブラウザでAccess画面になることを確認する
6. 認証後、閲覧・URL変換・保存を確認する

AccessはWorker自体を対象にできるため、独自ドメインは必須ではない。

現在は上記1〜4まで設定済み。Access Policy `Allow owner`は
本人のメールアドレスだけを許可し、`workers.dev`を有効にしている。

## 3. GitHub Repository

GitHub Projectボードは不要で、通常のRepositoryを1つ作ればよい。

公開Repositoryでは、次の実データをGit管理しない。

- `original-sample-data/`
- `phase2-output/recipes/`
- APIキーを含む`.env`

`web/data/recipes.json`には、画面確認用の架空サンプルだけを置く。本人用の実レシピはR2に保存する。

GitHub CLIを使う場合は、認証後に次のように作成できる。

```bash
gh auth login -h github.com
gh repo create auto-recipe --public --source=. --remote=origin --push
```

## 4. GitHub Actions Secrets

RepositoryのSettings → Secrets and variables → Actionsに次を登録する。

- `CLOUDFLARE_ACCOUNT_ID`: 対象CloudflareアカウントのID
- `CLOUDFLARE_API_TOKEN`: 対象アカウントに限定したWorkersデプロイ用API Token

続いてRepository variableを登録する。

- `CLOUDFLARE_DEPLOY_ENABLED`: `true`

API TokenそのものをGitへ保存しない。

この変数を登録するまでは、mainへpushしても検証だけが動き、デプロイは安全にスキップされる。

## 5. 自動デプロイ

`.github/workflows/ci.yml`が次を行う。

- Pull Request: `pnpm check:ci`、ブラウザテスト、デプロイの予行、依存関係の検査
- mainへのpush: `pnpm check:ci`、ブラウザテスト、デプロイの予行、`wrangler deploy`
- 手動実行: `main`では同じ検証後にデプロイ。ほかのブランチでは検証だけを行う

実行の待ち行列はPRと`main`で分けている。PRに新しいコミットを追加すると、同じPRの古い検証は取り消される。

`main`の実行は、二重デプロイを避けるため同時に1つだけ動く。続けてマージすると、待機中の実行は新しい`main`の実行に置き換わり、取り消しと表示される。新しい実行には前の変更も含まれるため、最後の`main`のデプロイが成功していればよい。

`main`を改めてデプロイするときは、Actionsの「Run workflow」で`main`を選ぶ。過去の実行の「Re-run」は当時のコミットを使うため、`main`の最新でなければデプロイせずに失敗する。

## 6. 変更の戻し方

本番で問題が見つかったら、原因の変更を取り消すPRを作る。取り消すだけのPRも、CIの成功と別のエージェントの確認を待ってから`main`へマージする。確認するのは、取り消す範囲が正しいことと、戻した先のコードが現在の保存データを読めることに絞る。マージすると、取り消し後のコードが自動でデプロイされる。

利用者の事前の了承は不要で、マージ後に知らせる。ただし、認証、秘密情報、保存データの形式に関わる変更や、取り消すと費用が増える変更の場合は、先に了承を得る。

コードを戻しても、R2に保存済みのレシピは元に戻らない。保存データの変更手順は[開発の進め方](../CONTRIBUTING.md)に従う。

## 7. 独自ドメインへの移行

日常利用を続ける段階で、Cloudflare管理下のサブドメインをWorkerへ割り当てる。AccessのAllow Policyはそのまま利用できる。

独自ドメインは本番運用では推奨されるが、MVPの試験利用には必須ではない。
