import { StageConfig } from '../types';

export const devConfig: StageConfig = {
  envName: 'dev',
  env: {
    account: '111111111111',      // TODO: 実際のアカウント ID に変更
    region: 'ap-northeast-1',
  },
};
