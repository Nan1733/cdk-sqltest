import * as cdk from 'aws-cdk-lib/core';

// Stack 別パラメータをここに追加
// export interface NetworkConfig {
//   readonly vpcCidr: string;
// }

export interface StageConfig {
  readonly envName: string;
  readonly env: cdk.Environment;
  // Stack 別パラメータをここに追加
  // readonly network: NetworkConfig;
  readonly context?: Record<string, string>;
}
