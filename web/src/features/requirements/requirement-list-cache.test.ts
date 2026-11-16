import { QueryClient, type InfiniteData } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { syncRequirementListWrite } from './requirement-list-cache';
import { requirementKeys } from './queries';
import {
  projectA,
  requirementA,
  requirementDetailFixture,
  tenantA,
} from './requirement-fixtures.test-support';
import {
  requirementCommandResultSchema,
  requirementUpdateResultSchema,
  type RequirementDetail,
  type RequirementList,
} from './schemas';

describe('confirmed requirement command cache updates', () => {
  it('merges only changed JSON documents and preserves the other content field', () => {
    const client = new QueryClient();
    const document = { version: 1 as const, content: { type: 'doc', content: [] } };
    const original = requirementDetailFixture({
      documents: { descriptionMd: document, acceptanceCriteriaMd: document },
    });
    const key = requirementKeys.detail(tenantA, projectA, requirementA);
    client.setQueryData(key, original);
    const priority = requirementUpdateResultSchema.parse({
      id: requirementA,
      version: 1,
      updatedAt: original.updatedAt,
      priority: 'P0',
    });
    expect(priority).not.toHaveProperty('acceptanceCriteriaMd');
    syncRequirementListWrite(client, tenantA, projectA, priority);
    expect(client.getQueryData(key)).toEqual({ ...original, ...priority });
    const cleared = requirementUpdateResultSchema.parse({
      id: requirementA,
      version: 2,
      updatedAt: original.updatedAt,
      descriptionMd: null,
      documents: { descriptionMd: null },
    });
    syncRequirementListWrite(client, tenantA, projectA, cleared);
    const current = client.getQueryData<RequirementDetail>(key);
    expect(current?.documents).toEqual({ acceptanceCriteriaMd: document });
    expect(current?.descriptionMd).toBeNull();
    expect(current?.acceptanceCriteriaMd).toBe(original.acceptanceCriteriaMd);
    expect(current?.priority).toBe('P0');
    client.clear();
  });
  it('merges a minimal result, preserves content, filters loaded rows, and ignores older replays', () => {
    const client = new QueryClient();
    const original = requirementDetailFixture({ status: 'draft', version: 0 });
    const detail = requirementKeys.detail(tenantA, projectA, requirementA);
    const list = requirementKeys.list(tenantA, projectA, { status: 'draft' });
    client.setQueryData(detail, original);
    client.setQueryData<InfiniteData<RequirementList>>(list, {
      pages: [{ items: [original], total: 1, pageInfo: { nextCursor: null, hasMore: false } }],
      pageParams: [null],
    });
    const result = requirementCommandResultSchema.parse({
      ...original,
      status: 'confirmed',
      version: 1,
    });
    syncRequirementListWrite(client, tenantA, projectA, result);
    expect(client.getQueryData(detail)).toEqual({ ...original, ...result });
    expect(client.getQueryData<InfiniteData<RequirementList>>(list)?.pages[0]).toMatchObject({
      items: [],
      total: 0,
    });
    syncRequirementListWrite(
      client,
      tenantA,
      projectA,
      requirementCommandResultSchema.parse(original),
    );
    expect(client.getQueryData<RequirementDetail>(detail)?.version).toBe(1);
    client.clear();
  });
  it('does not seed an unloaded detail with an incomplete command result', () => {
    const client = new QueryClient();
    const result = requirementCommandResultSchema.parse(requirementDetailFixture());
    syncRequirementListWrite(client, tenantA, projectA, result);
    expect(
      client.getQueryData(requirementKeys.detail(tenantA, projectA, requirementA)),
    ).toBeUndefined();
    client.clear();
  });
});
