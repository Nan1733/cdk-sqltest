import * as cdk from 'aws-cdk-lib/core';
import { Construct } from 'constructs';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as path from 'path';

// ---------------------------------------------------------------------------
// SQL Server テスト用スタック
//   1. VPC + Subnet
//   2. EC2 (Windows + SQL Server Express) + CloudWatch Agent
//   3. Lambda (負荷テスト)
// ---------------------------------------------------------------------------

export class SqlServerTestStack extends cdk.Stack {
    constructor(scope: Construct, id: string, props?: cdk.StackProps) {
        super(scope, id, props);

        // =====================================================================
        // VPC
        // =====================================================================
        const vpc = new ec2.Vpc(this, 'Vpc', {
            maxAzs: 2,
            natGateways: 1,
            subnetConfiguration: [
                {
                    name: 'Public',
                    subnetType: ec2.SubnetType.PUBLIC,
                    cidrMask: 24,
                },
                {
                    name: 'Private',
                    subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
                    cidrMask: 24,
                },
            ],
        });

        // =====================================================================
        // Security Groups
        // =====================================================================
        const ec2Sg = new ec2.SecurityGroup(this, 'SqlServerSg', {
            vpc,
            description: 'Security group for SQL Server EC2 instance',
            allowAllOutbound: true,
        });

        const lambdaSg = new ec2.SecurityGroup(this, 'LoadTestLambdaSg', {
            vpc,
            description: 'Security group for Load Test Lambda',
            allowAllOutbound: true,
        });

        // Lambda → EC2 (SQL Server 1433)
        ec2Sg.addIngressRule(
            lambdaSg,
            ec2.Port.tcp(1433),
            'Allow SQL Server access from Load Test Lambda',
        );

        // =====================================================================
        // IAM Role — EC2
        // =====================================================================
        const ec2Role = new iam.Role(this, 'SqlServerRole', {
            assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
            managedPolicies: [
                iam.ManagedPolicy.fromAwsManagedPolicyName('CloudWatchAgentServerPolicy'),
                iam.ManagedPolicy.fromAwsManagedPolicyName('AmazonSSMManagedInstanceCore'),
            ],
        });

        // =====================================================================
        // CloudWatch Agent 設定 (Windows Performance Counters)
        // =====================================================================
        const cwAgentConfig = JSON.stringify(
            {
                metrics: {
                    namespace: 'Custom/SQLServer',
                    append_dimensions: {
                        InstanceId: '${aws:InstanceId}',
                    },
                    metrics_collected: {
                        // ---- OS メトリクス ----
                        Processor: {
                            measurement: ['% Idle Time', '% User Time'],
                            metrics_collection_interval: 5,
                            resources: ['*'],
                        },
                        Memory: {
                            measurement: ['Available MBytes', '% Committed Bytes In Use'],
                            metrics_collection_interval: 5,
                        },
                        LogicalDisk: {
                            measurement: [
                                '% Free Space',
                                'Disk Read Bytes/sec',
                                'Disk Write Bytes/sec',
                            ],
                            metrics_collection_interval: 5,
                            resources: ['*'],
                        },
                        // ---- SQL Server 2022 Standard (デフォルトインスタンス) メトリクス ----
                        'SQLServer:General Statistics': {
                            measurement: ['User Connections', 'Logins/sec', 'Logouts/sec'],
                            metrics_collection_interval: 5,
                        },
                        'SQLServer:SQL Statistics': {
                            measurement: [
                                'Batch Requests/sec',
                                'SQL Compilations/sec',
                                'SQL Re-Compilations/sec',
                            ],
                            metrics_collection_interval: 5,
                        },
                        'SQLServer:Buffer Manager': {
                            measurement: [
                                'Buffer cache hit ratio',
                                'Page life expectancy',
                                'Page reads/sec',
                                'Page writes/sec',
                            ],
                            metrics_collection_interval: 5,
                        },
                        'SQLServer:Locks': {
                            measurement: ['Lock Waits/sec', 'Number of Deadlocks/sec'],
                            metrics_collection_interval: 5,
                            resources: ['_Total'],
                        },
                        'SQLServer:Databases': {
                            measurement: ['Transactions/sec', 'Active Transactions'],
                            metrics_collection_interval: 5,
                            resources: ['loadtest'],
                        },
                    },
                },
            },
            null,
            2,
        );

        // Base64 エンコード — UserData 内で安全に書き出すため
        const cwConfigBase64 = Buffer.from(cwAgentConfig).toString('base64');

        // =====================================================================
        // EC2 UserData (PowerShell)
        // =====================================================================
        const sqlPassword = 'P@ssw0rd2024!';
        const userData = ec2.UserData.forWindows();

        userData.addCommands(
            // ---------- CloudWatch Agent インストール ----------
            '$ProgressPreference = "SilentlyContinue"',
            'New-Item -ItemType Directory -Force -Path C:\\Temp | Out-Null',
            'Invoke-WebRequest -Uri "https://s3.amazonaws.com/amazoncloudwatch-agent/windows/amd64/latest/amazon-cloudwatch-agent.msi" -OutFile C:\\Temp\\cw-agent.msi',
            'Start-Process msiexec.exe -Wait -ArgumentList "/i C:\\Temp\\cw-agent.msi /quiet"',

            // ---------- CloudWatch Agent 設定ファイル書き込み ----------
            'New-Item -ItemType Directory -Force -Path "C:\\ProgramData\\Amazon\\AmazonCloudWatchAgent" | Out-Null',
            `$bytes = [System.Convert]::FromBase64String("${cwConfigBase64}")`,
            '[System.IO.File]::WriteAllBytes("C:\\ProgramData\\Amazon\\AmazonCloudWatchAgent\\amazon-cloudwatch-agent.json", $bytes)',

            // ---------- CloudWatch Agent 起動 ----------
            '& "C:\\Program Files\\Amazon\\AmazonCloudWatchAgent\\amazon-cloudwatch-agent-ctl.ps1" -a fetch-config -m ec2 -c file:"C:\\ProgramData\\Amazon\\AmazonCloudWatchAgent\\amazon-cloudwatch-agent.json" -s',

            // ---------- SQL Server 2022 Standard — TCP/IP 有効化 ----------
            '[System.Reflection.Assembly]::LoadWithPartialName("Microsoft.SqlServer.SqlWmiManagement") | Out-Null',
            '$wmi = New-Object Microsoft.SqlServer.Management.Smo.Wmi.ManagedComputer $env:COMPUTERNAME',
            "$tcp = $wmi.ServerInstances['MSSQLSERVER'].ServerProtocols['Tcp']",
            '$tcp.IsEnabled = $true',
            '$tcp.Alter()',

            // ---------- 静的ポート 1433 設定 ----------
            "$ipAll = $tcp.IPAddresses | Where-Object { $_.Name -eq 'IPAll' }",
            '$ipAll.IPAddressProperties["TcpPort"].Value = "1433"',
            '$ipAll.IPAddressProperties["TcpDynamicPorts"].Value = ""',
            '$tcp.Alter()',

            // ---------- 混合モード認証有効化 ----------
            '$sqlInstance = (Get-ItemProperty "HKLM:\\SOFTWARE\\Microsoft\\Microsoft SQL Server\\Instance Names\\SQL").MSSQLSERVER',
            'Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Microsoft SQL Server\\$sqlInstance\\MSSQLServer" -Name LoginMode -Value 2',

            // ---------- SQL Server 再起動 ----------
            "Restart-Service -Name 'MSSQLSERVER' -Force",
            'Start-Sleep -Seconds 15',

            // ---------- テスト用ログイン・DB・テーブル作成 ----------
            `Invoke-Sqlcmd -ServerInstance "localhost" -Query "CREATE LOGIN [testuser] WITH PASSWORD = N'${sqlPassword}', CHECK_POLICY = OFF"`,
            'Invoke-Sqlcmd -ServerInstance "localhost" -Query "CREATE DATABASE [loadtest]"',
            'Start-Sleep -Seconds 5',
            'Invoke-Sqlcmd -ServerInstance "localhost" -Database loadtest -Query "CREATE USER [testuser] FOR LOGIN [testuser]; ALTER ROLE [db_owner] ADD MEMBER [testuser]"',
            'Invoke-Sqlcmd -ServerInstance "localhost" -Database loadtest -Query "CREATE TABLE dbo.TestTable (Id INT IDENTITY(1,1) PRIMARY KEY, Data NVARCHAR(MAX), CreatedAt DATETIME2 DEFAULT GETDATE())"',

            // ---------- ファイアウォール ----------
            'New-NetFirewallRule -DisplayName "SQL Server 1433" -Direction Inbound -Protocol TCP -LocalPort 1433 -Action Allow',
        );

        // =====================================================================
        // EC2 Instance (Windows Server 2022 Japanese + SQL Server 2022 Standard)
        // =====================================================================
        const instance = new ec2.Instance(this, 'SqlServerInstance', {
            vpc,
            vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
            instanceType: ec2.InstanceType.of(
                ec2.InstanceClass.T3,
                ec2.InstanceSize.XLARGE,
            ),
            machineImage: ec2.MachineImage.latestWindows(
                ec2.WindowsVersion.WINDOWS_SERVER_2022_JAPANESE_FULL_SQL_2022_STANDARD,
            ),
            securityGroup: ec2Sg,
            role: ec2Role,
            userData,
            blockDevices: [
                {
                    deviceName: '/dev/sda1',
                    volume: ec2.BlockDeviceVolume.ebs(100, {
                        volumeType: ec2.EbsDeviceVolumeType.GP3,
                    }),
                },
            ],
        });

        // =====================================================================
        // Lambda — 負荷テスト
        // =====================================================================
        const loadTestFn = new NodejsFunction(this, 'LoadTestFunction', {
            entry: path.join(__dirname, '..', 'lambda', 'loadtest', 'index.ts'),
            handler: 'handler',
            runtime: lambda.Runtime.NODEJS_20_X,
            timeout: cdk.Duration.minutes(5),
            memorySize: 512,
            vpc,
            vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
            securityGroups: [lambdaSg],
            environment: {
                SQL_SERVER_HOST: instance.instancePrivateIp,
                SQL_SERVER_PORT: '1433',
                SQL_DATABASE: 'loadtest',
                SQL_USER: 'testuser',
                SQL_PASSWORD: sqlPassword,
            },
            bundling: {
                minify: true,
                sourceMap: true,
            },
        });

        // =====================================================================
        // Outputs
        // =====================================================================
        new cdk.CfnOutput(this, 'InstanceId', {
            value: instance.instanceId,
            description: 'SQL Server EC2 Instance ID',
        });

        new cdk.CfnOutput(this, 'SqlServerPrivateIp', {
            value: instance.instancePrivateIp,
            description: 'SQL Server Private IP Address',
        });

        new cdk.CfnOutput(this, 'LoadTestFunctionName', {
            value: loadTestFn.functionName,
            description: 'Load Test Lambda Function Name',
        });
    }
}
