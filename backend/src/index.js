import cors from "cors";
import express from "express";
import "dotenv/config";
import { registerAuthRoutes, requireAuth } from "./auth.js";
import { isClaudeConfigured, sendClaudeMessage } from "./claude.js";
import { registerDiaryRoutes } from "./diaries.js";
import { registerIotIngestRoute, registerIotReadRoute } from "./iotCurrent.js";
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
app.use(express.json());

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

const TRANSLATE_SYSTEM = `You are an English–Korean dictionary assistant.
The user sends one English word or short phrase.
Reply in Korean only, in plain text (no markdown).
Include: part of speech, Korean meaning(s), and one short example sentence (English + Korean).
Keep the answer concise (under 120 words).`;

api.post("/translate", async (req, res) => {
  const word = String(req.body?.word ?? "").trim();
  if (!word) {
    res.status(400).json({ error: "word_required", detail: "영어 단어를 입력해 주세요." });
    return;
  }
  if (word.length > 200) {
    res.status(400).json({ error: "word_too_long", detail: "입력이 너무 깁니다." });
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
      `Translate and explain this English word or phrase: ${word}`,
      { system: TRANSLATE_SYSTEM }
    );
    res.json({ word, meaning: text.trim() });
  } catch (err) {
    console.error("translate error:", err.message);
    res.status(502).json({
      error: "translate_failed",
      detail: err.message ?? "해석에 실패했습니다.",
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

registerDiaryRoutes(api);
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

app.listen(port, () => {
  console.log(`API listening on http://127.0.0.1:${port}`);
});
