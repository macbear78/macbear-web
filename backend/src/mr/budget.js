import { LimitReached } from "./errors.js";

/**
 * Daily usage counter. Starts from what earlier runs used today and persists every call's usage
 * through `persist` right away, so a crash never loses the count.
 */
export class Budget {
  constructor(config, usedToday, persist) {
    this.config = config;
    this.used = {
      searches: usedToday.searches ?? 0,
      calls: usedToday.calls ?? 0,
      tokens: usedToday.tokens ?? 0,
    };
    this.run = { searches: 0, calls: 0, inputTokens: 0, outputTokens: 0 };
    this.persist = persist;
  }

  remainingSearches() {
    return Math.max(0, this.config.maxSearchesPerDay - this.used.searches);
  }

  /** Throws LimitReached unless one more API call fits in today's call and token limits. */
  assertCall() {
    if (this.used.calls >= this.config.maxCallsPerDay) {
      throw new LimitReached("api_calls", `${this.used.calls}/${this.config.maxCallsPerDay}`);
    }
    if (this.used.tokens >= this.config.dailyTokenCap) {
      throw new LimitReached("tokens", `${this.used.tokens}/${this.config.dailyTokenCap}`);
    }
  }

  async record(usage) {
    const searches = usage?.server_tool_use?.web_search_requests ?? 0;
    const input =
      (usage?.input_tokens ?? 0) +
      (usage?.cache_creation_input_tokens ?? 0) +
      (usage?.cache_read_input_tokens ?? 0);
    const output = usage?.output_tokens ?? 0;
    const delta = { searches, calls: 1, inputTokens: input, outputTokens: output };

    this.used.searches += searches;
    this.used.calls += 1;
    this.used.tokens += input + output;
    this.run.searches += searches;
    this.run.calls += 1;
    this.run.inputTokens += input;
    this.run.outputTokens += output;
    await this.persist(delta);
  }
}

/** Why a run must not start at all, or null. */
export function startBlocker(config, usedToday) {
  if (usedToday.runs >= config.maxRunsPerDay) return "runs";
  if (usedToday.calls >= config.maxCallsPerDay) return "api_calls";
  if (usedToday.tokens >= config.dailyTokenCap) return "tokens";
  if (usedToday.searches >= config.maxSearchesPerDay) return "searches";
  return null;
}
