import { z } from "zod";

// Schemas stay loose on lengths and ranges (structured outputs ignore most of those);
// the engine trims and clamps after parsing.

const Fact = z.object({
  content: z.string().describe("확인한 사실 한 가지. 숫자가 있으면 기준 시점 포함"),
  source_url: z.string().describe("<sources> 목록에 있는 URL 그대로. 목록에 없으면 이 사실을 넣지 않는다"),
  published_at: z.string().nullable().describe("발행일 또는 기준 시점. 모르면 null"),
});

export const DiscoverySchema = z.object({
  candidates: z.array(
    z.object({
      name: z.string(),
      target_customer: z.string(),
      problem: z.string(),
      current_solution: z.string().describe("고객이 지금 쓰는 해결책"),
      solution: z.string().describe("이 아이템이 제안하는 해결 방법"),
      in_scope: z.boolean().describe("탐색 범위와 사업 조건에 맞으면 true"),
      promise: z.number().describe("1~5, 근거로 본 유망도"),
      facts: z.array(Fact),
    })
  ),
});

const Score = z.object({
  score: z.number().nullable().describe("0~5. 근거가 없으면 null"),
  reason: z.string(),
});

export const SCORE_KEYS = [
  "problem_size",
  "payment_evidence",
  "competition_gap",
  "feasibility",
  "regulation",
  "customer_access",
];

export const VerifySchema = z.object({
  scores: z.object(Object.fromEntries(SCORE_KEYS.map((k) => [k, Score]))),
  facts: z.array(Fact),
  inferences: z.array(
    z.object({
      content: z.string().describe("사실에서 끌어낸 추론"),
      source_urls: z.array(z.string()).describe("근거가 된 사실의 URL"),
    })
  ),
  open_questions: z.array(
    z.object({
      question: z.string(),
      priority: z.number().describe("1~5, 판정에 미치는 영향이 클수록 높게"),
    })
  ),
});

export const CrossExamSchema = z.object({
  failure_reasons: z.array(z.object({ reason: z.string(), basis: z.string().describe("근거. 사실 번호 [F12] 형식으로 인용") })),
  weak_facts: z.array(z.object({ fact_id: z.number(), issue: z.string() })),
  kill_condition: z.string(),
  cheap_test: z.string().describe("100만 원 이하, 2주 안의 검증 방법"),
  verdict: z.enum(["recommend", "more_research", "hold", "drop"]),
});

export const JudgeSchema = z.object({
  verdict: z.enum(["recommend", "more_research", "hold", "drop"]),
  reason: z.string(),
});
