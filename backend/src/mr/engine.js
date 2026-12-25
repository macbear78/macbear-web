import { Budget, startBlocker } from "./budget.js";
import { loadConfig } from "./config.js";
import { isItemLevelError, LimitReached } from "./errors.js";
import { acceptFacts } from "./facts.js";
import { callModel, searchThenStructure } from "./llm.js";
import { CrossExamSchema, DiscoverySchema, JudgeSchema, SCORE_KEYS, VerifySchema } from "./schemas.js";
import { questionScope } from "./store.js";
import { clampInt, kstDay, normUrl, prompt, redact, similarity, textKey } from "./util.js";

export const VERDICT_KO = {
  candidate: "후보",
  recommend: "추천",
  more_research: "추가 조사",
  hold: "보류",
  drop: "탈락",
};
const SCORE_KO = {
  problem_size: "문제의 크기",
  payment_evidence: "지불 증거",
  competition_gap: "경쟁의 빈틈",
  feasibility: "실행 가능성",
  regulation: "규제 부담",
  customer_access: "고객 접근",
};
const SAME_NAME = 0.75;
const MAX_ATTEMPTS = 3;

const cut = (s, n) => String(s ?? "").trim().slice(0, n);

function freshState() {
  return {
    stage: "discover",
    attempts: 0,
    candidates: [],
    inserted: {},
    discoveryQuestionIds: [],
    newItemIds: [],
    verifyQueue: [],
    progress: {},
    answered: {},
    openQuestions: {},
    verdicts: {},
    itemErrors: {},
    newQuestions: [],
    stats: { discovered: 0, rejectedFacts: 0, skipped: {}, depthCut: 0 },
  };
}

function parseState(json) {
  try {
    const s = JSON.parse(json);
    return s && typeof s.stage === "string" ? { ...freshState(), ...s } : null;
  } catch {
    return null;
  }
}

function daysBetween(a, b) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}

function dayString(value) {
  return value instanceof Date ? kstDay(value) : String(value).slice(0, 10);
}

function describeItem(item) {
  return [
    `이름: ${item.name}`,
    `대상 고객: ${item.target_customer ?? "-"}`,
    `겪는 문제: ${item.problem ?? "-"}`,
    `지금 쓰는 해결책: ${item.current_solution ?? "-"}`,
    `해결 방법: ${item.solution ?? "-"}`,
  ].join("\n");
}

function factsText(facts) {
  if (!facts.length) return "(아직 없음)";
  return facts
    .slice(-40)
    .map((f) => `[F${f.id}] ${f.content} (출처: ${f.source_url}${f.published_at ? `, ${f.published_at}` : ""})`)
    .join("\n");
}

function systemPrompt(ctx) {
  return prompt("common", { scope: ctx.config.scope, today: ctx.today });
}

// 1. 발굴
async function discover(ctx, state) {
  const { store, config } = ctx;
  const questions = await store.pendingDiscoveryQuestions(config.discoveryQuestions);
  const items = await store.listItemsBrief();
  const feedback = await store.feedbackList();

  const user = prompt("discover", {
    questions: questions.length
      ? questions.map((q) => `- ${q.question}`).join("\n")
      : `(없음: 탐색 범위 "${config.scope}" 전체에서 찾는다)`,
    known_items: items.length
      ? items.slice(-150).map((i) => `${i.name}(${VERDICT_KO[i.verdict] ?? i.verdict})`).join(", ")
      : "(없음)",
    feedback: feedback.length
      ? feedback
          .slice(0, 50)
          .map((f) => `- ${f.name}: ${f.choice === "interest" ? "관심" : "제외"}${f.memo ? ` (${f.memo})` : ""}`)
          .join("\n")
      : "(없음)",
  });

  const { data, sources } = await searchThenStructure(ctx, {
    step: "discover",
    system: systemPrompt(ctx),
    user,
    searchUses: config.discoverySearchUses,
    schema: DiscoverySchema,
    task: "메모에 나온 사업 아이템 후보를 최대 10개 JSON으로 정리하라. 각 후보의 근거 사실(facts)을 출처 URL과 함께 넣는다.",
  });

  let rejected = 0;
  state.candidates = data.candidates.slice(0, 10).map((c) => {
    const { accepted, rejected: r } = acceptFacts(c.facts, sources);
    rejected += r;
    return {
      name: cut(c.name, 200),
      targetCustomer: cut(c.target_customer, 2000),
      problem: cut(c.problem, 2000),
      currentSolution: cut(c.current_solution, 2000),
      solution: cut(c.solution, 2000),
      inScope: c.in_scope === true,
      promise: clampInt(c.promise, 1, 5, 3),
      facts: accepted,
    };
  });
  state.discoveryQuestionIds = questions.map((q) => q.id);
  state.stats.discovered = state.candidates.length;
  state.stats.rejectedFacts += rejected;
  state.stage = "filter";
}

