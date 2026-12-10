import {
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import type {
  Column,
  ColumnDef,
  ColumnFiltersState,
  OnChangeFn,
  PaginationState,
  Row,
  RowSelectionState,
  SortingState,
  VisibilityState,
} from "@tanstack/react-table";
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronsUpDown, Search, SlidersHorizontal } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DataTablePagination } from "./data-table-pagination.js";
import { DataTableSkeleton } from "./data-table-skeleton.js";
import { BulkActionBar, type BulkAction } from "./BulkActionBar.js";
import {
  FilterSidebar,
  type FilterSidebarGroup,
  type FilterSidebarValues,
} from "./FilterSidebar.js";

/** Stable empty list — never allocate `data ?? []` per render. */
const EMPTY_DATA: never[] = [];
const EMPTY_FILTERS: FilterSidebarGroup[] = [];
const EMPTY_FILTER_VALUES: FilterSidebarValues = {};

function emptyData<T>(): T[] {
  return EMPTY_DATA as T[];
}

export function createSelectColumn<TData>(): ColumnDef<TData> {
  return {
    id: "select",
    header: ({ table }) => (
      <Checkbox
        checked={
          table.getIsAllPageRowsSelected()
            ? true
            : table.getIsSomePageRowsSelected()
              ? "indeterminate"
              : false
        }
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(value === true)}
        aria-label="Select all"
        onClick={(event) => event.stopPropagation()}
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={(value) => row.toggleSelected(value === true)}
        aria-label="Select row"
        onClick={(event) => event.stopPropagation()}
        disabled={!row.getCanSelect()}
      />
    ),
    enableSorting: false,
    enableHiding: false,
    meta: { className: "w-10" },
  };
}

export function DataTableColumnHeader<TData, TValue>({
  column,
  title,
}: {
  column: Column<TData, TValue>;
  title: string;
}) {
  if (!column.getCanSort()) {
    return <span>{title}</span>;
  }
  const sorted = column.getIsSorted();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="-ml-2 h-8"
      onClick={() => {
        if (sorted === "asc") column.toggleSorting(true);
        else if (sorted === "desc") column.clearSorting();
        else column.toggleSorting(false);
      }}
    >
      {title}
      {sorted === "asc" ? (
        <ArrowUp className="size-3.5" />
      ) : sorted === "desc" ? (
        <ArrowDown className="size-3.5" />
      ) : (
        <ChevronsUpDown className="size-3.5 text-muted-foreground" />
      )}
    </Button>
  );
}

export interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[];
  data?: TData[] | null;
  className?: string;
  emptyState?: ReactNode;
  isLoading?: boolean;
  pageSize?: number;
  pageSizeOptions?: number[];
  searchPlaceholder?: string;
  searchKey?: string;
  /** Multi-field client search when `searchKey` is omitted. */
  getSearchText?: (row: TData) => string;
  enableSearch?: boolean;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  filters?: FilterSidebarGroup[];
  filterValues?: FilterSidebarValues;
  onFilterValuesChange?: (next: FilterSidebarValues) => void;
  bulkActions?: BulkAction<TData>[];
  onSelectionChange?: (selectedRows: TData[]) => void;
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: Dispatch<SetStateAction<RowSelectionState>>;
  getRowId?: (originalRow: TData, index: number, parent?: Row<TData>) => string;
  toolbar?: ReactNode;
  onRowClick?: (row: TData) => void;
  enableRowSelection?: boolean | ((row: Row<TData>) => boolean);
  /** Parent owns paging (server-side lists). */
  manualPagination?: boolean;
  pageCount?: number;
  pagination?: PaginationState;
  onPaginationChange?: OnChangeFn<PaginationState>;
  /** Parent owns search/filters (server-side lists). */
  manualFiltering?: boolean;
  hidePagination?: boolean;
}

