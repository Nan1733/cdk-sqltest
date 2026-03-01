import * as sql from 'mssql';

// ---------------------------------------------------------------------------
// 負荷テスト Lambda ハンドラー
//   SQL Server に対して並行クエリを大量実行し、負荷をかける
// ---------------------------------------------------------------------------

interface LoadTestEvent {
    /** 同時接続数 (デフォルト: 10) */
    concurrency?: number;
    /** ワーカーあたりのクエリ実行回数 (デフォルト: 100) */
    iterations?: number;
}

interface WorkerResult {
    workerId: number;
    successCount: number;
    errorCount: number;
}

export const handler = async (event: LoadTestEvent) => {
    const concurrency = event.concurrency ?? 10;
    const iterations = event.iterations ?? 100;

    const config: sql.config = {
        user: process.env.SQL_USER!,
        password: process.env.SQL_PASSWORD!,
        server: process.env.SQL_SERVER_HOST!,
        port: parseInt(process.env.SQL_SERVER_PORT || '1433', 10),
        database: process.env.SQL_DATABASE!,
        pool: {
            max: concurrency,
            min: 0,
            idleTimeoutMillis: 30000,
        },
        options: {
            encrypt: false,
            trustServerCertificate: true,
        },
    };

    console.log(
        `Starting load test — concurrency=${concurrency}, iterations=${iterations}`,
    );

    const pool = await sql.connect(config);

    const startTime = Date.now();

    const workers = Array.from({ length: concurrency }, (_, i) =>
        runWorker(pool, iterations, i),
    );

    const results = await Promise.all(workers);
    const elapsedMs = Date.now() - startTime;

    await pool.close();

    const totalSuccess = results.reduce((s, r) => s + r.successCount, 0);
    const totalError = results.reduce((s, r) => s + r.errorCount, 0);

    const summary = {
        concurrency,
        iterations,
        totalQueries: totalSuccess + totalError,
        successCount: totalSuccess,
        errorCount: totalError,
        elapsedMs,
        queriesPerSecond: Number(
            ((totalSuccess + totalError) / (elapsedMs / 1000)).toFixed(2),
        ),
    };

    console.log('Load test complete:', JSON.stringify(summary));
    return summary;
};

// ---------------------------------------------------------------------------
// ワーカー: 指定回数の INSERT + SELECT を実行
// ---------------------------------------------------------------------------
async function runWorker(
    pool: sql.ConnectionPool,
    iterations: number,
    workerId: number,
): Promise<WorkerResult> {
    let successCount = 0;
    let errorCount = 0;

    for (let i = 0; i < iterations; i++) {
        try {
            const request = pool.request();
            request.input(
                'data',
                sql.NVarChar(sql.MAX),
                `Worker${workerId}-Iter${i}-${Date.now()}`,
            );
            await request.query(
                'INSERT INTO dbo.TestTable (Data) VALUES (@data); SELECT COUNT(*) AS cnt FROM dbo.TestTable;',
            );
            successCount++;
        } catch (err: unknown) {
            errorCount++;
            if (i === 0) {
                const message =
                    err instanceof Error ? err.message : String(err);
                console.error(`Worker ${workerId} first error: ${message}`);
            }
        }
    }

    return { workerId, successCount, errorCount };
}