// 2. 거르기: 중복, 범위 밖, 이전 탈락, 사용자 제외, 출처 없음
async function filter(ctx, state) {
  const { store, config, runId } = ctx;
  const items = await store.listItemsBrief();
  const excluded = (await store.feedbackList()).filter((f) => f.choice === "exclude").map((f) => f.name_key);
  const skipped = {};
  const skip = (why) => {
    skipped[why] = (skipped[why] ?? 0) + 1;
  };
  const survivors = [];

  for (const c of [...state.candidates].sort((a, b) => b.promise - a.promise)) {
    const key = textKey(c.name);
    if (state.inserted[key]) {
      survivors.push({ key, id: state.inserted[key] }); // inserted before a crash
      continue;
    }
    if (!key) skip("no_name");
    else if (!c.inScope) skip("out_of_scope");
    else if (!c.facts.length) skip("no_source");
    else if (excluded.some((k) => similarity(k, key) >= SAME_NAME)) skip("user_excluded");
    else {
      const match = items.find((i) => similarity(i.name_key, key) >= SAME_NAME);
      if (match) skip(match.verdict === "drop" ? "dropped_before" : "duplicate");
      else if (survivors.some((s) => similarity(s.key, key) >= SAME_NAME)) skip("duplicate");
      else {
        const id = await store.insertItem({ ...c, nameKey: key, runId });
        for (const f of c.facts) await store.insertFact(id, runId, f);
        state.inserted[key] = id;
        survivors.push({ key, id });
        await ctx.checkpoint();
      }
    }
  }

  const queue = [...(await store.itemsToReverify(config.maxReverifyItems))];
  // Reserved re-verify slots first, then new items, then older unverified candidates, then more re-verifies.
  const fillers = [
    ...survivors.map((s) => s.id),
    ...(await store.oldCandidates(config.maxVerifyItems * 2)),
    ...(await store.itemsToReverify(config.maxVerifyItems)),
  ];
  for (const id of fillers) {
    if (queue.length >= config.maxVerifyItems) break;
    if (!queue.includes(id)) queue.push(id);
  }

  await store.setQuestionStatus(state.discoveryQuestionIds, "done", runId);
  state.newItemIds = survivors.map((s) => s.id);
  state.verifyQueue = queue.slice(0, config.maxVerifyItems);
  state.stats.skipped = skipped;
  state.stage = "verify";
}

function normalizeScores(raw) {
  const scores = {};
  for (const key of SCORE_KEYS) {
    const s = raw?.[key];
    const n = s?.score === null || s?.score === undefined ? null : Number(s.score);
    scores[key] = {
      score: n === null || !Number.isFinite(n) ? null : Math.min(5, Math.max(0, Math.round(n))),
      reason: cut(s?.reason, 1000),
    };
  }
  const known = Object.values(scores).filter((s) => s.score !== null);
  const total = known.length >= 3 ? Math.round((known.reduce((a, s) => a + s.score, 0) / known.length) * 100) / 100 : null;
  return { scores, total, nullCount: SCORE_KEYS.length - known.length };
}

