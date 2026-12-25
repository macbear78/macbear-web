import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../../src/mr/config.js";
import { runOnce } from "../../src/mr/engine.js";
import { createMockClient, jsonResponse } from "../../src/mr/mockClient.js";
import { MemoryStore } from "../../src/mr/store.js";
import { redact } from "../../src/mr/util.js";

const DAY1 = () => new Date("2026-12-25T00:00:00+09:00");
const DAY2 = () => new Date("2026-12-26T05:00:00+09:00");

function cfg(overrides = {}) {
  return { ...loadConfig(), dailyTokenCap: 300000, ...overrides };
}

function run(store, client, config = cfg(), now = DAY1) {
  store.settings.auto_enabled = store.autoOff ? "0" : "1";
  return runOnce({ store, client, config, now });
}

const steps = (client) => client.calls.map((c) => c.step);

test("no token cap: does not run and makes no API call", async () => {
  const store = new MemoryStore();
  const client = createMockClient();
  const result = await run(store, client, cfg({ dailyTokenCap: 0 }));
  assert.equal(result.status, "not_configured");
  assert.equal(client.calls.length, 0);
  assert.equal(store.runs.length, 0);
});

test("duplicate run: exits at once while another run holds the lock", async () => {
  const store = new MemoryStore();
  store.lockedByOther = true;
  const client = createMockClient();
  const result = await run(store, client);
  assert.equal(result.status, "locked");
  assert.equal(client.calls.length, 0);
  assert.equal(store.runs.length, 0);
});

test("full dry run completes and releases the lock", async () => {
  const store = new MemoryStore();
  const client = createMockClient();
  const result = await run(store, client);
  assert.equal(result.status, "completed");
  assert.equal(store.locked, false);
  assert.equal(store.items.length, 2, "out-of-scope candidate is not stored");
  assert.equal(store.reports.length, 1);
  assert.deepEqual(steps(client).slice(0, 2), ["discover:search", "discover:json"]);
  // usage on the run row equals what the client returned
  assert.equal(store.runs[0].api_calls, client.calls.length);
  assert.equal(store.runs[0].searches, result.usage.searches);
});

test("search call sends max_uses, and the JSON call is separate and has no tools", async () => {
  const client = createMockClient();
  await run(new MemoryStore(), client, cfg({ discoverySearchUses: 4 }));
  const search = client.calls.find((c) => c.step === "discover:search").params;
  assert.equal(search.tools[0].name, "web_search");
  assert.equal(search.tools[0].max_uses, 4);
  const json = client.calls.find((c) => c.step === "discover:json").params;
  assert.equal(json.tools, undefined);
  assert.equal(json.output_config.format.type, "json_schema");
  assert.equal(json.model, cfg().modelLight);
  assert.equal(search.model, cfg().modelMain);
});

