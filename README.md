# CDK マルチステージ テンプレート（最小構成）

このディレクトリは新規プロジェクト用の最小テンプレートです。

## セットアップ

```bash
# このディレクトリの内容をプロジェクトルートにコピー
cp -r _template/* /path/to/new-project/

# 依存インストール（package.json, tsconfig.json, cdk.json はプロジェクトルートのものを使用）
cd /path/to/new-project
npm install
```

## ディレクトリ構成

```
bin/
  cdk-templete.ts              # エントリポイント
lib/
  app-stage.ts                 # Stage → Stack の組み立て
  sample-stack.ts              # サンプル Stack（置き換えて使う）
aspects/
  auto-naming.ts               # Name タグ自動付与 Aspect
  index.ts                     # Aspect のバレルエクスポート
params/
  project-settings.ts          # 全環境共通のプロジェクト設定
  types.ts                     # パラメータの型定義
  index.ts                     # ステージマップ & getConfig()
  environment/
    dev.ts                     # dev 環境の設定値
    prod.ts                    # prod 環境の設定値
```

## カスタマイズの流れ

1. `params/types.ts` で環境差分のある型を定義
2. `params/environment/*.ts` に各環境の値を設定
3. `params/project-settings.ts` の `projectName` を変更
4. `lib/` に Stack を作成し、`lib/app-stage.ts` で組み立てる
5. `lib/sample-stack.ts` は不要になったら削除

Name タグは `AutoNamingAspect` により全リソースに自動付与されます。  
命名規則: `{projectName}-{envName}-{cfnService}-{constructName}`

詳細はプロジェクトルートの `README.md` を参照してください。
