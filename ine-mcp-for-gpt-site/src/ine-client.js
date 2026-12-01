// -----------------------------------------------------------------------------
// Copyright (C) 2025 Instituto Nacional de Estadística (INE)
// EUPL-1.2 adaptation of the INE MCP HTTP client and search utilities for
// ChatGPT Sites Worker gateways. See LICENSE and NOTICE.md.
// Original project: https://github.com/es-ine/mcp
// -----------------------------------------------------------------------------

export const INE_API_BASE = "https://servicios.ine.es/wstempus/js/ES";
export const INE_TABLE_URL = "https://www.ine.es/jaxiT3/Tabla.htm?t={table_id}";
const PAGE_SIZE = 500;
const MAX_PAGES = 50;
const MAX_CONCURRENCY = 8;
const REQUEST_TIMEOUT_MS = 60_000;
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);
const STOP_WORDS = new Set([
  "los", "las", "del", "por", "con", "una", "uno", "para", "que", "sus",
  "segun", "entre", "sobre", "como", "este", "esta", "cual", "cuales",
  "the", "and", "for", "with", "from", "that", "this",
]);

let activeRequests = 0;
const requestWaiters = [];

async function withConcurrencyLimit(work) {
  if (activeRequests >= MAX_CONCURRENCY) {
    await new Promise((resolve) => requestWaiters.push(resolve));
  }
  activeRequests += 1;
  try {
    return await work();
  } finally {
    activeRequests -= 1;
    requestWaiters.shift()?.();
  }
}

function makeQuery(params) {
  const query = new URLSearchParams();
  if (params instanceof URLSearchParams) {
    for (const [key, value] of params) query.append(key, value);
  } else if (Array.isArray(params)) {
    for (const [key, value] of params) {
      if (value !== undefined && value !== null) query.append(key, String(value));
    }
  } else if (params && typeof params === "object") {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) {
        for (const item of value) query.append(key, String(item));
      } else {
        query.append(key, String(value));
      }
    }
  }
  return query;
}

export class IneHttpError extends Error {
  constructor(status, body = "") {
    super(`INE API HTTP ${status}: ${body.slice(0, 200)}`);
    this.name = "IneHttpError";
    this.status = status;
    this.body = body;
  }
}

export class IneJsonError extends Error {
  constructor() {
    super("The INE API returned a response that is not valid JSON.");
    this.name = "IneJsonError";
  }
}

export async function ineGet(endpoint, params = undefined, retries = 3) {
  const query = makeQuery(params);
  const url = `${INE_API_BASE}/${endpoint}${query.size ? `?${query}` : ""}`;
  const attempts = Math.max(1, retries);

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const lastAttempt = attempt === attempts - 1;
    try {
      const reply = await withConcurrencyLimit(async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
          const response = await fetch(url, {
            method: "GET",
            headers: { accept: "application/json" },
            redirect: "follow",
            signal: controller.signal,
          });
          return { status: response.status, ok: response.ok, body: await response.text() };
        } finally {
          clearTimeout(timer);
        }
      });

      if (RETRYABLE_STATUS.has(reply.status) && !lastAttempt) {
        await new Promise((resolve) => setTimeout(resolve, 1000 * (2 ** attempt)));
        continue;
      }
      if (!reply.ok) throw new IneHttpError(reply.status, reply.body);
      const body = reply.body;
      try {
        return JSON.parse(body);
      } catch {
        throw new IneJsonError();
      }
    } catch (error) {
      const retryableNetworkError =
        error?.name === "AbortError" || error?.name === "TimeoutError" || error instanceof TypeError;
      if (retryableNetworkError && !lastAttempt) {
        await new Promise((resolve) => setTimeout(resolve, 1000 * (2 ** attempt)));
        continue;
      }
      throw error;
    }
  }
  throw new Error("INEClient.get: retry loop finished without result");
}

function endpointSupportsPagination(endpoint) {
  return !endpoint.startsWith("SERIES_TABLA");
}