test("facts without a source URL from the search results are never stored", async () => {
  const store = new MemoryStore();
  const client = createMockClient();
  const result = await run(store, client);
  assert.ok(store.facts.length > 0);
  for (const f of store.facts) {
    assert.match(f.source_url, /^https?:\/\//);
    assert.ok(!f.source_url.includes("not-in-results"), "URL not in search results was stored");
    assert.ok(!f.source_url.includes("fabricated"), "made-up URL was stored");
  }
  assert.equal(result.summary.rejectedFacts, 4);
});

test("API call limit: stops normally once the daily limit is used up", async () => {
  const store = new MemoryStore();
  const client = createMockClient();
  const result = await run(store, client, cfg({ maxCallsPerDay: 1 }));
  assert.equal(result.status, "stopped_limit");
  assert.equal(result.reason, "api_calls");
  assert.equal(client.calls.length, 1);
  assert.equal(store.runs[0].status, "stopped_limit");
});

test("search limit: max_uses never exceeds what is left today", async () => {
  const client = createMockClient();
  const store = new MemoryStore();
  await run(store, client, cfg({ maxSearchesPerDay: 1 }));
  assert.equal(client.calls[0].params.tools[0].max_uses, 1);
  assert.ok(store.runs[0].searches >= 0);
});

test("search limit already used up: does not start", async () => {
  const store = new MemoryStore();
  await run(store, createMockClient(), cfg({ maxRunsPerDay: 5 }));
  const client = createMockClient();
  const result = await run(store, client, cfg({ maxRunsPerDay: 5, maxSearchesPerDay: store.runs[0].searches }));
  assert.equal(result.status, "limit");
  assert.equal(result.reason, "searches");
  assert.equal(client.calls.length, 0);
});

test("token limit: stops mid-run, and does not start once reached", async () => {
  const store = new MemoryStore();
  const client = createMockClient();
  const result = await run(store, client, cfg({ dailyTokenCap: 7000, maxRunsPerDay: 5 }));
  assert.equal(result.status, "stopped_limit");
  assert.equal(result.reason, "tokens");
  assert.equal(client.calls.length, 2, "only the call that crossed the cap ran past it");

  const again = createMockClient();
  const second = await run(store, again, cfg({ dailyTokenCap: 7000, maxRunsPerDay: 5 }));
  assert.equal(second.status, "limit");
  assert.equal(second.reason, "tokens");
  assert.equal(again.calls.length, 0);
});

test("runs per day: a second run the same day does not start; the next day it does", async () => {
  const store = new MemoryStore();
  assert.equal((await run(store, createMockClient())).status, "completed");
  const sameDay = createMockClient();
  const second = await run(store, sameDay);
  assert.equal(second.status, "limit");
  assert.equal(second.reason, "runs");
  assert.equal(sameDay.calls.length, 0);
  assert.equal((await run(store, createMockClient(), cfg(), DAY2)).status, "completed");
});

test("invalid JSON in discovery: run fails, nothing stored, next run resumes", async () => {
  const store = new MemoryStore();
  const bad = createMockClient({ "discover:json": jsonResponse("{not json") });
  const result = await run(store, bad);
  assert.equal(result.status, "failed");
  assert.equal(store.items.length, 0);
  assert.equal(store.runs[0].stage, "discover");

  const result2 = await run(store, createMockClient(), cfg(), DAY2);
  assert.equal(result2.status, "completed");
  assert.equal(result2.resumedFrom, store.runs[0].id);
  assert.equal(store.runs[0].status, "resumed");
});

test("JSON that does not match the schema counts as invalid", async () => {
  const store = new MemoryStore();
  const result = await run(store, createMockClient({ "discover:json": jsonResponse({ candidates: [{ name: 1 }] }) }));
  assert.equal(result.status, "failed");
  assert.match(result.reason, /does not match the schema/);
});

test("invalid JSON while verifying one item: that item is skipped, the run completes", async () => {
  const store = new MemoryStore();
  let n = 0;
  const client = createMockClient({
    "verify:json": (params, calls) => {
      n += 1;
      if (n === 1) return jsonResponse("oops");
      return createMockClient().create("verify:json", params);
    },
  });
  const result = await run(store, client);
  assert.equal(result.status, "completed");
  const errors = result.summary.verified.filter((v) => v.error);
  assert.equal(errors.length, 1);
});

test("pause_turn: the paused turn is sent back unchanged and counted as a call", async () => {
  const store = new MemoryStore();
  let first = true;
  const client = createMockClient({
    "discover:search": async (params) => {
      if (first) {
        first = false;
        return {
          stop_reason: "pause_turn",
          content: [{ type: "server_tool_use", id: "srvtoolu_p", name: "web_search", input: { query: "q" } }],
          usage: { input_tokens: 100, output_tokens: 10, server_tool_use: { web_search_requests: 1 } },
        };
      }
      return createMockClient().create("discover:search", params);
    },
  });
  const result = await run(store, client);
  assert.equal(result.status, "completed");
  const searchCalls = client.calls.filter((c) => c.step === "discover:search");
  assert.equal(searchCalls.length, 2);
  const resumed = searchCalls[1].params.messages;
  assert.equal(resumed.length, 2);
  assert.equal(resumed[1].role, "assistant");
  assert.equal(resumed[1].content[0].id, "srvtoolu_p");
});

test("max_tokens: the cut-off result is thrown away", async () => {
  const store = new MemoryStore();
  const client = createMockClient({
    crossexam: { stop_reason: "max_tokens", content: [{ type: "text", text: '{"failure_reasons": [' }], usage: { input_tokens: 10, output_tokens: 10 } },
  });
  const result = await run(store, client);
  assert.equal(result.status, "completed");
  assert.ok(result.summary.verified.every((v) => v.error && /max_tokens/.test(v.error)));
  assert.ok(store.items.every((i) => !i.crossexam_json));
});

test("crash in the middle: the next run resumes without repeating finished steps", async () => {
  const store = new MemoryStore();
  let judged = 0;
  const crashing = createMockClient({
    judge: () => {
      judged += 1;
      if (judged === 2) throw new Error("network down");
      return jsonResponse({ verdict: "hold", reason: "모의" });
    },
  });
  const first = await run(store, crashing);
  assert.equal(first.status, "failed");

  const client = createMockClient();
  const second = await run(store, client, cfg(), DAY2);
  assert.equal(second.status, "completed");
  assert.equal(second.resumedFrom, first.runId);
  assert.deepEqual(steps(client), ["judge"], "only the unfinished judge step ran again");
});

test("an excluded item is not proposed again, and feedback reaches the discovery prompt", async () => {
  const store = new MemoryStore();
  await run(store, createMockClient());
  const cafe = store.items.find((i) => i.name.includes("카페"));
  store.feedback.push({ item_id: cafe.id, choice: "exclude", memo: "이미 경쟁 많음" });

  const client = createMockClient();
  const result = await run(store, client, cfg(), DAY2);
  assert.equal(result.status, "completed");
  assert.equal(store.items.filter((i) => i.name.includes("카페")).length, 1);
  assert.ok(result.summary.skipped.user_excluded >= 1);
  const discoverPrompt = client.calls.find((c) => c.step === "discover:search").params.messages[0].content;
  assert.match(discoverPrompt, /카페 냉장고 전력 모니터링: 제외 \(이미 경쟁 많음\)/);
});

test("dropped items are kept with their reason and filtered out later", async () => {
  const store = new MemoryStore();
  await run(store, createMockClient({ judge: jsonResponse({ verdict: "drop", reason: "시장 없음(모의)" }) }));
  assert.ok(store.items.every((i) => i.verdict === "drop" && i.verdict_reason));
  const result = await run(store, createMockClient(), cfg(), DAY2);
  assert.ok(result.summary.skipped.dropped_before >= 1);
});

test("recursion: more_research questions are queued, capped per run and by depth", async () => {
  const store = new MemoryStore();
  const more = { judge: jsonResponse({ verdict: "more_research", reason: "질문 남음" }) };
  await run(store, createMockClient(more), cfg({ maxNewQuestions: 3 }));
  assert.equal(store.questions.length, 3);
  assert.ok(store.questions.every((q) => q.depth === 1 && q.item_id));

  const deep = new MemoryStore();
  const result = await run(deep, createMockClient(more), cfg({ maxDepth: 0 }));
  assert.equal(deep.questions.length, 0);
  assert.ok(result.summary.newQuestions.length === 0);
});

test("queued questions are used in the next run and go one level deeper", async () => {
  const store = new MemoryStore();
  const more = { judge: jsonResponse({ verdict: "more_research", reason: "질문 남음" }) };
  await run(store, createMockClient(more), cfg({ maxNewQuestions: 2 }));
  const client = createMockClient(more);
  await run(store, client, cfg({ maxNewQuestions: 5 }), DAY2);
  const verifyPrompts = client.calls.filter((c) => c.step === "verify:search").map((c) => c.params.messages[0].content);
  assert.ok(verifyPrompts.some((p) => p.includes("카페 사장이 월 1만 원을 낼 의향이 있는가?")));
  assert.ok(store.questions.some((q) => q.depth === 2));
  assert.ok(store.questions.filter((q) => q.depth === 1).every((q) => q.status === "done"));
});

test("not enough evidence: a recommend verdict becomes more_research", async () => {
  const store = new MemoryStore();
  const result = await run(store, createMockClient(), cfg({ minFactsForRecommend: 50 }));
  assert.ok(result.summary.verified.every((v) => v.verdict === "more_research"));
});

test("inferences are stored apart from facts and point at fact ids", async () => {
  const store = new MemoryStore();
  await run(store, createMockClient());
  assert.ok(store.inferences.length > 0);
  const factIds = new Set(store.facts.map((f) => f.id));
  for (const inf of store.inferences) for (const id of inf.fact_ids) assert.ok(factIds.has(id));
  // the verify prompt shows facts only, never earlier inferences
  const client = createMockClient();
  await run(store, client, cfg(), DAY2);
  for (const c of client.calls.filter((x) => x.step === "verify:search")) {
    assert.ok(!c.params.messages[0].content.includes("모의 추론"));
  }
});

test("redact removes the API key from error text", () => {
  process.env.ANTHROPIC_API_KEY = "sk-ant-test-1234567890";
  assert.equal(redact("bad key sk-ant-test-1234567890 here"), "bad key [redacted] here");
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal(redact("x sk-ant-api03-abc_DEF y"), "x [redacted] y");
});

test("search limit on a pause_turn continuation: stops instead of searching past the limit", async () => {
  const store = new MemoryStore();
  const client = createMockClient({
    "discover:search": {
      stop_reason: "pause_turn",
      content: [{ type: "server_tool_use", id: "srvtoolu_p", name: "web_search", input: { query: "q" } }],
      usage: { input_tokens: 100, output_tokens: 10, server_tool_use: { web_search_requests: 1 } },
    },
  });
  const result = await run(store, client, cfg({ maxSearchesPerDay: 2 }));
  assert.equal(result.status, "stopped_limit");
  assert.equal(result.reason, "searches");
  assert.equal(client.calls.length, 1);
  assert.ok(store.runs[0].searches <= 2);
});

test("refusal while verifying: that item is skipped, the run completes", async () => {
  const store = new MemoryStore();
  const client = createMockClient({
    judge: { stop_reason: "refusal", stop_details: { category: "cyber" }, content: [], usage: { input_tokens: 10, output_tokens: 0 } },
  });
  const result = await run(store, client);
  assert.equal(result.status, "completed");
  assert.ok(result.summary.verified.every((v) => /refused/.test(v.error)));
});

test("auto switch off: a cron run does nothing, a manual run still works with the same limits", async () => {
  const store = new MemoryStore();
  const client = createMockClient();
  const off = await runOnce({ store, client, config: cfg(), now: DAY1, trigger: "cron" });
  assert.equal(off.status, "auto_disabled");
  assert.equal(client.calls.length, 0);
  const manual = await runOnce({ store, client, config: cfg(), now: DAY1, trigger: "manual" });
  assert.equal(manual.status, "completed");
  const again = await runOnce({ store, client: createMockClient(), config: cfg(), now: DAY1, trigger: "manual" });
  assert.equal(again.status, "limit");
  assert.equal(again.reason, "runs");
});

test("relative page ages are stored as dates", async () => {
  const { absoluteDate } = await import("../../src/mr/facts.js");
  const now = new Date("2026-12-25T03:00:00+09:00");
  assert.equal(absoluteDate("35 days ago", now), "2026-11-20");
  assert.equal(absoluteDate("1 day ago", now), "2026-12-24");
  assert.equal(absoluteDate("2 weeks ago", now), "2026-12-11");
  assert.equal(absoluteDate("3 months ago", now), "2026-09-26 무렵");
  assert.equal(absoluteDate("2026-08-14", now), "2026-08-14");
  assert.equal(absoluteDate("", now), null);
});
