import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Database, RefreshCw, Search } from 'lucide-react';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
}

interface DataTableProps<T> {
  title: string;
  subtitle?: string;
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  searchPlaceholder?: string;
  searchFilter?: (row: T, query: string) => boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  toolbarRight?: React.ReactNode;
}

export function DataTable<T>({
  title,
  subtitle,
  columns,
  rows,
  rowKey,
  loading = false,
  error = null,
  onRetry,
  searchPlaceholder = 'Search records...',
  searchFilter,
  emptyTitle = 'No records yet',
  emptyDescription = 'Records will appear here once provisioned in the active phase.',
  emptyActionLabel,
  onEmptyAction,
  toolbarRight,
}: DataTableProps<T>) {
  const [query, setQuery] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const processedRows = useMemo(() => {
    let result = rows;
    const trimmed = query.trim().toLowerCase();
    if (trimmed && searchFilter) {
      result = result.filter((row) => searchFilter(row, trimmed));
    }
    if (sortCol) {
      const colDef = columns.find((c) => c.key === sortCol);
      if (colDef?.sortValue) {
        const getter = colDef.sortValue;
        result = [...result].sort((a, b) => {
          const av = getter(a);
          const bv = getter(b);
          if (av < bv) return sortDir === 'asc' ? -1 : 1;
          if (av > bv) return sortDir === 'asc' ? 1 : -1;
          return 0;
        });
      }
    }
    return result;
  }, [rows, query, searchFilter, sortCol, sortDir, columns]);

  const handleSort = (colKey: string, sortable: boolean) => {
    if (!sortable) return;
    if (sortCol === colKey) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(colKey);
      setSortDir('asc');
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h3>
          {subtitle && (
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {searchFilter && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-48 sm:w-56 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}
          {toolbarRight}
        </div>
      </div>

      {error ? (
        <div className="p-8 text-center">
          <p className="text-sm font-medium text-red-700 dark:text-red-400">{error}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          )}
        </div>
      ) : loading ? (
        <div className="p-5 space-y-3 animate-pulse">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="h-9 w-full rounded-lg bg-slate-100 dark:bg-slate-800/70" />
          ))}
        </div>
      ) : processedRows.length === 0 ? (
        <div className="px-6 py-10 text-center">
          <Database className="mx-auto h-7 w-7 text-slate-400" />
          <h4 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">{emptyTitle}</h4>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            {emptyDescription}
          </p>
          {emptyActionLabel && onEmptyAction && (
            <button
              type="button"
              onClick={onEmptyAction}
              className="mt-4 inline-flex items-center rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 transition-colors"
            >
              {emptyActionLabel}
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                {columns.map((col) => {
                  const sortable = Boolean(col.sortValue);
                  const alignClass =
                    col.align === 'right'
                      ? 'text-right'
                      : col.align === 'center'
                      ? 'text-center'
                      : 'text-left';
                  return (
                    <th key={col.key} className={`py-2.5 px-4 whitespace-nowrap ${alignClass}`}>
                      {sortable ? (
                        <button
                          type="button"
                          onClick={() => handleSort(col.key, sortable)}
                          className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white transition-colors"
                        >
                          <span>{col.header}</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      ) : (
                        col.header
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {processedRows.map((row) => (
                <tr
                  key={rowKey(row)}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                >
                  {columns.map((col) => {
                    const alignClass =
                      col.align === 'right'
                        ? 'text-right tabular-nums'
                        : col.align === 'center'
                        ? 'text-center'
                        : 'text-left';
                    return (
                      <td key={col.key} className={`py-2.5 px-4 ${alignClass}`}>
                        {col.render(row)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