export async function ineGetAllPages(endpoint, params = undefined, maxPages = MAX_PAGES) {
  const baseParams = makeQuery(params);
  if (!endpointSupportsPagination(endpoint)) {
    const response = await ineGet(endpoint, baseParams);
    return Array.isArray(response) ? response : [];
  }

  const accumulated = [];
  let previousPage = null;
  for (let page = 1; page <= maxPages; page += 1) {
    const pageParams = new URLSearchParams(baseParams);
    pageParams.set("page", String(page));
    const response = await ineGet(endpoint, pageParams);
    if (!Array.isArray(response) || response.length === 0) break;
    if (previousPage !== null && JSON.stringify(response) === JSON.stringify(previousPage)) break;
    accumulated.push(...response);
    previousPage = response;
    if (response.length < PAGE_SIZE) break;
  }
  return accumulated;
}

function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function words(text) {
  return normalize(text).match(/[a-z0-9]+/g) || [];
}

function root(word) {
  if (word.length >= 6) return word.slice(0, 5);
  if (word.length > 3 && word.endsWith("s")) return word.slice(0, -1);
  return word;
}

function roots(phrase) {
  return words(phrase)
    .filter((word) => (word.length > 2 || /^\d+$/.test(word)) && !STOP_WORDS.has(word))
    .map((word) => [word, root(word)]);
}

const HTML_ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú",
  Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú",
  ntilde: "ñ", Ntilde: "Ñ", ordm: "º", ordf: "ª", auml: "ä", ouml: "ö",
};

function htmlUnescape(text) {
  return String(text || "").replace(/&(#x[\da-f]+|#\d+|[a-z][a-z\d]+);/gi, (whole, entity) => {
    if (entity[0] === "#") {
      const isHex = entity[1]?.toLowerCase() === "x";
      const point = Number.parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      return Number.isFinite(point) ? String.fromCodePoint(point) : whole;
    }
    return HTML_ENTITIES[entity] ?? whole;
  });
}

function itemWords(item) {
  const parts = ["Nombre", "Codigo", "Cod_IOE", "Id"].map((key) => String(item?.[key] || ""));
  for (const value of Object.values(item || {})) {
    if (value && typeof value === "object" && !Array.isArray(value) && value.Nombre) {
      parts.push(String(value.Nombre));
    }
  }
  return words(parts.join(" "));
}

function descriptionWords(item) {
  return [...new Set(words(htmlUnescape(item?.Descripcion || "")))].sort();
}

function matches(candidateWords, wantedRoot) {
  return candidateWords.some((word) => word.startsWith(wantedRoot));
}

export function compact(item) {
  const output = {};
  for (const [key, value] of Object.entries(item || {})) {
    if (value === null || value === "" || (Array.isArray(value) && value.length === 0)) continue;
    if (typeof value === "object") {
      if (!Array.isArray(value) && value.Nombre) output[key] = value.Nombre;
      continue;
    }
    output[key] = value;
  }
  return output;
}

export function filterItems(items, query = null, limit = 50) {
  const total = items.length;
  let selected = items;
  let filterMode = "no_filter";
  const wantedRoots = query ? roots(query).map(([, value]) => value) : [];

  if (wantedRoots.length) {
    const allMatches = items.filter((item) => {
      const candidate = itemWords(item);
      return wantedRoots.every((wanted) => matches(candidate, wanted));
    });
    if (allMatches.length) {
      selected = allMatches;
      filterMode = "all_words";
    } else {
      const anyMatches = items.filter((item) => {
        const candidate = itemWords(item);
        return wantedRoots.some((wanted) => matches(candidate, wanted));
      });
      if (anyMatches.length) {
        selected = anyMatches;
        filterMode = "any_word";
      } else {
        filterMode = "no_matches_returning_all";
      }
    }
  }

  return {
    total_catalog: total,
    matches: selected.length,
    filter_mode: filterMode,
    truncated: selected.length > limit,
    items: selected.slice(0, limit).map(compact),
  };
}

