import { StageConfig } from '../types';

export const prodConfig: StageConfig = {
  envName: 'prod',
  env: {
    account: '999999999999',      // TODO: 実際のアカウント ID に変更
    region: 'ap-northeast-1',
  },
};
