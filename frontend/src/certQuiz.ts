import { apiFetch } from "./api";

export interface QuizQuestion {
  question: string;
  options: string[];
  /** 0-based index of the correct option. */
  answer: number;
  explanation?: string;
  /** Number of the question in the original exam (e.g. 47), when the file gives one. */
  number?: number;
  /** Exam subject (e.g. 기획, 설계), when the file gives one. */
  subject?: string;
}

export interface QuizSet {
  id: string;
  title: string;
  createdAt: string;
  questions: QuizQuestion[];
}

const STORAGE_KEY = "cert.quizSets";
const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩";
// A dot followed by a digit is a decimal such as "0.5", not an option number.
const OPTION_PREFIX = /^\s*(?:[①-⑩]|\(?\d{1,2}(?:\)|\.(?!\d))|[A-Ja-j][).])\s*/;

export const SAMPLE_QUIZ = {
  title: "전기기사 필기 예시",
  questions: [
    {
      number: 1,
      subject: "전기자기학",
      question: "옴의 법칙에서 전압 V, 전류 I, 저항 R의 관계로 옳은 것은?",
      options: ["V = I / R", "V = I × R", "V = R / I", "V = I + R"],
      answer: 2,
      explanation: "전압은 전류와 저항의 곱이다 (V = IR).",
    },
    {
      number: 2,
      subject: "전기자기학",
      question: "단위 시간당 전기가 하는 일을 무엇이라 하는가?",
      options: ["전력량", "전하량", "전력", "전위"],
      answer: 3,
      explanation: "전력 P = W / t, 단위는 W(와트).",
    },
  ],
};

export function circled(index: number) {
  return CIRCLED[index] ?? `${index + 1}.`;
}

function pick(item: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    if (item[key] !== undefined && item[key] !== null) return item[key];
  }
  return undefined;
}

function cleanOption(value: unknown) {
  return String(value).replace(OPTION_PREFIX, "").trim();
}

function readOptions(raw: unknown): string[] | null {
  if (Array.isArray(raw)) return raw.map(cleanOption);
  if (raw && typeof raw === "object") return Object.values(raw).map(cleanOption);
  return null;
}

function readAnswer(raw: unknown, options: string[], zeroBased: boolean): number | null {
  if (typeof raw === "number" && Number.isInteger(raw)) {
    const index = zeroBased ? raw : raw - 1;
    return index >= 0 && index < options.length ? index : null;
  }
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  const circledIndex = CIRCLED.indexOf(text);
  if (text.length === 1 && circledIndex >= 0) return circledIndex < options.length ? circledIndex : null;
  if (/^\d{1,2}$/.test(text)) return readAnswer(Number(text), options, zeroBased);
  if (/^[A-Ja-j]$/.test(text)) {
    const index = text.toUpperCase().charCodeAt(0) - 65;
    return index < options.length ? index : null;
  }
  const byText = options.indexOf(cleanOption(text));
  return byText >= 0 ? byText : null;
}

function readNumber(raw: unknown) {
  const value = typeof raw === "string" ? Number(raw.trim()) : raw;
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
}

function readText(raw: unknown) {
  if (typeof raw === "number") return String(raw);
  return typeof raw === "string" && raw.trim() ? raw.trim() : undefined;
}

/** Builds a title like "○○기사 필기 2013년 4회" from exam/year/round fields when there is no title. */
function titleFromExam(root: Record<string, unknown>) {
  const exam = readText(pick(root, ["exam", "시험", "종목", "자격증"]));
  if (!exam) return undefined;
  const year = readNumber(pick(root, ["year", "연도", "년도"]));
  const round = readNumber(pick(root, ["round", "회차", "회"]));
  return [exam, year ? `${year}년` : null, round ? `${round}회` : null].filter(Boolean).join(" ");
}

/** A question removed from the exam (e.g. dropped after a rule change): marked deleted, or no options and no answer. */
function isRemoved(item: Record<string, unknown>) {
  if (item.deleted === true || item["삭제"] === true) return true;
  const options = pick(item, ["options", "choices", "보기", "선택지", "선지"]);
  const answer = pick(item, ["answerIndex", "answer", "정답", "correct", "답"]);
  const noOptions = options === undefined || (Array.isArray(options) && options.length === 0);
  return noOptions && answer === undefined;
}

/** A question the exam itself scores as having no correct answer (e.g. "no_answer": true or 정답 "없음"). */
function hasNoAnswer(item: Record<string, unknown>) {
  if (item.no_answer === true || item.noAnswer === true || item["정답없음"] === true) return true;
  const answer = pick(item, ["answerIndex", "answer", "정답", "correct", "답"]);
  return typeof answer === "string" && /^(답\s*)?없음$|^정답\s*없음$|^none$/i.test(answer.trim());
}

export interface ParsedQuiz extends Omit<QuizSet, "id" | "createdAt"> {
  /** Labels of questions left out because they were removed from the exam, e.g. ["47번", "60번"]. */
  skipped: string[];
  /** Labels of questions left out because the exam scores them as having no correct answer. */
  noAnswer: string[];
}

