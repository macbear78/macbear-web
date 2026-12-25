import { kstDay, normUrl } from "./util.js";

const UNIT_DAYS = { hour: 1 / 24, day: 1, week: 7, month: 30, year: 365 };

/**
 * Search results give page ages like "35 days ago"; those lose their meaning once stored, so they
 * become a Korea date (approximate for months and years). Anything else is kept as it is.
 */
export function absoluteDate(value, now = new Date()) {
  const text = String(value ?? "").trim();
  const m = text.match(/^(\d+)\s+(hour|day|week|month|year)s?\s+ago$/i);
  if (!m) return text || null;
  const days = Number(m[1]) * UNIT_DAYS[m[2].toLowerCase()];
  const date = kstDay(new Date(now.getTime() - days * 86400000));
  return ["month", "year"].includes(m[2].toLowerCase()) ? `${date} 무렵` : date;
}

/**
 * Keeps only facts whose source URL is one the search call really returned (search results or
 * citations). The stored URL and title come from that source, not from the model's JSON.
 */
export function acceptFacts(facts, sources, now = new Date()) {
  const accepted = [];
  let rejected = 0;
  for (const f of facts ?? []) {
    const content = String(f?.content ?? "").trim();
    const key = normUrl(f?.source_url);
    const src = key ? sources.get(key) : null;
    if (!content || !src) {
      rejected += 1;
      continue;
    }
    const published = absoluteDate(f.published_at || src.pageAge || null, now);
    accepted.push({
      key,
      content: content.slice(0, 2000),
      sourceUrl: src.url.slice(0, 2048),
      sourceTitle: src.title ? String(src.title).slice(0, 500) : null,
      publishedAt: published ? String(published).slice(0, 40) : null,
    });
  }
  return { accepted, rejected };
}