// 3. 검증
async function verifyItem(ctx, state, id) {
  const { store, config, runId } = ctx;
  const item = await store.getItem(id);
  const facts = await store.factsForItem(id);
  const questions = await store.pendingItemQuestions(id);

  const { data, sources } = await searchThenStructure(ctx, {
    step: "verify",
    system: systemPrompt(ctx),
    user: prompt("verify", {
      item: describeItem(item),
      facts: factsText(facts),
      questions: questions.length ? questions.map((q) => `- ${q.question}`).join("\n") : "(없음)",
    }),
    searchUses: config.verifySearchUses,
    schema: VerifySchema,
    task:
      "메모를 JSON으로 정리하라: 6개 항목의 점수(근거 없으면 null)와 이유, 이번 검색에서 새로 확인한 사실(출처 URL 포함), " +
      "사실에서 끌어낸 추론(근거 사실의 URL 포함), 판정을 바꿀 수 있는 미확인 질문 최대 3개와 우선순위.",
  });

  const { accepted, rejected } = acceptFacts(data.facts, sources);
  const urlToFacts = new Map();
  const link = (url, factId) => urlToFacts.set(url, [...(urlToFacts.get(url) ?? []), factId]);
  for (const f of facts) link(normUrl(f.source_url), f.id);
  for (const f of accepted) link(f.key, await store.insertFact(id, runId, f));

  for (const inf of data.inferences.slice(0, 10)) {
    const content = cut(inf.content, 2000);
    if (!content) continue;
    const factIds = [...new Set(inf.source_urls.flatMap((u) => urlToFacts.get(normUrl(u)) ?? []))];
    await store.insertInference(id, runId, "verify", content, factIds);
  }

  const { scores, total } = normalizeScores(data.scores);
  await store.updateItem(id, { scores_json: JSON.stringify(scores), total_score: total, last_run_id: runId });

  const deepest = [...questions].sort((a, b) => b.depth - a.depth)[0];
  state.answered[id] = deepest?.id ?? null;
  state.openQuestions[id] = data.open_questions
    .slice(0, 3)
    .map((q) => ({ question: cut(q.question, 500), priority: clampInt(q.priority, 1, 5, 3) }))
    .filter((q) => q.question);
  state.stats.rejectedFacts += rejected;
  await store.setQuestionStatus(
    questions.map((q) => q.id),
    "done",
    runId
  );
}

// 4. 반대 심문 (별도 호출, 검색 없음: 저장된 사실만 본다)
async function crossExamItem(ctx, id) {
  const { store, config, runId } = ctx;
  const item = await store.getItem(id);
  const facts = await store.factsForItem(id);
  const factIds = new Set(facts.map((f) => f.id));
  const { data } = await callModel(ctx, {
    step: "crossexam",
    model: config.modelMain,
    system: systemPrompt(ctx),
    user: prompt("crossexam", { item: describeItem(item), facts: factsText(facts) }),
    effort: "medium",
    schema: CrossExamSchema,
  });

  const result = {
    failure_reasons: data.failure_reasons.slice(0, 3).map((r) => ({ reason: cut(r.reason, 1000), basis: cut(r.basis, 1000) })),
    weak_facts: data.weak_facts.filter((w) => factIds.has(w.fact_id)).map((w) => ({ fact_id: w.fact_id, issue: cut(w.issue, 500) })),
    kill_condition: cut(data.kill_condition, 1000),
    cheap_test: cut(data.cheap_test, 1000),
    verdict: data.verdict,
  };
  await store.updateItem(id, { crossexam_json: JSON.stringify(result) });
  for (const r of result.failure_reasons) {
    const cited = [...`${r.basis}`.matchAll(/F(\d+)/g)].map((m) => Number(m[1])).filter((n) => factIds.has(n));
    await store.insertInference(id, runId, "crossexam", `${r.reason} — ${r.basis}`, [...new Set(cited)]);
  }
}

// 5. 판정
async function judgeItem(ctx, state, id) {
  const { store, config, runId } = ctx;
  const item = await store.getItem(id);
  const facts = await store.factsForItem(id);
  const parsedScores = item.scores_json ? JSON.parse(item.scores_json) : {};
  const { nullCount } = normalizeScores(parsedScores);
  const cross = item.crossexam_json ? JSON.parse(item.crossexam_json) : null;

  const { data } = await callModel(ctx, {
    step: "judge",
    model: config.modelMain,
    system: systemPrompt(ctx),
    user: prompt("judge", {
      item: describeItem(item),
      facts: factsText(facts),
      scores: SCORE_KEYS.map((k) => `${SCORE_KO[k]}: ${parsedScores[k]?.score ?? "null"} — ${parsedScores[k]?.reason ?? ""}`).join("\n"),
      crossexam: cross
        ? [
            ...cross.failure_reasons.map((r, i) => `실패 이유 ${i + 1}: ${r.reason} (${r.basis})`),
            `바로 접을 조건: ${cross.kill_condition}`,
            `심사자 판정: ${VERDICT_KO[cross.verdict]}`,
          ].join("\n")
        : "(없음)",
    }),
    effort: "medium",
    schema: JudgeSchema,
  });

  let verdict = data.verdict;
  let reason = cut(data.reason, 2000);
  if (verdict === "recommend" && (facts.length < config.minFactsForRecommend || nullCount >= 3)) {
    verdict = "more_research";
    reason += ` (근거 부족: 사실 ${facts.length}개, 점수 없음 ${nullCount}개. 추천 대신 추가 조사로 바꿈)`;
  }
  const from = item.verdict;
  await store.updateItem(id, {
    verdict,
    verdict_reason: reason,
    prev_verdict: from,
    verdict_changed_run_id: from !== verdict ? runId : item.verdict_changed_run_id,
    last_run_id: runId,
  });
  state.verdicts[id] = { from, to: verdict };
}

