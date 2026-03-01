import * as cdk from 'aws-cdk-lib/core';
import { Construct } from 'constructs';
import { StageConfig } from '../params';
import { SqlServerTestStack } from './sqlserver-stack';
import { AutoNamingAspect } from '../aspects';

export interface AppStageProps extends cdk.StageProps {
    readonly config: StageConfig;
}

export class AppStage extends cdk.Stage {
    constructor(scope: Construct, id: string, props: AppStageProps) {
        super(scope, id, props);

        const { config } = props;

        cdk.Aspects.of(this).add(new AutoNamingAspect(config.envName));

        new SqlServerTestStack(this, 'SqlServerTestStack', {});
    }
}
