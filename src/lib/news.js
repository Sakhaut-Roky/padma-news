import { cache } from "react";
import { normalizeArticle, decodeSegment } from "./news-format.js";
import { categoryOrder } from "./navigation.js";

export const API_BASE = (
  process.env.NEWS_API_BASE_URL ||
  "https://api.padmanews24.com"
).replace(/\/+$/, "");

export function unwrapRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.data)) return payload.data;
  if (payload && Array.isArray(payload.results)) return payload.results;
  return [];
}

export function unwrapObject(payload) {
  if (
    payload &&
    typeof payload === "object" &&
    !Array.isArray(payload) &&
    payload.data &&
    typeof payload.data === "object" &&
    !Array.isArray(payload.data)
  ) {
    return payload.data;
  }
  return payload;
}

export async function newsRequest(path, options = {}) {
  const cleanPath = String(path || "").replace(/^\/+/, "");
  const method = String(options.method || "GET").toUpperCase();
  const isGet = method === "GET";
  const fetchOpts = {
    ...options,
    headers: { ...options.headers },
    signal: options.signal || AbortSignal.timeout(12000),
  };
  if (isGet && !options.cache) {
    fetchOpts.next = { revalidate: 30, ...(options.next || {}) };
  } else if (!isGet) {
    fetchOpts.cache = "no-store";
  }

  const response = await fetch(`${API_BASE}/api/news/${cleanPath}`, fetchOpts);
  if (!response.ok) {
    const error = new Error(`News request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

async function list(path, { maxPages = 5 } = {}) {
  const first = await newsRequest(path);
  const rows = [...unwrapRows(first)];
  if (!first?.next || maxPages <= 1) return rows;

  const baseOrigin = new URL(API_BASE).origin;
  const nextUrl = new URL(first.next, API_BASE);
  if (nextUrl.origin !== baseOrigin || !nextUrl.pathname.startsWith("/api/news/")) {
    return rows;
  }

  const totalCount = Number(first.count) || 0;
  const pageSize = rows.length || 20;

  if (totalCount > 0) {
    const estimatedPages = Math.min(maxPages, Math.ceil(totalCount / pageSize));
    if (estimatedPages <= 1) return rows;
    const baseUrl = new URL(
      `${API_BASE}/api/news/${String(path || "").replace(/^\/+/, "")}`
    );
    const pageRequests = [];
    for (let p = 2; p <= estimatedPages; p += 1) {
      const u = new URL(baseUrl.toString());
      u.searchParams.set("page", String(p));
      const rel = u.pathname.slice("/api/news/".length) + u.search;
      pageRequests.push(newsRequest(rel));
    }
    const settled = await Promise.allSettled(pageRequests);
    for (const res of settled) {
      if (res.status === "fulfilled") {
        rows.push(...unwrapRows(res.value));
      }
    }
    return rows;
  }

  // Fallback when mock/API omits total count: follow `next` links up to maxPages
  let data = first;
  const visited = new Set();
  let fetchedPages = 1;
  while (data?.next && fetchedPages < maxPages && !visited.has(data.next)) {
    visited.add(data.next);
    const next = new URL(data.next, API_BASE);
    if (next.origin !== baseOrigin || !next.pathname.startsWith("/api/news/")) {
      break;
    }
    fetchedPages += 1;
    try {
      data = await newsRequest(
        next.pathname.slice("/api/news/".length) + next.search
      );
      rows.push(...unwrapRows(data));
    } catch {
      break;
    }
  }
  return rows;
}

export const getNewsDataset = cache(async () => {
  const results = await Promise.allSettled([
    list("categories/", { maxPages: 2 }),
    list("articles/", { maxPages: 5 }),
  ]);
  const categories =
    results[0].status === "fulfilled"
      ? results[0].value.map((c) => ({
          id: c.id,
          name: c.name,
          slug: c.slug,
          serial: c.serial ?? null,
          subcategories: [],
        }))
      : [];
  categories.sort((a, b) => {
    const sa = typeof a.serial === "number" ? a.serial : null;
    const sb = typeof b.serial === "number" ? b.serial : null;
    if (sa !== null && sb !== null && sa !== sb) return sa - sb;
    if (sa !== null && sb === null) return -1;
    if (sa === null && sb !== null) return 1;
    return (
      (categoryOrder.indexOf(a.slug) < 0 ? 99 : categoryOrder.indexOf(a.slug)) -
      (categoryOrder.indexOf(b.slug) < 0 ? 99 : categoryOrder.indexOf(b.slug))
    );
  });

  const seenIds = new Set();
  const articles =
    results[1].status === "fulfilled"
      ? results[1].value
          .filter((a) => !a.status || a.status === "PUBLISHED")
          .filter((a) => {
            const key = a.slug || a.id;
            if (!key || seenIds.has(key)) return false;
            seenIds.add(key);
            return true;
          })
          .map(normalizeArticle)
          .sort((a, b) => new Date(b.publishedISO) - new Date(a.publishedISO))
      : [];

  return {
    categories,
    articles,
    dateLabel: new Date().toLocaleDateString("bn-BD", {
      timeZone: "Asia/Dhaka",
      dateStyle: "full",
    }),
    error: results[1].status === "rejected" && articles.length === 0,
  };
});

export const getArticle = cache(async (slug) => {
  try {
    const raw = await newsRequest(
      `articles/${encodeURIComponent(decodeSegment(slug))}/`
    );
    const entity = unwrapObject(raw);
    if (!entity || (!entity.slug && !entity.title)) {
      return { article: null, error: false, notFound: true };
    }
    return {
      article: normalizeArticle(entity),
      error: false,
    };
  } catch (error) {
    return {
      article: null,
      error: error.status !== 404,
      notFound: error.status === 404,
    };
  }
});

export const getCategoryArticles = cache(async (slug, district = "") => {
  const query = new URLSearchParams({
    category: slug,
    ...(district ? { district } : {}),
  });
  try {
    const rows = await list(`articles/?${query}`, { maxPages: 3 });
    return {
      articles: rows
        .filter((a) => !a.status || a.status === "PUBLISHED")
        .map(normalizeArticle),
      error: false,
    };
  } catch {
    return { articles: [], error: true };
  }
});

export const getEditorialBoard = cache(async () => {
  try {
    return await list("editorial-board/", { maxPages: 2 });
  } catch {
    return [];
  }
});

export const getDistrictsList = cache(async () => {
  try {
    return await list("districts/", { maxPages: 2 });
  } catch {
    return [];
  }
});