/** Parses an uploaded question bank. Throws an Error with a Korean message on bad input. */
export function parseQuiz(text: string, fallbackTitle: string): ParsedQuiz {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    throw new Error("JSON 형식이 올바르지 않습니다. 파일 내용을 확인해 주세요.");
  }

  let title = fallbackTitle;
  let list: unknown = data;
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const root = data as Record<string, unknown>;
    const rootTitle = pick(root, ["title", "제목", "name", "이름"]);
    if (typeof rootTitle === "string" && rootTitle.trim()) title = rootTitle.trim();
    else title = titleFromExam(root) ?? title;
    list = pick(root, ["questions", "문제", "문제들", "items", "quiz", "data"]);
  }
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error("문제 목록을 찾지 못했습니다. 배열이나 { \"questions\": [...] } 형태로 넣어 주세요.");
  }

  const questions: QuizQuestion[] = [];
  const skipped: string[] = [];
  const noAnswer: string[] = [];
  list.forEach((entry, index) => {
    if (!entry || typeof entry !== "object") throw new Error(`${index + 1}번째 문제의 형식이 올바르지 않습니다.`);
    const item = entry as Record<string, unknown>;
    const number = readNumber(pick(item, ["number", "no", "번호", "num"]));
    const n = number ?? index + 1;

    if (isRemoved(item)) {
      skipped.push(`${n}번`);
      return;
    }
    if (hasNoAnswer(item)) {
      noAnswer.push(`${n}번`);
      return;
    }

    const question = pick(item, ["question", "문제", "질문", "q", "title"]);
    if (typeof question !== "string" || !question.trim()) throw new Error(`${n}번 문제에 문제 내용(question)이 없습니다.`);

    const options = readOptions(pick(item, ["options", "choices", "보기", "선택지", "선지"]));
    if (!options || options.length < 2 || options.some((option) => !option)) {
      throw new Error(`${n}번 문제의 보기(options)는 2개 이상의 글자 배열이어야 합니다.`);
    }

    const zeroBased = item.answerIndex !== undefined;
    const answer = readAnswer(pick(item, ["answerIndex", "answer", "정답", "correct", "답"]), options, zeroBased);
    if (answer === null) {
      throw new Error(`${n}번 문제의 정답(answer)을 알 수 없습니다. 1부터 시작하는 번호나 보기 내용으로 넣어 주세요.`);
    }

    const explanation = readText(pick(item, ["explanation", "해설", "풀이", "explain"]));
    const subject = readText(pick(item, ["subject", "과목", "category"]));
    questions.push({
      question: question.trim(),
      options,
      answer,
      ...(explanation ? { explanation } : {}),
      ...(number ? { number } : {}),
      ...(subject ? { subject } : {}),
    });
  });

  if (!questions.length) throw new Error("풀 수 있는 문제가 없습니다. 모든 문항이 삭제되었거나 정답이 없는 문항입니다.");
  return { title, questions, skipped, noAnswer };
}

/** Subjects in the order they first appear, with how many questions each has. */
export function subjectsOf(set: QuizSet) {
  const counts = new Map<string, number>();
  for (const q of set.questions) {
    if (q.subject) counts.set(q.subject, (counts.get(q.subject) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => ({ name, count }));
}

/** "47번" when the question has its exam number, otherwise nothing. */
export function questionLabel(q: QuizQuestion) {
  return q.number ? `${q.number}번` : "";
}

async function request(url: string, init?: RequestInit) {
  const res = await apiFetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail ?? "요청에 실패했습니다.");
  return data;
}

export async function fetchQuizSets(): Promise<QuizSet[]> {
  const data = await request("/api/cert/quiz-sets");
  return Array.isArray(data.items) ? data.items : [];
}

export async function createQuizSet(set: { title: string; questions: QuizQuestion[] }): Promise<QuizSet> {
  return request("/api/cert/quiz-sets", { method: "POST", body: JSON.stringify(set) });
}

export async function deleteQuizSet(id: string) {
  await request(`/api/cert/quiz-sets/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** Sets saved in this browser before they moved to the server. */
function loadLocalQuizSets(): QuizSet[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const sets = raw ? JSON.parse(raw) : [];
    return Array.isArray(sets) ? sets : [];
  } catch {
    return [];
  }
}

/** Uploads sets left in this browser's storage to the server, oldest first, then forgets them locally. */
export async function migrateLocalQuizSets() {
  const local = loadLocalQuizSets();
  if (!local.length) return 0;
  const remaining: QuizSet[] = [];
  let moved = 0;
  for (const set of [...local].reverse()) {
    try {
      await createQuizSet({ title: set.title, questions: set.questions });
      moved += 1;
    } catch {
      remaining.unshift(set);
    }
  }
  if (remaining.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
  else localStorage.removeItem(STORAGE_KEY);
  return moved;
}