async function verify(ctx, state) {
  for (const id of state.verifyQueue) {
    try {
      if (!state.progress[id]) {
        await verifyItem(ctx, state, id);
        state.progress[id] = "verified";
        await ctx.checkpoint();
      }
      if (state.progress[id] === "verified") {
        await crossExamItem(ctx, id);
        state.progress[id] = "crossexamined";
        await ctx.checkpoint();
      }
      if (state.progress[id] === "crossexamined") {
        await judgeItem(ctx, state, id);
        state.progress[id] = "judged";
        await ctx.checkpoint();
      }
    } catch (err) {
      if (!isItemLevelError(err)) throw err;
      state.progress[id] = "error";
      state.itemErrors[id] = redact(err.message);
      ctx.log(`item ${id} skipped: ${redact(err.message)}`);
      await ctx.checkpoint();
    }
  }
  state.stage = "recurse";
}

// 6. 재귀: 추가 조사 판정의 미확인 질문을 대기열에
async function recurse(ctx, state) {
  const { store, config, runId } = ctx;
  const keys = await store.questionKeys();
  const pool = [];
  for (const [idText, questions] of Object.entries(state.openQuestions)) {
    const id = Number(idText);
    if (state.verdicts[id]?.to !== "more_research") continue;
    const parentId = state.answered[id] ?? null;
    const parent = parentId ? await store.getQuestion(parentId) : null;
    const depth = (parent?.depth ?? 0) + 1;
    if (depth > config.maxDepth) {
      state.stats.depthCut += questions.length;
      continue;
    }
    for (const q of questions) {
      const key = textKey(q.question, 255);
      if (!key || keys.has(questionScope(id, key))) continue;
      keys.add(questionScope(id, key));
      pool.push({ ...q, key, itemId: id, parentId, depth });
    }
  }
  pool.sort((a, b) => b.priority - a.priority || a.depth - b.depth);
  const chosen = pool.slice(0, config.maxNewQuestions);
  for (const q of chosen) await store.insertQuestion({ ...q, runId });
  state.newQuestions = chosen.map((q) => ({ question: q.question, priority: q.priority, itemId: q.itemId, depth: q.depth }));
  state.stage = "report";
}

const SKIP_KO = {
  duplicate: "중복",
  out_of_scope: "범위 밖",
  dropped_before: "이전 탈락",
  user_excluded: "사용자 제외",
  no_source: "출처 없음",
  no_name: "이름 없음",
};

// 7. 보고
async function report(ctx, state) {
  const { store, config, runId, budget } = ctx;
  const verified = [];
  for (const id of state.verifyQueue) {
    const item = await store.getItem(id);
    if (!item) continue;
    verified.push({
      id,
      name: item.name,
      verdict: item.verdict,
      total: item.total_score === null || item.total_score === undefined ? null : Number(item.total_score),
      reason: item.verdict_reason,
      error: state.itemErrors[id] ?? null,
      isNew: state.newItemIds.includes(id),
    });
  }
  const changed = Object.entries(state.verdicts)
    .filter(([, v]) => v.from !== "candidate" && v.from !== v.to)
    .map(([id, v]) => ({ id: Number(id), name: verified.find((x) => x.id === Number(id))?.name, ...v }));
  const skippedText = Object.entries(state.stats.skipped)
    .map(([k, n]) => `${SKIP_KO[k] ?? k} ${n}`)
    .join(", ");
  const u = budget.run;

  const lines = [
    `시장조사 자동 회차 #${runId} (${ctx.today})`,
    `탐색 범위: ${config.scope}`,
    `이번 실행 사용량: 검색 ${u.searches}회, API 호출 ${u.calls}회, 토큰 입력 ${u.inputTokens.toLocaleString()} / 출력 ${u.outputTokens.toLocaleString()}`,
    "",
    `발굴: 후보 ${state.stats.discovered}개 → 새 아이템 ${state.newItemIds.length}개${skippedText ? ` (제외: ${skippedText})` : ""}`,
    `출처를 확인하지 못해 버린 사실: ${state.stats.rejectedFacts}개`,
    "",
    "검증한 아이템:",
    ...(verified.length
      ? verified.map((v) =>
          v.error
            ? `- ${v.name}: 오류로 건너뜀 (${v.error})`
            : `- ${v.name}${v.isNew ? " [새 아이템]" : ""}: ${VERDICT_KO[v.verdict]}${v.total !== null ? `, 점수 ${v.total.toFixed(2)}` : ""} — ${v.reason ?? ""}`
        )
      : ["- 없음"]),
  ];
  if (!verified.some((v) => v.verdict === "recommend")) lines.push("", "이번 회차에 추천할 아이템은 없습니다.");
  if (changed.length) {
    lines.push("", "판정이 바뀐 아이템:", ...changed.map((c) => `- ${c.name}: ${VERDICT_KO[c.from]} → ${VERDICT_KO[c.to]}`));
  }
  lines.push(
    "",
    `새 조사 질문 ${state.newQuestions.length}개:`,
    ...(state.newQuestions.length ? state.newQuestions.map((q) => `- [우선순위 ${q.priority}] ${q.question}`) : ["- 없음"])
  );
  if (state.stats.depthCut) lines.push(`재귀 깊이 상한(${config.maxDepth})으로 넣지 않은 질문: ${state.stats.depthCut}개`);

  const summary = {
    newItemIds: state.newItemIds,
    verified,
    changed,
    newQuestions: state.newQuestions,
    skipped: state.stats.skipped,
    rejectedFacts: state.stats.rejectedFacts,
    usage: u,
  };
  await store.upsertReport(runId, lines.join("\n"), summary);
  state.summary = summary;
  state.stage = "done";
}

