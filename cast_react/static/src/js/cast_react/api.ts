// Fetching JSON from the django-cast API, with a small in-memory cache so that
// going back to a list or a post already seen does not hit the network again.

import { useEffect, useRef, useState } from "react";
import type { Config } from "./config";
import { t } from "./texts";
import { FILTER_KEYS, type Filters, type PostsFromApi } from "./types";

export type JsonRequest = string | { key: string; load: () => Promise<unknown> };

export function requestKey(request: JsonRequest): string {
  return typeof request === "string" ? request : request.key;
}

interface CacheEntry {
  promise: Promise<unknown>;
  value?: unknown;
  settled: boolean;
}

const cache = new Map<string, CacheEntry>();

export function clearJsonCache(): void {
  cache.clear();
}

export function invalidateJson(url: string): void {
  cache.delete(url);
}

// The cached answer for `url`, if a request for it has already finished.
export function peekJson<T>(url: string): T | undefined {
  const entry = cache.get(url);
  return entry?.settled ? (entry.value as T) : undefined;
}

// The messages are shown to the reader; the browser's own ones are English.
async function requestJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { Accept: "application/json" }, credentials: "same-origin" }).catch(
    (cause: unknown) => {
      throw new Error(t("The server could not be reached."), { cause });
    },
  );
  if (!response.ok) {
    throw new Error(t("The server answered with status %(status)s.", { status: response.status }));
  }
  return (response.json() as Promise<T>).catch((cause: unknown) => {
    throw new Error(t("The server's answer could not be read."), { cause });
  });
}

export function fetchJson<T>(request: JsonRequest, options: { fresh?: boolean } = {}): Promise<T> {
  const key = requestKey(request);
  const cached = cache.get(key);
  if (cached && !options.fresh) {
    return cached.promise as Promise<T>;
  }
  const promise = typeof request === "string" ? requestJson<T>(request) : (request.load() as Promise<T>);
  const entry: CacheEntry = { promise, settled: false };
  cache.set(key, entry);
  promise.then(
    (value) => {
      entry.value = value;
      entry.settled = true;
    },
    () => {
      // A failed request must not stay cached: the next attempt should try again.
      if (cache.get(key) === entry) {
        cache.delete(key);
      }
    },
  );
  return promise;
}

export interface Resource<T> {
  // The newest answer. While another url is loading this is still the previous
  // one, so a list stays on screen while the next page is fetched.
  data: T | null;
  // The url `data` belongs to.
  dataUrl: string | null;
  error: Error | null;
  loading: boolean;
  // Fetch the current url again, keeping `data` until the new answer is there.
  reload: () => void;
}

