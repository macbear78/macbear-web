/** Engine settings, all overridable from backend/.env. Read on each call so tests can change process.env. */

function int(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

export const VERDICTS = ["recommend", "more_research", "hold", "drop"];

export function loadConfig() {
  return {
    scope: process.env.MR_SCOPE || "소규모 사업장용 IoT·에너지",
    modelLight: process.env.MODEL_LIGHT || "claude-haiku-5-5",
    modelMain: process.env.MODEL_MAIN || "claude-sonnet-5-5",
    webSearchTool: process.env.MR_WEB_SEARCH_TOOL || "web_search_20260318",

    // Daily limits (Korea date). Reaching one ends the run normally; the next run resumes.
    maxRunsPerDay: int("MR_MAX_RUNS_PER_DAY", 1),
    maxSearchesPerDay: int("MR_MAX_SEARCHES_PER_DAY", 30),
    maxCallsPerDay: int("MR_MAX_CALLS_PER_DAY", 40),
    // No default: without a token cap the engine does not run.
    dailyTokenCap: int("MR_DAILY_TOKEN_CAP", 0),

    maxDepth: int("MR_MAX_DEPTH", 3),
    maxNewQuestions: int("MR_MAX_NEW_QUESTIONS", 5),
    maxVerifyItems: int("MR_MAX_VERIFY_ITEMS", 3),
    maxReverifyItems: int("MR_MAX_REVERIFY_ITEMS", 1),
    discoveryQuestions: int("MR_DISCOVERY_QUESTIONS", 3),
    discoverySearchUses: int("MR_DISCOVERY_SEARCH_USES", 8),
    verifySearchUses: int("MR_VERIFY_SEARCH_USES", 5),
    minFactsForRecommend: int("MR_MIN_FACTS_FOR_RECOMMEND", 3),
    maxPauseResumes: int("MR_MAX_PAUSE_RESUMES", 3),
    resumeWithinDays: int("MR_RESUME_WITHIN_DAYS", 3),
  };
}
