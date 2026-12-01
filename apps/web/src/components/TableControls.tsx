import { useId } from "react";

export function TableToolbar({
  search,
  onSearchChange,
  placeholder,
  label,
  total,
  noun,
}: {
  search: string;
  onSearchChange: (value: string) => void;
  placeholder: string;
  label: string;
  total: number;
  noun: string;
}) {
  const inputId = useId();

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="relative w-full sm:max-w-md">
        <label htmlFor={inputId} className="sr-only">
          {label}
        </label>
        <input
          id={inputId}
          type="text"
          inputMode="search"
          autoComplete="off"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder={placeholder}
          className="input pr-8 text-xs"
        />
        {search && (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            aria-label="Clear search"
            className="absolute right-1 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-sm text-ink-500 hover:text-ink-100"
          >
            ×
          </button>
        )}
      </div>
      <div className="text-[11px] text-ink-500" aria-live="polite">
        {total} {noun}
        {total === 1 ? "" : "s"}
      </div>
    </div>
  );
}

export function TablePagination({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}) {
  if (totalItems === 0) return null;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, totalItems);

  return (
    <nav aria-label="Table pagination" className="flex flex-col gap-2 text-xs text-ink-500 sm:flex-row sm:items-center sm:justify-between">
      <span>
        Showing {first}–{last} of {totalItems}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn-secondary px-2 py-1 text-[11px]"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
        >
          Previous
        </button>
        <span className="min-w-[7rem] text-center">
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          className="btn-secondary px-2 py-1 text-[11px]"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages}
        >
          Next
        </button>
      </div>
    </nav>
  );
}
