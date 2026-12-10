/**
 * PricingDataTable — shared headless table for VPS (SKU-as-rows) catalogs.
 *
 * Built on TanStack React Table (headless) with a styled HTML <table>. Columns
 * size to content (table-layout: auto); on narrow viewports the wrapper
 * scrolls horizontally. The first column sticks so plan names stay visible.
 *
 * Numeric columns opt into right alignment via `meta.cellClassName`/`headerClassName`.
 */

import { useState } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PricingDataTableProps<TData extends object> {
  data: TData[];
  columns: ColumnDef<TData>[];
  emptyMessage: string;
  /** Column id to sort ascending by default. */
  defaultSort?: string;
}

function SortIcon({ direction }: { direction: false | 'asc' | 'desc' }) {
  if (direction === 'asc') return <ArrowUp className="h-3.5 w-3.5" aria-hidden />;
  if (direction === 'desc') return <ArrowDown className="h-3.5 w-3.5" aria-hidden />;
  return <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground/40" aria-hidden />;
}

export function PricingDataTable<TData extends object>({
  data,
  columns,
  emptyMessage,
  defaultSort,
}: PricingDataTableProps<TData>) {
  const [sorting, setSorting] = useState<SortingState>(
    defaultSort ? [{ id: defaultSort, desc: false }] : [],
  );

  const table = useReactTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  if (data.length === 0) {
    return (
      <div className="storefront-table p-10 text-center text-sm text-muted-foreground">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="storefront-table overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          {table.getHeaderGroups().map((headerGroup) => (
            <tr key={headerGroup.id}>
              {headerGroup.headers.map((header, index) => {
                const meta = header.column.columnDef.meta;
                const canSort = header.column.getCanSort();
                const sticky = index === 0;
                return (
                  <th
                    key={header.id}
                    scope="col"
                    className={cn(
                      'h-9 whitespace-nowrap bg-muted/70 px-3 text-left align-middle text-xs font-semibold tracking-wide text-muted-foreground',
                      sticky && 'sticky left-0 z-20',
                      meta?.headerClassName,
                    )}
                  >
                    {header.isPlaceholder
                      ? null
                      : canSort
                        ? (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className="inline-flex cursor-pointer items-center gap-1.5 select-none"
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            <SortIcon direction={header.column.getIsSorted()} />
                          </button>
                        )
                        : (
                          <span>
                            {flexRender(header.column.columnDef.header, header.getContext())}
                          </span>
                        )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody className="divide-y divide-border/60">
          {table.getRowModel().rows.map((row) => (
            <tr key={row.id} className="group transition-colors hover:bg-muted/30">
              {row.getVisibleCells().map((cell, index) => {
                const meta = cell.column.columnDef.meta;
                const sticky = index === 0;
                return (
                  <td
                    key={cell.id}
                    className={cn(
                      'bg-card px-3 py-1.5 align-middle group-hover:bg-muted/30',
                      sticky && 'sticky left-0 z-10',
                      meta?.cellClassName,
                    )}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