const STAGES = { discover, filter, verify, recurse, report };

/**
 * One execution. Returns { status, runId?, reason?, usage? } where status is one of:
 * not_configured, auto_disabled, locked, limit (did not start), completed, stopped_limit, failed.
 * A cron run only goes ahead while the admin screen's auto switch is on; a manual run ignores it.
 */
export async function runOnce({ store, client, config = loadConfig(), trigger = "cron", now = () => new Date(), log = () => {} }) {
  if (!config.dailyTokenCap) {
    return { status: "not_configured", reason: "MR_DAILY_TOKEN_CAP이 없어 실행하지 않습니다." };
  }
  if (trigger === "cron" && (await store.getSetting("auto_enabled")) !== "1") {
    return { status: "auto_disabled", reason: "자동 실행이 꺼져 있습니다." };
  }
  if (!(await store.acquireLock())) return { status: "locked", reason: "이미 실행 중인 조사가 있습니다." };

  try {
    await store.failStaleRuns();
    const today = kstDay(now());
    const used = await store.usageToday(today);
    const blocker = startBlocker(config, used);
    if (blocker) return { status: "limit", reason: blocker, used };

    let state = freshState();
    let resumedFrom = null;
    const prev = await store.latestRun();
    if (
      prev &&
      ["failed", "stopped_limit"].includes(prev.status) &&
      prev.stage !== "done" &&
      daysBetween(dayString(prev.run_day), today) <= config.resumeWithinDays
    ) {
      const saved = parseState(prev.state_json);
      if (saved && saved.attempts < MAX_ATTEMPTS) {
        state = saved;
        resumedFrom = prev.id;
      }
    }
    state.attempts += 1;

    const runId = await store.createRun({ day: today, trigger, stage: state.stage, resumedFrom, state });
    if (resumedFrom) await store.updateRun(resumedFrom, { status: "resumed" });
    const budget = new Budget(config, used, (delta) => store.addUsage(runId, delta));
    const ctx = {
      store,
      client,
      config,
      budget,
      runId,
      today,
      log,
      checkpoint: () => store.updateRun(runId, { stage: state.stage, state_json: JSON.stringify(state) }),
    };
    log(`run #${runId} start${resumedFrom ? ` (resuming #${resumedFrom} at ${state.stage})` : ""}`);

    try {
      while (state.stage !== "done") {
        await STAGES[state.stage](ctx, state);
        await ctx.checkpoint();
      }
      await store.updateRun(runId, { status: "completed" }, { finish: true });
      return { status: "completed", runId, resumedFrom, usage: budget.run, summary: state.summary };
    } catch (err) {
      const limited = err instanceof LimitReached;
      const status = limited ? "stopped_limit" : "failed";
      await store.updateRun(
        runId,
        { status, stage: state.stage, state_json: JSON.stringify(state), error: redact(err.message) },
        { finish: true }
      );
      return { status, runId, resumedFrom, reason: limited ? err.kind : redact(err.message), usage: budget.run };
    }
  } finally {
    await store.releaseLock();
  }
}
