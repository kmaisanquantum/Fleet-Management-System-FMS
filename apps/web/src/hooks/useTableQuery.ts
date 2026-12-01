import { useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";

const DEFAULT_PAGE_SIZE = 25;

function positiveInt(value: string | null, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function useTableQuery<T>(items: T[], pageSize = DEFAULT_PAGE_SIZE) {
  const [params, setParams] = useSearchParams();
  const search = params.get("search") ?? "";
  const requestedPage = positiveInt(params.get("page"), 1);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return items;
    return items.filter((item) => {
      if (item === null || typeof item !== "object") return false;
      return Object.values(item as Record<string, unknown>).some((value) => {
        if (value === null || value === undefined) return false;
        if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
          return String(value).toLowerCase().includes(term);
        }
        return false;
      });
    });
  }, [items, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const pageItems = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page, pageSize]
  );

  useEffect(() => {
    if (requestedPage === page) return;
    const next = new URLSearchParams(params);
    if (page <= 1) next.delete("page");
    else next.set("page", String(page));
    setParams(next, { replace: true });
  }, [page, params, requestedPage, setParams]);

  function setSearch(value: string) {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (value) next.set("search", value);
    else next.delete("search");
    setParams(next, { replace: true });
  }

  function setPage(nextPage: number) {
    const next = new URLSearchParams(params);
    const clamped = Math.min(Math.max(1, nextPage), totalPages);
    if (clamped <= 1) next.delete("page");
    else next.set("page", String(clamped));
    setParams(next, { replace: true });
  }

  return { search, setSearch, page, pageSize, totalPages, filtered, pageItems, setPage };
}
