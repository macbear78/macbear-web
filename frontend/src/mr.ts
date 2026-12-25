import { apiFetch } from "./api";

export type Verdict = "candidate" | "recommend" | "more_research" | "hold" | "drop";

export const VERDICT_KO: Record<string, string> = {
  candidate: "후보",
  recommend: "추천",
  more_research: "추가 조사",
  hold: "보류",
  drop: "탈락",
};

export const VERDICT_FILTERS: Verdict[] = ["recommend", "more_research", "hold", "drop", "candidate"];

export const SCORE_LABELS: { key: string; label: string }[] = [
  { key: "problem_size", label: "문제의 크기" },
  { key: "payment_evidence", label: "지불 증거" },
  { key: "competition_gap", label: "경쟁의 빈틈" },
  { key: "feasibility", label: "실행 가능성" },
  { key: "regulation", label: "규제 부담" },
  { key: "customer_access", label: "고객 접근" },
];

export const RUN_STATUS_KO: Record<string, string> = {
  running: "실행 중",
  completed: "완료",
  stopped_limit: "상한 도달로 멈춤",
  failed: "실패",
  resumed: "다음 실행이 이어 받음",
};

/** Only http(s) links are rendered as links; anything else is shown as plain text. */
export function safeUrl(raw: string | null | undefined): string | null {
  try {
    const url = new URL(String(raw ?? ""));
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function hostOf(raw: string): string {
  try {
    return new URL(raw).hostname.replace(/^www\./, "");
  } catch {
    return raw;
  }
}

export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString("ko-KR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function fmtNumber(n: number | null | undefined): string {
  return n == null ? "-" : n.toLocaleString("ko-KR");
}

/** JSON request to /api/mr/...; throws an Error carrying the server's Korean message. */
export async function mrApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await apiFetch(`/api/mr${path}`, init);
  } catch {
    throw new Error("서버에 연결할 수 없습니다.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail ?? data.error ?? "요청에 실패했습니다.");
  return data as T;
}
