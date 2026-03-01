# cdk-sqltest

SQL Server の負荷テスト・監視を AWS 上で実験するための CDK プロジェクト（TypeScript）。

---

## 何をするプロジェクトか

```
[Lambda 負荷テスト] → (TCP 1433) → [EC2: SQL Server 2022]
                                         ↓
                                   [CloudWatch Agent]
                                         ↓
                                   [CloudWatch Metrics]
```

| リソース | 内容 |
|---|---|
| **VPC** | Public / Private サブネット × 2AZ、NAT Gateway 1つ |
| **EC2** | Windows Server 2022 日本語版 + SQL Server 2022 Standard（`t3.xlarge`、100GB GP3） |
| **CloudWatch Agent** | EC2 起動時に自動インストール。OS・SQL Server のメトリクスを **5秒間隔** で `Custom/SQLServer` ネームスペースへ送信 |
| **Lambda** | VPC 内から SQL Server に接続し、`INSERT + SELECT` を大量実行して負荷をかける |

### 収集メトリクス（抜粋）

- **接続・ログイン**: User Connections / Logins per sec
- **クエリ**: Batch Requests/sec / SQL Compilations/sec
- **バッファ**: Buffer cache hit ratio / Page life expectancy
- **ロック**: Lock Waits/sec / Deadlocks/sec
- **OS**: CPU / メモリ / ディスク I/O

---

## デプロイ手順

```bash
npm install
npx cdk deploy -c env=dev --all
```

EC2 の UserData（CloudWatch Agent インストール・SQL Server の初期設定）は起動後 **5〜10分** かかります。

---

## 負荷テストの実行方法

### 1. 関数名の確認

```bash
aws cloudformation describe-stacks \
  --stack-name dev-SqlServerTestStack \
  --query "Stacks[0].Outputs[?OutputKey=='LoadTestFunctionName'].OutputValue" \
  --output text
```

### 2. Lambda を呼び出す

> AWS CLI v2 では `--cli-binary-format raw-in-base64-out` が必須です。

```bash
aws lambda invoke \
  --function-name <上で確認した関数名> \
  --payload '{"concurrency": 20, "iterations": 200}' \
  --cli-binary-format raw-in-base64-out \
  output.json

cat output.json
```

| パラメータ | 説明 | デフォルト |
|---|---|---|
| `concurrency` | 同時接続数 | 10 |
| `iterations` | ワーカー1つあたりのクエリ数 | 100 |

---

## SSM Session Manager での接続

EC2 への RDP 不要で PowerShell に接続できます。

```bash
# インスタンス ID の確認
aws cloudformation describe-stacks \
  --stack-name dev-SqlServerTestStack \
  --query "Stacks[0].Outputs[?OutputKey=='InstanceId'].OutputValue" \
  --output text

# 接続
aws ssm start-session --target <InstanceId>
```

---

## UserData 初期化が失敗した場合の手動修正

SSM で EC2 に接続し、以下の PowerShell を実行します。

```powershell
# 混合モード認証の有効化
$sqlInstance = (Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\Instance Names\SQL").MSSQLSERVER
Set-ItemProperty -Path "HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\$sqlInstance\MSSQLServer" -Name LoginMode -Value 2

# SQL Server 再起動
Restart-Service -Name 'MSSQLSERVER' -Force
Start-Sleep -Seconds 15

# テスト用ログイン・DB・テーブル作成
Invoke-Sqlcmd -ServerInstance "localhost" -Query "CREATE LOGIN [testuser] WITH PASSWORD = N'P@ssw0rd2024!', CHECK_POLICY = OFF"
Invoke-Sqlcmd -ServerInstance "localhost" -Query "CREATE DATABASE [loadtest]"
Start-Sleep -Seconds 5
Invoke-Sqlcmd -ServerInstance "localhost" -Database loadtest -Query "CREATE USER [testuser] FOR LOGIN [testuser]; ALTER ROLE [db_owner] ADD MEMBER [testuser]"
Invoke-Sqlcmd -ServerInstance "localhost" -Database loadtest -Query "CREATE TABLE dbo.TestTable (Id INT IDENTITY(1,1) PRIMARY KEY, Data NVARCHAR(MAX), CreatedAt DATETIME2 DEFAULT GETDATE())"
```

---

## コスト（東京リージョン、目安）

> 実験が終わったらスタックを削除することを推奨。

| リソース | 概算（時間あたり） | 備考 |
|---|---|---|
| EC2 `t3.xlarge` | 約 $0.27 | SQL Server Standard ライセンス込み |
| NAT Gateway | 約 $0.062 | データ転送量別途 |
| EBS 100GB GP3 | 約 $0.01 | |
| CloudWatch カスタムメトリクス | 約 $0.01 | メトリクス数 × $0.30/月 |
| Lambda | ほぼ $0 | 実行時のみ課金 |

**月額の目安（起動しっぱなしの場合）: 約 $230〜250 / 月**
実験のみなら数時間の起動で **$5 未満** に収まる想定。

---

## 削除

```bash
npx cdk destroy -c env=dev --all
```
