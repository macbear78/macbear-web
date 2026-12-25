import cors from "cors";
import express from "express";
import "dotenv/config";
import { registerAuthRoutes, requireAuth } from "./auth.js";
import { registerCertQuizSetRoutes } from "./certQuizSets.js";
import { isClaudeConfigured, sendClaudeMessage } from "./claude.js";
import { registerDeliveryLogRoutes } from "./deliveryLogs.js";
import { registerDiaryRoutes } from "./diaries.js";
import { registerIotIngestRoute, registerIotReadRoute } from "./iotCurrent.js";
import { registerMarketResearchAutoRoutes } from "./marketResearchAuto.js";
import { registerProjectNoteRoutes } from "./projectNotes.js";
import { registerResearchDocRoutes } from "./researchDocs.js";
import { registerStockRoutes } from "./stocks.js";
import { pingDb, pool } from "./db.js";

const app = express();
const port = Number(process.env.PORT ?? 3000);
const corsOrigin = process.env.CORS_ORIGIN ?? "http://127.0.0.1:5173";

app.use(
  cors({
    origin: corsOrigin,
    credentials: true,
  })
);
const jsonBody = express.json();
// Quiz set uploads parse their own, larger body in certQuizSets.js.
app.use((req, res, next) =>
  req.method === "POST" && req.path === "/api/cert/quiz-sets" ? next() : jsonBody(req, res, next)
);

app.get("/api/health", async (_req, res) => {
  let dbOk = false;
  try {
    dbOk = await pingDb();
  } catch {
    dbOk = false;
  }
  res.json({
    ok: true,
    db: dbOk,
    claude: isClaudeConfigured(),
    env: process.env.NODE_ENV ?? "development",
  });
});

registerAuthRoutes(app);

const api = express.Router();
api.use(requireAuth("ready"));

const TERM_SYSTEM = `You are a tutor for Korean national technical qualification exams (국가기술자격 기사/산업기사, e.g. 전기기사, 정보처리기사, 산업안전기사).
The user sends one technical term (Korean or English) and optionally the exam name.
Reply in Korean only, in plain text (no markdown symbols like #, *, or tables).
Use this structure with these exact labels, each on its own line:
정의: one or two sentences.
핵심 내용: 2-4 short lines starting with "- " (formulas, units, components, principles as relevant).
시험 포인트: 1-3 short lines starting with "- " on how it is typically asked and common traps.
연관 용어: a few related terms separated by commas.
If the term is ambiguous, explain the meaning most relevant to the given exam (or to 기사 exams generally).
Keep the answer under 250 words.`;

api.post("/cert/term", async (req, res) => {
  const term = String(req.body?.term ?? "").trim();
  const exam = String(req.body?.exam ?? "").trim();
  if (!term) {
    res.status(400).json({ error: "term_required", detail: "용어를 입력해 주세요." });
    return;
  }
  if (term.length > 200 || exam.length > 60) {
    res.status(400).json({ error: "term_too_long", detail: "입력이 너무 깁니다." });
    return;
  }
  if (!isClaudeConfigured()) {
    res.status(503).json({
      error: "claude_not_configured",
      detail: "ANTHROPIC_API_KEY가 설정되지 않았습니다.",
    });
    return;
  }

  try {
    const { text } = await sendClaudeMessage(
      exam ? `자격증 종목: ${exam}\n용어: ${term}` : `용어: ${term}`,
      { system: TERM_SYSTEM }
    );
    res.json({ term, exam, explanation: text.trim() });
  } catch (err) {
    console.error("cert term error:", err.message);
    res.status(502).json({
      error: "term_failed",
      detail: "용어 해석에 실패했습니다. 잠시 후 다시 시도해 주세요.",
    });
  }
});

const RESEARCH_SYSTEM = `You are a market research assistant for Macbear.
Macbear positions itself as homepage-based IoT for small businesses (cafes, salons, small workshops, local shops) — NOT enterprise MES or large-factory automation.

Reply in Korean only, in plain text (no markdown).
Write one concise page with exactly these numbered sections:
1. 타깃 고객
2. 핵심 문제
3. 맥베어 IoT가 줄 수 있는 가치
4. 경쟁/대안
5. 홈페이지 마케팅 메시지 초안 (exactly 3 short lines)
6. 다음에 확인할 조사 질문 (exactly 5 questions)

Keep the whole report under 450 words. Be practical and specific to the given industry.`;

api.post("/research", async (req, res) => {
  const industry = String(req.body?.industry ?? "").trim();
  const focus = String(req.body?.focus ?? "").trim();

  if (!industry) {
    res.status(400).json({ error: "industry_required", detail: "업종을 입력해 주세요." });
    return;
  }
  if (industry.length > 200) {
    res.status(400).json({ error: "industry_too_long", detail: "업종 입력이 너무 깁니다." });
    return;
  }
  if (focus.length > 200) {
    res.status(400).json({ error: "focus_too_long", detail: "초점 입력이 너무 깁니다." });
    return;
  }
  if (!isClaudeConfigured()) {
    res.status(503).json({
      error: "claude_not_configured",
      detail: "ANTHROPIC_API_KEY가 설정되지 않았습니다.",
    });
    return;
  }

  const userMessage = focus
    ? `업종: ${industry}\n초점: ${focus}\n위 기준으로 맥베어 소규모 사업장 IoT 시장조사 초안을 작성해 주세요.`
    : `업종: ${industry}\n위 업종 기준으로 맥베어 소규모 사업장 IoT 시장조사 초안을 작성해 주세요.`;

  try {
    const { text } = await sendClaudeMessage(userMessage, { system: RESEARCH_SYSTEM });
    res.json({ industry, focus: focus || null, report: text.trim() });
  } catch (err) {
    console.error("research error:", err.message);
    res.status(502).json({
      error: "research_failed",
      detail: err.message ?? "시장조사 초안 생성에 실패했습니다.",
    });
  }
});

registerCertQuizSetRoutes(api);
registerDiaryRoutes(api);
registerResearchDocRoutes(api);
registerMarketResearchAutoRoutes(api);
registerDeliveryLogRoutes(api);
registerProjectNoteRoutes(api);
registerIotReadRoute(api);
registerStockRoutes(api);

api.get("/hello", async (_req, res) => {
  try {
    const [rows] = await pool.query(
      "SELECT message FROM site_greeting WHERE id = 1 LIMIT 1"
    );
    const message = rows?.[0]?.message ?? "Macbear";
    res.json({ message });
  } catch (err) {
    res.status(500).json({
      error: "db_error",
      detail: err.message,
    });
  }
});

registerIotIngestRoute(app);
app.use("/api", api);

// HOST=127.0.0.1 in production keeps the API reachable only through nginx.
// Unset, it listens on all interfaces as before.
const host = process.env.HOST || undefined;
app.listen(port, host, () => {
  console.log(`API listening on http://${host ?? "0.0.0.0"}:${port}`);
});
