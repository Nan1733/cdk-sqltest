import * as cdk from 'aws-cdk-lib/core';
import { IConstruct } from 'constructs';
import { projectSettings } from '../params/project-settings';

export interface AutoNamingAspectProps {
    /** Construct ID を kebab-case に変換するか（デフォルト: true） */
    readonly kebabCase?: boolean;
}

// Stage に適用するだけで全リソースに Name タグを自動付与
// 命名規則: {projectName}-{envName}-{cfnService}-{constructName}
export class AutoNamingAspect implements cdk.IAspect {
    private readonly kebabCase: boolean;

    constructor(
        private readonly envName: string,
        props?: AutoNamingAspectProps,
    ) {
        this.kebabCase = props?.kebabCase ?? true;
    }

    public visit(node: IConstruct): void {
        if (!cdk.CfnResource.isCfnResource(node)) return;
        if (!cdk.TagManager.isTaggable(node)) return;

        const service = this.extractService(node.cfnResourceType);
        const constructName = this.resolveConstructName(node);
        const nameValue = `${projectSettings.projectName}-${this.envName}-${service}-${constructName}`;

        // priority 200: CDK デフォルトの Name タグ（priority 100）を上書きする
        (node as unknown as cdk.ITaggable).tags.setTag('Name', nameValue, 200);
    }

    private extractService(cfnResourceType: string): string {
        const parts = cfnResourceType.split('::');
        return parts.length >= 2 ? parts[1].toLowerCase() : 'unknown';
    }

    private resolveConstructName(node: IConstruct): string {
        const segments: string[] = [];
        let current: IConstruct | undefined = node;

        while (current) {
            const id = current.node.id;
            if (cdk.Stack.isStack(current) || cdk.Stage.isStage(current)) break;
            if (id !== 'Resource' && id !== 'Default') {
                segments.unshift(id);
            }
            current = current.node.scope as IConstruct | undefined;
        }

        const raw = segments.join('-') || node.node.id;
        return this.kebabCase ? toKebabCase(raw) : raw;
    }
}

function toKebabCase(str: string): string {
    return str
        .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
        .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
        .toLowerCase();
}
