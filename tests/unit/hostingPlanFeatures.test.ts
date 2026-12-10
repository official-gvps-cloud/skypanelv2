/**
 * hostingPlanFeatures — Enhance resource rendering follows the spec:
 * a `total` that is not set (null/undefined) means unlimited; `0` means zero
 * quota (none). See repo-docs/enhance-oas3-api.yaml, schema `Resource`.
 */
import { describe, expect, it } from 'vitest';

import { formatCapacity, getHostingComparison, getHostingFeatureSpecRows } from '../../src/lib/hostingPlanFeatures';
import type { HostingPlan } from '../../src/hooks/useHosting';

const makePlan = (resources: HostingPlan['features'] extends { resources?: infer R } ? R : never): HostingPlan => ({
  id: 'plan-1',
  name: 'Test Plan',
  service_type: 'hosting',
  price_monthly: '10.00',
  features: { resources },
});

describe('formatCapacity (Enhance spec semantics)', () => {
  it('treats null/undefined as unlimited', () => {
    expect(formatCapacity(null)).toBe('Unlimited');
    expect(formatCapacity(undefined)).toBe('Unlimited');
  });

  it('treats 0 as zero quota, not unlimited', () => {
    expect(formatCapacity(0)).toBe('0 MB');
  });

  it('formats positive values with units', () => {
    expect(formatCapacity(5_000_000_000)).toBe('5 GB');
    expect(formatCapacity(1_000_000_000_000)).toBe('1 TB');
  });
});

describe('getHostingFeatureSpecRows (Enhance spec semantics)', () => {
  const plan = makePlan({
    websites: { total: 1 },
    ftpUsers: { total: 1 },
    mysqlDbs: { total: 1 },
    mailboxes: { total: 1 },
    domainAliases: { total: 0 },
    subdomains: { total: 0 },
    diskspace: { total: 5_000_000_000 },
    transfer: { total: null },
  });

  const labels = getHostingFeatureSpecRows(plan, 16).map((row) => row.label);

  it('renders a zero-count resource as "0", not "Unlimited"', () => {
    expect(labels).toContain('0 Domain aliases');
    expect(labels).toContain('0 Subdomains');
  });

  it('renders a present-but-null resource as "Unlimited"', () => {
    expect(labels).toContain('Unlimited Transfer');
  });

  it('formats a positive capacity resource normally', () => {
    expect(labels).toContain('5 GB Disk space');
  });
});

describe('getHostingComparison (Enhance spec semantics)', () => {
  const limited = makePlan({
    websites: { total: 1 },
    diskspace: { total: 25 },
    transfer: { total: null },
    mailboxes: { total: 2 },
    mysqlDbs: { total: 2 },
    ftpUsers: { total: 3 },
  });
  const reseller: HostingPlan = {
    ...makePlan({
      websites: { total: 10 },
      diskspace: { total: 100 },
      transfer: { total: -1 },
      mailboxes: { total: 50 },
      mysqlDbs: { total: 20 },
      ftpUsers: { total: 10 },
      customers: { total: 25 },
      postgresqlDbs: { total: 4 },
    }),
    id: 'plan-2',
    name: 'Reseller',
    price_monthly: 24.99,
    trial_days: 7,
    features: {
      resources: {
        websites: { total: 10 },
        diskspace: { total: 100 },
        transfer: { total: -1 },
        mailboxes: { total: 50 },
        mysqlDbs: { total: 20 },
        ftpUsers: { total: 10 },
        customers: { total: 25 },
        postgresqlDbs: { total: 4 },
      },
      redisAllowed: true,
      persistentAppsAllowed: true,
      defaultPhpVersion: 'php83',
      allowedPhpVersions: ['php83', 'php84'],
      allowances: ['sshAccess', 'redis'],
      allowedApps: ['wordpress', 'openclaw'],
    },
  };

  it('treats a missing resource key as absent, not unlimited', () => {
    const model = getHostingComparison([limited, reseller]);
    const pg = model.groups
      .find((group) => group.id === 'resources')
      ?.rows.find((row) => row.key === 'postgresqlDbs');
    expect(pg?.cells[0]).toEqual({ type: 'absent' });
    expect(pg?.cells[1]).toEqual({ type: 'text', value: '4' });
  });

  it('treats present-but-null and -1 totals as Unlimited', () => {
    const model = getHostingComparison([limited, reseller]);
    const transfer = model.groups
      .find((group) => group.id === 'resources')
      ?.rows.find((row) => row.key === 'transfer');
    expect(transfer?.cells[0]).toEqual({ type: 'text', value: 'Unlimited' });
    expect(transfer?.cells[1]).toEqual({ type: 'text', value: 'Unlimited' });
  });

  it('hides customers unless a plan is a reseller plan', () => {
    const without = getHostingComparison([limited]);
    expect(
      without.groups.find((group) => group.id === 'resources')?.rows.some((row) => row.key === 'customers'),
    ).toBe(false);

    const withReseller = getHostingComparison([limited, reseller]);
    expect(
      withReseller.groups.find((group) => group.id === 'resources')?.rows.some((row) => row.key === 'customers'),
    ).toBe(true);
  });

  it('highlights the first plan with a trial', () => {
    const model = getHostingComparison([limited, reseller]);
    expect(model.highlightedPlanId).toBe('plan-2');
  });

  it('surfaces PHP, Redis, Node, apps, and SSH without duplicating redis allowance', () => {
    const model = getHostingComparison([limited, reseller]);
    const software = model.groups.find((group) => group.id === 'software');
    expect(software?.rows.map((row) => row.key)).toEqual(
      expect.arrayContaining(['php', 'redis', 'persistentApps', 'app:wordpress', 'app:openclaw']),
    );
    const access = model.groups.find((group) => group.id === 'access');
    expect(access?.rows.map((row) => row.key)).toEqual(['allowance:sshAccess']);
  });
});