export function searchMultiple(items, phrases, limit = 100, useDescription = false) {
  const parsed = (phrases || [])
    .map((phrase) => [phrase, roots(phrase)])
    .filter(([, phraseRoots]) => phraseRoots.length > 0);
  const found = [];

  for (const item of items) {
    const nameWords = itemWords(item);
    const descWords = useDescription ? descriptionWords(item) : [];
    const hitsName = [];
    const hitsDescription = [];
    for (const [phrase, phraseRoots] of parsed) {
      if (phraseRoots.every(([, wanted]) => matches(nameWords, wanted))) {
        hitsName.push(phrase);
      } else if (
        descWords.length &&
        phraseRoots.every(([, wanted]) => matches(nameWords, wanted) || matches(descWords, wanted))
      ) {
        hitsDescription.push(phrase);
      }
    }
    if (hitsName.length || hitsDescription.length) found.push({ item, hitsName, hitsDescription });
  }

  let filterMode = `union_of_phrases${useDescription ? "+description" : ""}`;
  if (!found.length) {
    filterMode = `any_word${useDescription ? "+description" : ""}`;
    for (const item of items) {
      const nameWords = itemWords(item);
      const descWords = useDescription ? descriptionWords(item) : [];
      const hitsName = [...new Set(parsed.flatMap(([, phraseRoots]) =>
        phraseRoots.filter(([, wanted]) => matches(nameWords, wanted)).map(([word]) => word),
      ))].sort();
      const hitsDescription = [...new Set(parsed.flatMap(([, phraseRoots]) =>
        phraseRoots.filter(([, wanted]) => matches(descWords, wanted)).map(([word]) => word),
      ))].filter((word) => !hitsName.includes(word)).sort();
      if (hitsName.length || hitsDescription.length) found.push({ item, hitsName, hitsDescription });
    }
  }

  if (!found.length) {
    return {
      total_catalog: items.length,
      matches: items.length,
      filter_mode: "no_matches_returning_all",
      truncated: items.length > limit,
      items: items.slice(0, limit).map(compact),
    };
  }

  found.sort((left, right) =>
    (right.hitsName.length + right.hitsDescription.length) -
    (left.hitsName.length + left.hitsDescription.length),
  );
  const output = found.slice(0, limit).map(({ item, hitsName, hitsDescription }) => {
    const entry = { ...compact(item), matched_terms: [...hitsName, ...hitsDescription] };
    if (useDescription) {
      entry.matched_in_name = hitsName;
      entry.matched_only_in_description = hitsDescription;
    }
    return entry;
  });
  return {
    total_catalog: items.length,
    matches: found.length,
    filter_mode: filterMode,
    truncated: found.length > limit,
    items: output,
  };
}

export function search(items, queries, limit = 50, useDescription = false) {
  return !queries || queries.length === 0
    ? filterItems(items, null, limit)
    : searchMultiple(items, queries, limit, useDescription);
}

export function handleApiError(error) {
  if (error instanceof IneHttpError) {
    if (error.status === 404) {
      return "Error 404: Resource not found. Check that the operation or table identifier is correct. Use 'ine_select_operation' to view available operations.";
    }
    if (error.status === 400) return "Error 400: Bad request. Review the sent parameters (identifiers, filters, etc.).";
    if (error.status === 429) return "Error 429: Too many requests. Wait a few seconds before retrying.";
    if (error.status >= 500) return `Error ${error.status}: Internal failure in INE servers. Please try again later.`;
    return `HTTP Error ${error.status}: ${error.body.slice(0, 200)}`;
  }
  if (error?.name === "AbortError" || error?.name === "TimeoutError") {
    return "Error: Timeout. The INE API took too long to respond. Please try again or reduce the number of requested results.";
  }
  if (error instanceof TypeError) return "Connection error: Cannot reach the INE API. Check the connection and try again.";
  if (error instanceof IneJsonError || error instanceof SyntaxError) {
    return "Error: The INE API returned a response that is not valid JSON (possibly an unexpected redirect or error page). Please try again; if it persists, check the identifier used.";
  }
  return `Unexpected error (${error?.name || "Error"}): ${String(error?.message || error)}`;
}
