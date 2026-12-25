import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const promptCache = new Map();

/** Loads prompts/<name>.md and fills {key} placeholders. Unknown keys are left as they are. */
export function prompt(name, values = {}) {
  if (!promptCache.has(name)) {
    promptCache.set(name, readFileSync(join(here, "prompts", `${name}.md`), "utf8").trim());
  }
  return promptCache.get(name).replace(/\{([a-z_]+)\}/g, (m, key) =>
    Object.hasOwn(values, key) ? String(values[key]) : m
  );
}

/** YYYY-MM-DD in Korea time: the day that daily limits count against. */
export function kstDay(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(date);
}

/** Lower-case, no spaces or punctuation: used to spot the same item or question worded slightly differently. */
export function textKey(text, max = 200) {
  return String(text ?? "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .slice(0, max);
}

function bigrams(key) {
  const set = new Set();
  for (let i = 0; i < key.length - 1; i += 1) set.add(key.slice(i, i + 2));
  return set;
}

/** Dice coefficient of character bigrams, 0..1. */
export function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const x = bigrams(a);
  const y = bigrams(b);
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const g of x) if (y.has(g)) common += 1;
  return (2 * common) / (x.size + y.size);
}

/** Canonical form for comparing URLs: http(s) only, no fragment, no trailing slash. Returns null otherwise. */
export function normUrl(raw) {
  try {
    const url = new URL(String(raw ?? "").trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

export function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** Removes the API key from text before it is logged or stored. */
export function redact(text) {
  let out = String(text ?? "");
  for (const secret of [process.env.ANTHROPIC_API_KEY, process.env.CLAUDE_API_KEY]) {
    if (secret && secret.length > 8) out = out.split(secret).join("[redacted]");
  }
  return out.replace(/sk-ant-[A-Za-z0-9_-]+/g, "[redacted]").slice(0, 2000);
}
