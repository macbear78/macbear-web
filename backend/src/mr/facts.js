import { normUrl } from "./util.js";

/**
 * Keeps only facts whose source URL is one the search call really returned (search results or
 * citations). The stored URL and title come from that source, not from the model's JSON.
 */
export function acceptFacts(facts, sources) {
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
    const published = f.published_at || src.pageAge || null;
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
