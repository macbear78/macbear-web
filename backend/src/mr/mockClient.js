/**
 * Stand-in for the Claude API used by --dry-run and the tests. No network access.
 * Responses have the same shape as the real API (content blocks, stop_reason, usage).
 * Pass `overrides` keyed by step ("discover:search", "discover:json", "verify:search",
 * "verify:json", "crossexam", "judge") to change a response; a function receives (params, calls).
 */

const MOCK = "https://example.com/mock";

function searchResponse(urls, text, searches = 2) {
  return {
    stop_reason: "end_turn",
    content: [
      { type: "server_tool_use", id: "srvtoolu_mock", name: "web_search", input: { query: "mock" } },
      {
        type: "web_search_tool_result",
        tool_use_id: "srvtoolu_mock",
        content: urls.map((url, i) => ({
          type: "web_search_result",
          url,
          title: `모의 자료 ${i + 1}`,
          page_age: "2026-11-20",
          encrypted_content: "x",
        })),
      },
      {
        type: "text",
        text,
        citations: [{ type: "web_search_result_location", url: urls[0], title: "모의 자료 1", cited_text: "...", encrypted_index: "x" }],
      },
    ],
    usage: { input_tokens: 6000, output_tokens: 900, server_tool_use: { web_search_requests: searches } },
  };
}

export function jsonResponse(obj, usage = { input_tokens: 1500, output_tokens: 600 }) {
  return {
    stop_reason: "end_turn",
    content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj) }],
    usage,
  };
}

let questionSeq = 0;

const fact = (content, url) => ({ content, source_url: url, published_at: "2026-11" });

const DEFAULTS = {
  "discover:search": () =>
    searchResponse(
      [`${MOCK}/news/1`, `${MOCK}/news/2`, `${MOCK}/gov/3`],
      "모의 발굴 메모: 소규모 카페의 냉장 설비 전기요금 부담, 미용실 전열기 관리 문제가 보도됨."
    ),
  "discover:json": () =>
    jsonResponse({
      candidates: [
        {
          name: "카페 냉장고 전력 모니터링",
          target_customer: "개인 카페 사장",
          problem: "여름철 냉장 설비 전기요금이 크게 오름",
          current_solution: "한전 고지서만 확인",
          solution: "플러그형 전력 센서와 월간 절감 보고서",
          in_scope: true,
          promise: 4,
          facts: [
            fact("2026년 상업용 전기요금이 인상됨(모의)", `${MOCK}/news/1`),
            fact("소상공인 에너지 효율 지원사업 공고(모의)", `${MOCK}/gov/3`),
            fact("출처 목록에 없는 URL의 사실", "https://not-in-results.example.org/x"),
          ],
        },
        {
          name: "대형 공장 MES 대시보드",
          target_customer: "중견 제조사",
          problem: "공정 데이터 수집",
          current_solution: "기존 MES",
          solution: "클라우드 MES",
          in_scope: false,
          promise: 3,
          facts: [fact("제조 MES 시장 성장(모의)", `${MOCK}/news/2`)],
        },
        {
          name: "미용실 전열기 자동 차단기",
          target_customer: "1인 미용실",
          problem: "퇴근 후 전열기 전원을 끄지 않아 화재 위험과 요금 낭비",
          current_solution: "수동 점검",
          solution: "영업시간 기반 자동 차단 스마트 플러그",
          in_scope: true,
          promise: 3,
          facts: [fact("미용실 전기 화재 사례 보도(모의)", `${MOCK}/news/2`), fact("출처 없는 사실", "")],
        },
      ],
    }),
  "verify:search": (_params, calls) => {
    const n = calls.filter((c) => c.step === "verify:search").length;
    return searchResponse([`${MOCK}/verify/${n}a`, `${MOCK}/verify/${n}b`], `모의 검증 메모 ${n}`);
  },
  "verify:json": (params) => {
    questionSeq += 1;
    const urls = [...String(params.messages[0].content).matchAll(/https:\/\/example\.com\/mock\/verify\/\w+/g)].map((m) => m[0]);
    const score = (s, reason) => ({ score: s, reason });
    return jsonResponse({
      scores: {
        problem_size: score(4, "요금 인상 체감(모의)"),
        payment_evidence: score(3, "유사 제품 구매 사례(모의)"),
        competition_gap: score(3, "저가 제품은 보고서 없음(모의)"),
        feasibility: score(4, "센서 외주 가능(모의)"),
        regulation: score(4, "KC 인증만 필요(모의)"),
        customer_access: score(null, "근거 없음"),
      },
      facts: [
        fact("경쟁 제품 월 9,900원 구독(모의)", urls[0]),
        fact("KC 전자파 인증 필요(모의)", urls[1]),
        fact("가짜 URL 사실", "https://fabricated.example.net/claim"),
      ],
      inferences: [{ content: "구독형 가격이 받아들여질 가능성이 있음(모의 추론)", source_urls: [urls[0]] }],
      open_questions: [
        { question: "카페 사장이 월 1만 원을 낼 의향이 있는가?", priority: 5 },
        { question: `설치 기사 없이 직접 설치 가능한가? (${questionSeq})`, priority: 3 },
      ],
    });
  },
  crossexam: (params) => {
    const ids = [...String(params.messages[0].content).matchAll(/\[F(\d+)\]/g)].map((m) => Number(m[1]));
    return jsonResponse({
      failure_reasons: [
        { reason: "절감액이 구독료보다 작을 수 있음", basis: `[F${ids[0] ?? 0}] 기준 계산(모의)` },
        { reason: "저가 스마트 플러그와 구분이 어려움", basis: "경쟁 제품 다수(모의)" },
        { reason: "설치 지원 비용", basis: "1인 운영(모의)" },
      ],
      weak_facts: ids.length ? [{ fact_id: ids[0], issue: "모의 자료라 신뢰도 낮음" }, { fact_id: 999999, issue: "없는 번호" }] : [],
      kill_condition: "고객 인터뷰 10명 중 3명 미만이 유료 의향",
      cheap_test: "랜딩 페이지와 사전 신청 폼으로 2주간 신청 수 측정",
      verdict: "more_research",
    });
  },
  judge: () => jsonResponse({ verdict: "recommend", reason: "모의 판정: 수요 근거가 있음" }),
};

export function createMockClient(overrides = {}) {
  const calls = [];
  return {
    calls,
    async create(step, params) {
      calls.push({ step, params: structuredClone(params) });
      const handler = overrides[step] ?? DEFAULTS[step];
      if (!handler) throw new Error(`mock: no response for step ${step}`);
      return typeof handler === "function" ? handler(params, calls) : handler;
    },
  };
}