export function DataTable<TData, TValue>({
  columns,
  data,
  className,
  emptyState,
  isLoading = false,
  pageSize = 10,
  pageSizeOptions,
  searchPlaceholder = "Search…",
  searchKey,
  getSearchText,
  enableSearch = true,
  searchValue,
  onSearchChange,
  filters,
  filterValues,
  onFilterValuesChange,
  bulkActions,
  onSelectionChange,
  rowSelection: controlledRowSelection,
  onRowSelectionChange,
  getRowId,
  toolbar,
  onRowClick,
  enableRowSelection,
  manualPagination = false,
  pageCount,
  pagination: controlledPagination,
  onPaginationChange,
  manualFiltering = false,
  hidePagination = false,
}: DataTableProps<TData, TValue>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [uncontrolledRowSelection, setUncontrolledRowSelection] =
    useState<RowSelectionState>({});
  const [uncontrolledGlobalFilter, setUncontrolledGlobalFilter] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [internalFilterValues, setInternalFilterValues] =
    useState<FilterSidebarValues>(EMPTY_FILTER_VALUES);
  const [internalPagination, setInternalPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize,
  });

  const tableData = useMemo(
    () => (data == null ? emptyData<TData>() : data),
    [data],
  );
  const filterList = useMemo(
    () => (filters && filters.length > 0 ? filters : EMPTY_FILTERS),
    [filters],
  );
  const resolvedFilterValues = filterValues ?? internalFilterValues;
  const globalFilter = searchValue ?? uncontrolledGlobalFilter;

  const rowSelection = controlledRowSelection ?? uncontrolledRowSelection;
  const pagination = controlledPagination ?? internalPagination;

  const setGlobalFilter = (value: string) => {
    onSearchChange?.(value);
    if (searchValue === undefined) {
      setUncontrolledGlobalFilter(value);
    }
  };

  const updateRowSelection = (
    updater: RowSelectionState | ((selection: RowSelectionState) => RowSelectionState),
  ) => {
    const previous = controlledRowSelection ?? uncontrolledRowSelection;
    const next =
      typeof updater === "function"
        ? (updater as (selection: RowSelectionState) => RowSelectionState)(
            previous,
          )
        : updater;
    if (controlledRowSelection === undefined) {
      setUncontrolledRowSelection(next);
    }
    onRowSelectionChange?.(next);
  };

  const handlePaginationChange: OnChangeFn<PaginationState> = (updater) => {
    const previous = controlledPagination ?? internalPagination;
    const next = typeof updater === "function" ? updater(previous) : updater;
    if (controlledPagination === undefined) {
      setInternalPagination(next);
    }
    onPaginationChange?.(next);
  };

  const table = useReactTable({
    data: tableData,
    columns,
    state: {
      sorting,
      columnFilters: manualFiltering ? [] : columnFilters,
      columnVisibility,
      rowSelection,
      globalFilter: manualFiltering ? "" : globalFilter,
      pagination,
    },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: updateRowSelection,
    onGlobalFilterChange: (updater) => {
      const next = typeof updater === "function" ? updater(globalFilter) : updater;
      setGlobalFilter(String(next ?? ""));
    },
    onPaginationChange: handlePaginationChange,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getRowId,
    enableRowSelection,
    manualPagination,
    manualFiltering,
    pageCount: manualPagination ? pageCount : undefined,
    autoResetPageIndex: false,
    globalFilterFn: (row, columnId, filterValue) => {
      const needle = String(filterValue ?? "").toLowerCase();
      if (!needle) return true;
      if (getSearchText) {
        return getSearchText(row.original).toLowerCase().includes(needle);
      }
      if (searchKey) {
        const raw = row.getValue(searchKey);
        return String(raw ?? "").toLowerCase().includes(needle);
      }
      const raw = row.getValue(columnId);
      return String(raw ?? "").toLowerCase().includes(needle);
    },
    defaultColumn: {
      filterFn: (row, id, value) => {
        if (Array.isArray(value)) {
          if (value.length === 0) return true;
          return value.includes(String(row.getValue(id) ?? ""));
        }
        if (typeof value === "string") {
          if (!value) return true;
          return String(row.getValue(id) ?? "")
            .toLowerCase()
            .includes(value.toLowerCase());
        }
        return true;
      },
    },
  });

  useEffect(() => {
    if (controlledPagination) return;
    table.setPageSize(pageSize);
  }, [table, pageSize, controlledPagination]);

  useEffect(() => {
    if (manualFiltering || !searchKey) return;
    table.getColumn(searchKey)?.setFilterValue(globalFilter);
  }, [globalFilter, searchKey, table, manualFiltering]);

  useEffect(() => {
    if (manualFiltering || filterList.length === 0) return;
    setColumnFilters(
      filterList
        .map((group) => ({
          id: group.id,
          value: resolvedFilterValues[group.id] ?? [],
        }))
        .filter((item) => Array.isArray(item.value) && item.value.length > 0),
    );
  }, [filterList, resolvedFilterValues, manualFiltering]);

  useEffect(() => {
    if (!onSelectionChange) return;
    const selectedRows = table
      .getFilteredSelectedRowModel()
      .rows.map((row) => row.original);
    onSelectionChange(selectedRows);
  }, [rowSelection, onSelectionChange, table]);

  const columnCount = columns.length || 1;
  const hasRows = table.getRowModel().rows.length > 0;
  const selectedRows = table
    .getFilteredSelectedRowModel()
    .rows.map((row) => row.original);
  const showBulk = Boolean(bulkActions && bulkActions.length > 0);

  const handleFilterChange = (next: FilterSidebarValues) => {
    if (onFilterValuesChange) {
      onFilterValuesChange(next);
    } else {
      setInternalFilterValues(next);
    }
  };

  return (
    <div className={cn("space-y-3", className)}>
      {(enableSearch || filterList.length > 0 || toolbar) && (
        <div className="flex flex-wrap items-center gap-2">
          {enableSearch ? (
            <div className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={globalFilter}
                onChange={(event) => setGlobalFilter(event.target.value)}
                placeholder={searchPlaceholder}
                className="pl-8"
              />
            </div>
          ) : null}
          {filterList.length > 0 ? (
            <Button
              type="button"
              variant={filtersOpen ? "secondary" : "outline"}
              size="sm"
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <SlidersHorizontal className="size-3.5" />
              Filters
            </Button>
          ) : null}
          {toolbar}
        </div>
      )}

      <div className="flex min-w-0 gap-3">
        {filtersOpen && filterList.length > 0 ? (
          <FilterSidebar
            filters={filterList}
            values={resolvedFilterValues}
            onChange={handleFilterChange}
          />
        ) : null}

        <div className="min-w-0 flex-1 space-y-3">
          {showBulk ? (
            <BulkActionBar
              count={selectedRows.length}
              rows={selectedRows}
              actions={bulkActions ?? []}
              onClear={() => table.resetRowSelection()}
            />
          ) : null}

          <div className="overflow-auto rounded-lg border border-border bg-card">
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map((headerGroup) => (
                  <TableRow key={headerGroup.id}>
                    {headerGroup.headers.map((header) => (
                      <TableHead
                        key={header.id}
                        className={cn(
                          "whitespace-nowrap",
                          header.column.columnDef.meta?.className,
                          header.column.columnDef.meta?.headerClassName,
                        )}
                      >
                        {header.isPlaceholder
                          ? null
                          : flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <DataTableSkeleton columns={columnCount} />
                ) : hasRows ? (
                  table.getRowModel().rows.map((row) => (
                    <TableRow
                      key={row.id}
                      data-state={row.getIsSelected() ? "selected" : undefined}
                      className={onRowClick ? "cursor-pointer" : undefined}
                      onClick={
                        onRowClick ? () => onRowClick(row.original) : undefined
                      }
                    >
                      {row.getVisibleCells().map((cell) => (
                        <TableCell
                          key={cell.id}
                          className={cn(
                            cell.column.columnDef.meta?.className,
                            cell.column.columnDef.meta?.cellClassName,
                          )}
                        >
                          {flexRender(
                            cell.column.columnDef.cell,
                            cell.getContext(),
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={columnCount} className="h-24 text-center">
                      {emptyState ?? (
                        <div className="text-sm text-muted-foreground">
                          No data available.
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          {!hidePagination ? (
            <DataTablePagination
              table={table}
              pageSizeOptions={pageSizeOptions}
              showSelectedCount={showBulk || Boolean(controlledRowSelection)}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
