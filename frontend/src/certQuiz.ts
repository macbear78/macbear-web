export interface QuizQuestion {
  question: string;
  options: string[];
  /** 0-based index of the correct option. */
  answer: number;
  explanation?: string;
}

export interface QuizSet {
  id: string;
  title: string;
  createdAt: string;
  questions: QuizQuestion[];
}

const STORAGE_KEY = "cert.quizSets";
const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩";
const OPTION_PREFIX = /^\s*(?:[①-⑩]|\(?\d{1,2}[).]|[A-Ja-j][).])\s*/;

export const SAMPLE_QUIZ = {
  title: "전기기사 필기 예시",
  questions: [
    {
      question: "옴의 법칙에서 전압 V, 전류 I, 저항 R의 관계로 옳은 것은?",
      options: ["V = I / R", "V = I × R", "V = R / I", "V = I + R"],
      answer: 2,
      explanation: "전압은 전류와 저항의 곱이다 (V = IR).",
    },
    {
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

/** Parses an uploaded question bank. Throws an Error with a Korean message on bad input. */
export function parseQuiz(text: string, fallbackTitle: string): Omit<QuizSet, "id" | "createdAt"> {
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
    list = pick(root, ["questions", "문제", "문제들", "items", "quiz", "data"]);
  }
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error("문제 목록을 찾지 못했습니다. 배열이나 { \"questions\": [...] } 형태로 넣어 주세요.");
  }

  const questions = list.map((entry, index) => {
    const n = index + 1;
    if (!entry || typeof entry !== "object") throw new Error(`${n}번 문제의 형식이 올바르지 않습니다.`);
    const item = entry as Record<string, unknown>;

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

    const explanation = pick(item, ["explanation", "해설", "풀이", "explain"]);
    return {
      question: question.trim(),
      options,
      answer,
      ...(typeof explanation === "string" && explanation.trim() ? { explanation: explanation.trim() } : {}),
    };
  });

  return { title, questions };
}

export function loadQuizSets(): QuizSet[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const sets = raw ? JSON.parse(raw) : [];
    return Array.isArray(sets) ? sets : [];
  } catch {
    return [];
  }
}

export function saveQuizSets(sets: QuizSet[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(sets));
}
