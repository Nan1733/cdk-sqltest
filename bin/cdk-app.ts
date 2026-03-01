#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib/core';
import { AppStage } from '../lib/app-stage';
import { getConfig } from '../params';

const app = new cdk.App();
const config = getConfig(app);

new AppStage(app, config.envName, {
    env: config.env,
    config,
});