export function useJson<T>(request: JsonRequest | null): Resource<T> {
  const url = request === null ? null : requestKey(request);
  const [, rerender] = useState(0);
  const [failure, setFailure] = useState<{ url: string; error: Error } | null>(null);
  const [reloading, setReloading] = useState(0);
  const latest = useRef<{ url: string; data: T } | null>(null);

  // Cached answers are used in the same render, without a loading state in
  // between: view transitions capture the finished page.
  const cached = url === null ? undefined : peekJson<T>(url);
  if (url !== null && cached !== undefined) {
    latest.current = { url, data: cached };
  }

  useEffect(() => {
    if (request === null) return;
    const url = requestKey(request);
    if (peekJson(url) !== undefined) return;
    let cancelled = false;
    fetchJson<T>(request).then(
      () => {
        if (!cancelled) {
          setFailure(null);
          rerender((count) => count + 1);
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          setFailure({ url, error: error instanceof Error ? error : new Error(String(error)) });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [url, reloading]);

  const error = failure !== null && failure.url === url ? failure.error : null;
  return {
    data: latest.current?.data ?? null,
    dataUrl: latest.current?.url ?? null,
    error,
    loading: url !== null && cached === undefined && error === null,
    reload: () => {
      if (url !== null) {
        invalidateJson(url);
        setFailure(null);
        setReloading((count) => count + 1);
      }
    },
  };
}

// The slug of this theme. Asking for it explicitly keeps the API's HTML in step
// with this app, also when the page was opened as a `?theme=react` preview.
const THEME = "react";

function apiUrl(path: string): URL {
  return new URL(path, window.location.origin);
}

function applyFilters(url: URL, filters: Filters): void {
  for (const key of FILTER_KEYS) {
    const value = filters[key];
    if (value && key !== "o") {
      url.searchParams.set(key, value);
    }
  }
}

export function postListRequest(config: Config, filters: Filters, page: number): JsonRequest {
  const { pageSize } = config;
  const limit = Math.min(pageSize, config.apiLimitMax ?? pageSize);
  const offset = (Math.max(1, page) - 1) * pageSize;
  const url = apiUrl(config.pagesApiUrl);
  url.searchParams.set("child_of", String(config.blogId));
  url.searchParams.set("type", "cast.Post");
  url.searchParams.set("fields", "html_overview,visible_date,cover_image_poster_url");
  // A stable tie-breaker keeps consecutive offsets from overlapping.
  url.searchParams.set("order", filters.o === "visible_date" ? "visible_date,id" : "-visible_date,-id");
  url.searchParams.set("use_post_filter", "true");
  // Without this the API renders posts as it does for feeds, which leaves out the player data.
  url.searchParams.set("render_for_feed", "false");
  url.searchParams.set("theme", THEME);
  applyFilters(url, filters);
  const batchUrl = (start: number, size: number) => {
    const batch = new URL(url);
    batch.searchParams.set("offset", String(start));
    batch.searchParams.set("limit", String(size));
    return batch.toString();
  };

  const firstUrl = batchUrl(offset, limit);
  if (pageSize === limit) return firstUrl;

  return {
    key: `post-list:${pageSize}:${firstUrl}`,
    async load(): Promise<PostsFromApi> {
      // The first batch gives the total, so short final pages need no empty requests.
      const first = await requestJson<PostsFromApi>(firstUrl);
      const end = Math.min(offset + pageSize, first.meta.total_count);
      const rest: Promise<PostsFromApi>[] = [];
      for (let start = offset + limit; start < end; start += limit) {
        rest.push(requestJson<PostsFromApi>(batchUrl(start, Math.min(limit, end - start))));
      }
      const batches = await Promise.all(rest);
      return { meta: first.meta, items: first.items.concat(...batches.map((batch) => batch.items)) };
    },
  };
}

export function facetCountsUrl(config: Config, filters: Filters): string {
  const url = apiUrl(config.facetCountsApiUrl);
  applyFilters(url, filters);
  return url.toString();
}

function postUrl(config: Config, slug: string, pageType: string): URL {
  const url = apiUrl(config.pagesApiUrl);
  url.searchParams.set("child_of", String(config.blogId));
  url.searchParams.set("type", pageType);
  url.searchParams.set("slug", slug);
  return url;
}

export function postDetailUrl(config: Config, slug: string, pageType: string): string {
  const url = postUrl(config, slug, pageType);
  url.searchParams.set(
    "fields",
    "html_detail,visible_date,cover_image_poster_url,comments,comments_security_data,comments_are_enabled",
  );
  url.searchParams.set("render_for_feed", "false");
  url.searchParams.set("theme", THEME);
  return url.toString();
}

// The page type decides what the API returns: read as a plain post, an episode
// has no player, and its comments belong to another object. When no list and no
// entry page named the type, ask for it first.
export function postDetailRequest(config: Config, slug: string, pageType: string): JsonRequest {
  if (pageType) return postDetailUrl(config, slug, pageType);
  const lookupUrl = postUrl(config, slug, "cast.Post").toString();
  return {
    key: `post-detail:${lookupUrl}`,
    async load(): Promise<PostsFromApi> {
      const found = await requestJson<PostsFromApi>(lookupUrl);
      const type = found.items[0]?.meta.type;
      return type ? requestJson<PostsFromApi>(postDetailUrl(config, slug, type)) : found;
    },
  };
}
