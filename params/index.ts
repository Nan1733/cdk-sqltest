import * as cdk from 'aws-cdk-lib/core';
import { StageConfig } from './types';
import { devConfig } from './environment/dev';
import { prodConfig } from './environment/prod';

// ステージ追加時はここにエントリを追加 → Stage 型が自動更新される
const stageConfigMap = {
  dev: devConfig,
  prod: prodConfig,
} satisfies Record<string, StageConfig>;

export type Stage = keyof typeof stageConfigMap;

export function getConfig(app: cdk.App): StageConfig {
  const envKey = app.node.tryGetContext('env') as string | undefined;

  if (!envKey) {
    throw new Error(
      `コンテキスト "env" が指定されていません。\n` +
        `使用方法: npx cdk <command> -c env=<${Object.keys(stageConfigMap).join('|')}>`
    );
  }

  if (!(envKey in stageConfigMap)) {
    throw new Error(
      `不明なステージ "${envKey}" が指定されました。\n` +
        `有効なステージ: ${Object.keys(stageConfigMap).join(', ')}`
    );
  }

  const config = stageConfigMap[envKey as Stage];

  if (config.context) {
    for (const [key, value] of Object.entries(config.context)) {
      app.node.setContext(key, value);
    }
  }

  return config;
}

export type * from './types';
export { projectSettings } from './project-settings';
export type { ProjectSettings } from './project-settings';
