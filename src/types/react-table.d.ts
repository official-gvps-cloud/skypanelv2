import '@tanstack/react-table';
import type { RowData } from '@tanstack/react-table';
import type { ReactNode } from 'react';

declare module '@tanstack/react-table' {
  interface ColumnMeta<TData extends RowData, TValue> {
    className?: string;
    cellClassName?: string;
    headerClassName?: string;
    headerTitle?: string;
    skeleton?: ReactNode;
    expandedContent?: (row: TData) => ReactNode;
    autoSize?: boolean;
  }
}