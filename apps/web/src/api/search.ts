import { api } from "./client";

export interface SearchResult {
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
  device_imei?: string | null;
}

export interface SearchGroup {
  type: string;
  label: string;
  results: SearchResult[];
}

export interface SearchResponse {
  query: string;
  groups: SearchGroup[];
}

export const searchApi = {
  query: (term: string) =>
    api.get<{ data: SearchResponse }>(`/search?q=${encodeURIComponent(term)}`),
};
