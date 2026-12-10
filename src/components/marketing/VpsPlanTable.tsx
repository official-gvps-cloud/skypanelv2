/**
 * VpsPlanTable — sortable comparison table for VPS plans on /pricing.
 *
 * Headless TanStack React Table (sorted by monthly price ascending by default),
 * rendered through the shared PricingDataTable. Columns mirror the spec data
 * previously shown as cards.
 */

import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { type ColumnDef } from '@tanstack/react-table';
import { ArrowRight } from 'lucide-react';

import type { VPSPlan } from '@/types/vps';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PricingDataTable } from '@/components/marketing/PricingDataTable';
import { formatNetworkSpeed } from '@/lib/pricingFormat';
import { useMoneyFormat } from '@/hooks/useMoneyFormat';

/* ── Row shape (flattened from VPSPlan) ─────────────────────── */

interface VpsRow {
  id: string;
  name: string;
  typeClass: string;
  totalMonthly: number;
  totalHourly: number;
  vcpus: number;
  memoryGb: number;
  storageGb: number;
  transferGb: number;
  networkOutMbits: number;
  backupsIncluded: boolean;
  backupPrice: number;
}

/* ── Props ──────────────────────────────────────────────────── */

interface VpsPlanTableProps {
  plans: VPSPlan[];
  categoryLabelFor: (typeClass: string) => string;
}

/* ── Component ──────────────────────────────────────────────── */

export function VpsPlanTable({ plans, categoryLabelFor }: VpsPlanTableProps) {
  const { formatCatalogHourly, formatCatalogMonthly } = useMoneyFormat();
  const rows = useMemo<VpsRow[]>(
    () =>
      plans.map((plan) => {
        const specs = plan.specifications || {};
        // Prefer public sold price; fall back to base+markup for authenticated shapes.
        const soldMonthly =
          typeof plan.price_monthly === 'number' && Number.isFinite(plan.price_monthly)
            ? Number(plan.price_monthly)
            : (Number(plan.base_price) || 0) + (Number(plan.markup_price) || 0);
        const soldHourly =
          typeof plan.price_hourly === 'number' && Number.isFinite(plan.price_hourly)
            ? Number(plan.price_hourly)
            : soldMonthly / 730;

        const memoryGb = specs.memory_gb ?? (specs.memory ? Math.round(specs.memory / 1024) : 0);
        const storageGb = specs.storage_gb ?? (specs.disk ? Math.round(specs.disk / 1024) : 0);
        const transferGb = specs.transfer_gb || specs.bandwidth_gb || specs.transfer || 0;

        const backupSold =
          typeof plan.backup_upcharge_monthly === 'number'
            ? (Number(plan.backup_price_monthly) || 0) + (Number(plan.backup_upcharge_monthly) || 0)
            : Number(plan.backup_price_monthly) || 0;

        return {
          id: plan.id,
          name: plan.name,
          typeClass: plan.type_class || '',
          totalMonthly: soldMonthly,
          totalHourly: soldHourly,
          vcpus: specs.vcpus || 0,
          memoryGb,
          storageGb,
          transferGb,
          networkOutMbits: plan.network_out || 0,
          backupsIncluded: !!(plan.daily_backups_enabled || plan.weekly_backups_enabled),
          backupPrice: backupSold,
        };
      }),
    [plans],
  );

  const columns = useMemo<ColumnDef<VpsRow>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Plan',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="min-w-[140px]">
            <span className="font-medium">{row.original.name}</span>
            {row.original.typeClass && (
              <div className="mt-1">
                <Badge variant="secondary" className="text-xs capitalize">
                  {categoryLabelFor(row.original.typeClass)}
                </Badge>
              </div>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'totalMonthly',
        header: 'Monthly',
        cell: ({ row }) => (
          <div className="min-w-[100px]">
            <span className="font-semibold">{formatCatalogMonthly(row.original.totalMonthly)}</span>
            <span className="text-muted-foreground">/mo</span>
            <div className="text-xs text-muted-foreground">
              {formatCatalogHourly(row.original.totalHourly)}/hr
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'vcpus',
        header: 'vCPU',
        cell: ({ row }) => (
          <span className="tabular-nums">{row.original.vcpus}</span>
        ),
        meta: { cellClassName: 'text-right', headerClassName: 'text-right' },
      },
      {
        accessorKey: 'memoryGb',
        header: 'Memory',
        cell: ({ row }) => (
          <span className="tabular-nums">{row.original.memoryGb} GB</span>
        ),
        meta: { cellClassName: 'text-right', headerClassName: 'text-right' },
      },
      {
        accessorKey: 'storageGb',
        header: 'Storage',
        cell: ({ row }) => (
          <span className="tabular-nums">{row.original.storageGb} GB SSD</span>
        ),
        meta: { cellClassName: 'text-right', headerClassName: 'text-right' },
      },
      {
        accessorKey: 'transferGb',
        header: 'Transfer',
        cell: ({ row }) => {
          const gb = row.original.transferGb;
          return (
            <span className="tabular-nums">
              {gb >= 1000 ? `${gb / 1000} TB` : `${gb} GB`}
            </span>
          );
        },
        meta: { cellClassName: 'text-right', headerClassName: 'text-right' },
      },
      {
        accessorKey: 'networkOutMbits',
        header: 'Network Out',
        cell: ({ row }) => (
          <span className="tabular-nums">
            {formatNetworkSpeed(row.original.networkOutMbits)}
          </span>
        ),
        meta: { cellClassName: 'text-right', headerClassName: 'text-right' },
      },
      {
        id: 'backups',
        header: 'Backups',
        enableSorting: false,
        cell: ({ row }) => {
          if (row.original.backupsIncluded) {
            return <Badge variant="secondary">Included</Badge>;
          }
          return (
            <div>
              <Badge variant="outline">Add-on</Badge>
              {row.original.backupPrice > 0 && (
                <div className="mt-0.5 text-xs text-muted-foreground">
                  +{formatCatalogMonthly(row.original.backupPrice)}/mo
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'cta',
        header: '',
        enableSorting: false,
        cell: () => (
          <Button asChild size="sm">
            <Link to="/register">
              Get started
              <ArrowRight className="ml-1 h-3.5 w-3.5" />
            </Link>
          </Button>
        ),
      },
    ],
    [categoryLabelFor, formatCatalogHourly, formatCatalogMonthly],
  );

  return (
    <PricingDataTable
      data={rows}
      columns={columns}
      emptyMessage="No VPS plans available for this category."
      defaultSort="totalMonthly"
    />
  );
}
