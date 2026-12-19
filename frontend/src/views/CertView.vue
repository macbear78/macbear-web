<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { apiFetch } from "../api";
import {
  SAMPLE_QUIZ,
  circled,
  createQuizSet,
  deleteQuizSet,
  fetchQuizSets,
  migrateLocalQuizSets,
  parseQuiz,
  questionLabel,
  subjectsOf,
  type QuizQuestion,
  type QuizSet,
} from "../certQuiz";

const tab = ref<"term" | "quiz">("term");

/* ---------- 용어 해석 ---------- */
const exam = ref(localStorage.getItem("cert.exam") ?? "");
const term = ref("");
const explainedTerm = ref("");
const explanation = ref("");
const termLoading = ref(false);
const termError = ref("");

watch(exam, (value) => localStorage.setItem("cert.exam", value.trim()));

async function explainTerm(value = term.value) {
  const trimmed = value.trim();
  if (!trimmed) {
    termError.value = "용어를 입력해 주세요.";
    explanation.value = "";
    return;
  }
  term.value = trimmed;
  tab.value = "term";
  termLoading.value = true;
  termError.value = "";
  explanation.value = "";
  try {
    const res = await apiFetch("/api/cert/term", {
      method: "POST",
      body: JSON.stringify({ term: trimmed, exam: exam.value.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      termError.value = data.detail ?? "용어 해석에 실패했습니다.";
      return;
    }
    explainedTerm.value = trimmed;
    explanation.value = data.explanation ?? "";
  } catch {
    termError.value = "서버에 연결할 수 없습니다.";
  } finally {
    termLoading.value = false;
  }
}

/* ---------- 객관식 문제집 ---------- */
const sets = ref<QuizSet[]>([]);
const setsLoading = ref(true);
const setsError = ref("");
const uploading = ref(false);
const uploadError = ref("");
const uploadNotice = ref("");
const fileInput = ref<HTMLInputElement | null>(null);

const activeSet = ref<QuizSet | null>(null);
const shuffle = ref(true);
const order = ref<number[]>([]);
const position = ref(0);
const chosen = ref<number | null>(null);
const results = ref<{ index: number; picked: number; correct: boolean }[]>([]);
const finished = ref(false);
/** What part of the set is being solved, e.g. "기획" or "오답"; empty for the whole set. */
const activeScope = ref("");

const current = computed<QuizQuestion | null>(() => {
  if (!activeSet.value || finished.value) return null;
  return activeSet.value.questions[order.value[position.value]] ?? null;
});
const correctCount = computed(() => results.value.filter((r) => r.correct).length);
const wrongResults = computed(() => results.value.filter((r) => !r.correct));
const scorePercent = computed(() =>
  results.value.length ? Math.round((correctCount.value / results.value.length) * 100) : 0
);

/** 기사 필기 기준: 과목마다 40점 이상, 전체 평균 60점 이상. */
const subjectScores = computed(() => {
  const set = activeSet.value;
  if (!set) return [];
  const bySubject = new Map<string, { total: number; correct: number }>();
  for (const r of results.value) {
    const subject = set.questions[r.index]?.subject;
    if (!subject) continue;
    const row = bySubject.get(subject) ?? { total: 0, correct: 0 };
    row.total += 1;
    if (r.correct) row.correct += 1;
    bySubject.set(subject, row);
  }
  return [...bySubject].map(([name, row]) => ({
    name,
    ...row,
    percent: Math.round((row.correct / row.total) * 100),
  }));
});

/** The exam averages the subject scores (each out of 100), not the overall share of correct answers. */
const subjectAverage = computed(() => {
  const rows = subjectScores.value;
  return rows.length ? Math.round(rows.reduce((sum, r) => sum + (r.correct / r.total) * 100, 0) / rows.length) : 0;
});
const passed = computed(
  () => subjectAverage.value >= 60 && subjectScores.value.every((r) => r.correct / r.total >= 0.4)
);

async function onFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  uploadError.value = "";
  uploadNotice.value = "";
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) {
    uploadError.value = "파일이 너무 큽니다 (최대 2MB).";
    return;
  }
  let parsed;
  try {
    parsed = parseQuiz(await file.text(), file.name.replace(/\.json$/i, ""));
  } catch (err) {
    uploadError.value = err instanceof Error ? err.message : "파일을 읽지 못했습니다.";
    return;
  }
  const { skipped, noAnswer, ...content } = parsed;
  uploading.value = true;
  try {
    const set = await createQuizSet(content);
    sets.value = [set, ...sets.value];
    uploadNotice.value =
      `“${set.title}” 문제집을 서버에 저장했습니다 (${set.questions.length}문제).` +
      (skipped.length ? ` 삭제 문항 ${skipped.length}개(${skipped.join(", ")})는 뺐습니다.` : "") +
      (noAnswer.length ? ` 정답 없는 문항 ${noAnswer.length}개(${noAnswer.join(", ")})도 뺐습니다.` : "");
  } catch (err) {
    uploadError.value = err instanceof Error ? err.message : "문제집을 저장하지 못했습니다.";
  } finally {
    uploading.value = false;
  }
}

async function loadSets() {
  setsLoading.value = true;
  setsError.value = "";
  try {
    const moved = await migrateLocalQuizSets();
    sets.value = await fetchQuizSets();
    if (moved) uploadNotice.value = `이 브라우저에 있던 문제집 ${moved}개를 서버로 옮겼습니다.`;
  } catch (err) {
    setsError.value = err instanceof Error ? err.message : "문제집을 불러오지 못했습니다.";
  } finally {
    setsLoading.value = false;
  }
}

onMounted(loadSets);

async function removeSet(set: QuizSet) {
  if (!confirm(`“${set.title}” 문제집을 삭제할까요?`)) return;
  try {
    await deleteQuizSet(set.id);
    sets.value = sets.value.filter((s) => s.id !== set.id);
  } catch (err) {
    setsError.value = err instanceof Error ? err.message : "문제집을 삭제하지 못했습니다.";
  }
}

function downloadSample() {
  const blob = new Blob([JSON.stringify(SAMPLE_QUIZ, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "문제집-예시.json";
  a.click();
  URL.revokeObjectURL(url);
}

function shuffled(indexes: number[]) {
  const copy = [...indexes];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function startQuiz(set: QuizSet, indexes = set.questions.map((_, i) => i), scope = "") {
  activeSet.value = set;
  activeScope.value = scope;
  order.value = shuffle.value ? shuffled(indexes) : indexes;
  position.value = 0;
  chosen.value = null;
  results.value = [];
  finished.value = false;
}

function choose(optionIndex: number) {
  if (chosen.value !== null || !current.value) return;
  chosen.value = optionIndex;
  results.value.push({
    index: order.value[position.value],
    picked: optionIndex,
    correct: optionIndex === current.value.answer,
  });
}

function next() {
  if (position.value + 1 >= order.value.length) {
    finished.value = true;
    return;
  }
  position.value += 1;
  chosen.value = null;
}

function startSubject(set: QuizSet, subject: string) {
  const indexes = set.questions.flatMap((q, i) => (q.subject === subject ? [i] : []));
  startQuiz(set, indexes, subject);
}

function retryWrong() {
  if (activeSet.value) startQuiz(activeSet.value, wrongResults.value.map((r) => r.index), "오답");
}

function restart() {
  if (!activeSet.value) return;
  if (activeScope.value && activeScope.value !== "오답") startSubject(activeSet.value, activeScope.value);
  else startQuiz(activeSet.value);
}

function exitQuiz() {
  activeSet.value = null;
  finished.value = false;
}

function optionState(optionIndex: number) {
  if (chosen.value === null || !current.value) return "";
  if (optionIndex === current.value.answer) return "correct";
  if (optionIndex === chosen.value) return "wrong";
  return "dim";
}

const dateFormat = new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium" });
</script>

<template>
  <section class="page">
    <h1 class="title">기사자격증</h1>
    <p class="lede">용어를 확실히 잡고, 문제집으로 반복해서 푼다.</p>

    <div class="tabs" role="tablist" aria-label="기사자격증 도구">
      <button type="button" role="tab" :aria-selected="tab === 'term'" @click="tab = 'term'">용어 해석</button>
      <button type="button" role="tab" :aria-selected="tab === 'quiz'" @click="tab = 'quiz'">객관식 문제집</button>
    </div>

    <!-- 용어 해석 -->
    <div v-show="tab === 'term'" role="tabpanel">
      <form class="form" @submit.prevent="explainTerm()">
        <div class="field">
          <label class="label" for="exam-input">자격증 종목 (선택)</label>
          <input id="exam-input" v-model="exam" class="input" placeholder="예: 전기기사" maxlength="60" autocomplete="off" />
        </div>
        <div class="field">
          <label class="label" for="term-input">용어</label>
          <div class="row">
            <input
              id="term-input"
              v-model="term"
              class="input"
              placeholder="예: 역률, 정규화, 허용응력"
              maxlength="200"
              autocomplete="off"
              :disabled="termLoading"
            />
            <button type="submit" class="btn" :disabled="termLoading">
              <span v-if="termLoading" class="btn-spin" aria-hidden="true" />
              {{ termLoading ? "해석 중…" : "해석" }}
            </button>
          </div>
        </div>
      </form>

      <div class="card" aria-live="polite">
        <div class="card-head">
          <h2 class="card-title">해석</h2>
          <span v-if="explanation && !termLoading" class="chip">{{ explainedTerm }}</span>
        </div>
        <p v-if="termError" class="error">{{ termError }}</p>
        <p v-else-if="termLoading" class="placeholder">Claude가 시험 기준으로 정리하고 있습니다…</p>
        <p v-else-if="explanation" class="explanation">{{ explanation }}</p>
        <p v-else class="placeholder">정의, 핵심 내용, 시험 포인트를 정리해 드립니다.</p>
      </div>
    </div>

    <!-- 객관식 문제집 -->
    <div v-show="tab === 'quiz'" role="tabpanel">
      <!-- 문제 풀이 -->
      <div v-if="activeSet" class="card">
        <div class="card-head">
          <h2 class="card-title">
            {{ activeSet.title }}<span v-if="activeScope" class="muted"> · {{ activeScope }}</span>
          </h2>
          <button type="button" class="link" @click="exitQuiz">목록으로</button>
        </div>

        <template v-if="current">
          <p class="progress">
            {{ position + 1 }} / {{ order.length }} · 맞힘 {{ correctCount }}
            <span v-if="current.number || current.subject" class="q-tag">
              {{ [questionLabel(current), current.subject].filter(Boolean).join(" · ") }}
            </span>
          </p>
          <div class="progress-bar" aria-hidden="true">
            <span :style="{ width: ((position + (chosen !== null ? 1 : 0)) / order.length) * 100 + '%' }" />
          </div>
          <p class="question">{{ current.question }}</p>
          <ol class="options">
            <li v-for="(option, i) in current.options" :key="i">
              <button
                type="button"
                class="option"
                :class="optionState(i)"
                :disabled="chosen !== null"
                @click="choose(i)"
              >
                <span class="num">{{ circled(i) }}</span>
                <span>{{ option }}</span>
              </button>
            </li>
          </ol>
          <div v-if="chosen !== null" class="feedback" aria-live="polite">
            <p :class="chosen === current.answer ? 'ok' : 'error'">
              {{ chosen === current.answer ? "정답입니다." : `오답입니다. 정답은 ${circled(current.answer)}입니다.` }}
            </p>
            <p v-if="current.explanation" class="explanation">{{ current.explanation }}</p>
            <div class="actions">
              <button type="button" class="btn" @click="next">
                {{ position + 1 >= order.length ? "결과 보기" : "다음 문제" }}
              </button>
            </div>
          </div>
        </template>

        <template v-else-if="finished">
          <p class="score">
            {{ results.length }}문제 중 <strong>{{ correctCount }}</strong>문제 정답 ({{ scorePercent }}점)
          </p>
          <div v-if="subjectScores.length > 1" class="subject-scores">
            <table>
              <thead>
                <tr><th scope="col">과목</th><th scope="col">정답</th><th scope="col">점수</th></tr>
              </thead>
              <tbody>
                <tr v-for="row in subjectScores" :key="row.name" :class="{ fail: row.correct / row.total < 0.4 }">
                  <th scope="row">{{ row.name }}</th>
                  <td>{{ row.correct }} / {{ row.total }}</td>
                  <td>{{ row.percent }}점<span v-if="row.correct / row.total < 0.4"> · 과락</span></td>
                </tr>
              </tbody>
            </table>
            <p class="small muted">
              과목 평균 {{ subjectAverage }}점 · 기사 필기 합격 기준: 과목마다 40점 이상, 평균 60점 이상.
              <strong :class="passed ? 'ok' : 'error'">{{ passed ? "합격권" : "불합격권" }}</strong>
            </p>
          </div>
          <div v-if="wrongResults.length" class="wrong-list">
            <h3 class="sub">틀린 문제</h3>
            <ul>
              <li v-for="r in wrongResults" :key="r.index">
                <p class="question small">
                  <span v-if="activeSet.questions[r.index].number" class="q-num">{{ questionLabel(activeSet.questions[r.index]) }}</span>
                  {{ activeSet.questions[r.index].question }}
                </p>
                <p class="small">
                  내 답 <span class="error">{{ circled(r.picked) }} {{ activeSet.questions[r.index].options[r.picked] }}</span>
                  · 정답 <span class="ok">{{ circled(activeSet.questions[r.index].answer) }} {{ activeSet.questions[r.index].options[activeSet.questions[r.index].answer] }}</span>
                </p>
                <p v-if="activeSet.questions[r.index].explanation" class="small muted">
                  {{ activeSet.questions[r.index].explanation }}
                </p>
              </li>
            </ul>
          </div>
          <div class="actions">
            <button v-if="wrongResults.length" type="button" class="btn" @click="retryWrong">오답만 다시 풀기</button>
            <button type="button" class="btn secondary" @click="restart">처음부터 다시</button>
          </div>
        </template>
      </div>

      <!-- 문제집 목록 / 업로드 -->
      <template v-else>
        <div class="card">
          <h2 class="card-title">JSON으로 문제집 만들기</h2>
          <div class="actions">
            <input ref="fileInput" type="file" accept=".json,application/json" class="visually-hidden" @change="onFile" />
            <button type="button" class="btn" :disabled="uploading" @click="fileInput?.click()">
              {{ uploading ? "저장 중…" : "JSON 파일 업로드" }}
            </button>
            <button type="button" class="btn secondary" @click="downloadSample">예시 파일 받기</button>
          </div>
          <p v-if="uploadError" class="error" role="alert">{{ uploadError }}</p>
          <p v-if="uploadNotice" class="ok" role="status">{{ uploadNotice }}</p>
          <details class="format">
            <summary>JSON 형식 보기</summary>
            <pre>{{ JSON.stringify(SAMPLE_QUIZ, null, 2) }}</pre>
            <ul class="small muted">
              <li><code>answer</code>는 1부터 시작하는 번호(1~4), "③", "C", 또는 보기 내용 그대로 넣어도 됩니다.</li>
              <li><code>number</code>(문항 번호)와 <code>subject</code>(과목)를 넣으면 원래 번호로 표시되고 과목별로 풀 수 있습니다.</li>
              <li><code>title</code> 대신 <code>exam</code>, <code>year</code>, <code>round</code>를 넣으면 "시험명 2013년 4회"처럼 제목을 만듭니다.</li>
              <li><code>"deleted": true</code>이거나 보기와 정답이 없는 문항은 삭제 문항으로 보고 뺍니다.</li>
              <li><code>"no_answer": true</code>이거나 정답이 "없음"인 문항(답 없음 처리된 문항)도 뺍니다.</li>
              <li>한글 키(<code>문제</code>, <code>보기</code>, <code>정답</code>, <code>해설</code>)와 문제 배열만 있는 파일도 됩니다.</li>
              <li>문제집은 서버에 저장되어 다른 기기에서도 그대로 풀 수 있습니다.</li>
            </ul>
          </details>
        </div>

        <div class="card">
          <div class="card-head">
            <h2 class="card-title">내 문제집</h2>
            <label class="small"><input v-model="shuffle" type="checkbox" /> 문제 순서 섞기</label>
          </div>
          <p v-if="setsError" class="error" role="alert">{{ setsError }}</p>
          <p v-if="setsLoading" class="placeholder">문제집을 불러오는 중…</p>
          <p v-else-if="!sets.length" class="placeholder">아직 문제집이 없습니다. JSON 파일을 올려 주세요.</p>
          <ul v-else class="set-list">
            <li v-for="set in sets" :key="set.id" class="set">
              <div>
                <strong>{{ set.title }}</strong>
                <span class="small muted"> · {{ set.questions.length }}문제 · {{ dateFormat.format(new Date(set.createdAt)) }}</span>
              </div>
              <div class="actions tight">
                <button type="button" class="btn" @click="startQuiz(set)">전체 풀기</button>
                <button type="button" class="link danger" @click="removeSet(set)">삭제</button>
              </div>
              <div v-if="subjectsOf(set).length > 1" class="subject-row">
                <span class="small muted">과목별</span>
                <button
                  v-for="subject in subjectsOf(set)"
                  :key="subject.name"
                  type="button"
                  class="subject-btn"
                  @click="startSubject(set, subject.name)"
                >
                  {{ subject.name }} <span class="muted">{{ subject.count }}</span>
                </button>
              </div>
            </li>
          </ul>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.page {
  animation: rise 0.75s ease 0.08s both;
}

.title {
  font-family: "Fraunces", serif;
  font-size: clamp(1.65rem, 4.5vw, 2.15rem);
  font-weight: 500;
  letter-spacing: -0.02em;
  margin: 0 0 0.55rem;
}

.lede {
  margin: 0 0 1.25rem;
  font-size: 1.05rem;
  color: var(--ink-soft);
}

.tabs {
  display: inline-flex;
  margin-bottom: 1.25rem;
  border: 1px solid var(--line);
  border-radius: 999px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.72);
}

.tabs button {
  border: 0;
  padding: 0.55rem 1.1rem;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.tabs button + button {
  border-left: 1px solid var(--line);
}

.tabs button[aria-selected="true"] {
  background: var(--ink);
  color: #fff;
}

.form {
  display: grid;
  gap: 0.9rem;
  margin-bottom: 1.25rem;
}

.label {
  display: block;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  margin-bottom: 0.45rem;
  color: var(--ink-soft);
}

.row {
  display: flex;
  gap: 0.65rem;
}

.input {
  flex: 1;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding: 0.85rem 1rem;
  font: inherit;
  font-size: 1.05rem;
  color: var(--ink);
  border: 1.5px solid var(--line);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.78);
}

.input:focus {
  outline: none;
  border-color: var(--mint);
  background: #fff;
  box-shadow: 0 0 0 4px rgba(126, 184, 159, 0.22);
}

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  flex-shrink: 0;
  padding: 0.75rem 1.2rem;
  font: inherit;
  font-weight: 700;
  color: #fff;
  background: linear-gradient(160deg, var(--accent), var(--accent-deep));
  border: none;
  border-radius: 14px;
  cursor: pointer;
}

.btn.secondary {
  color: var(--ink);
  background: rgba(255, 255, 255, 0.85);
  border: 1.5px solid var(--line);
}

.btn:disabled {
  opacity: 0.7;
  cursor: not-allowed;
}

.btn-spin {
  width: 0.95rem;
  height: 0.95rem;
  border: 2px solid rgba(255, 255, 255, 0.35);
  border-top-color: #fff;
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}

.link {
  border: 0;
  background: none;
  padding: 0.25rem 0.4rem;
  font: inherit;
  color: var(--ink-soft);
  text-decoration: underline;
  cursor: pointer;
}

.link.danger {
  color: #b23a2f;
}

.card {
  margin-bottom: 1.1rem;
  padding: 1.25rem 1.35rem;
  border-radius: 18px;
  border: 1.5px solid var(--line);
  background: rgba(255, 255, 255, 0.82);
  box-shadow: var(--shadow);
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.85rem;
}

.card-title {
  margin: 0 0 0.85rem;
  font-size: 1rem;
  font-weight: 700;
}

.card-head .card-title {
  margin: 0;
}

.chip {
  padding: 0.2rem 0.65rem;
  border-radius: 999px;
  background: rgba(126, 184, 159, 0.22);
  font-size: 0.9rem;
}

.explanation {
  margin: 0;
  line-height: 1.7;
  white-space: pre-wrap;
}

.placeholder,
.muted {
  color: rgba(42, 85, 76, 0.6);
}

.placeholder {
  margin: 0;
}

.error {
  color: #b23a2f;
}

.ok {
  color: #1f7a4d;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  align-items: center;
  margin-top: 0.9rem;
}

.actions.tight {
  margin-top: 0;
}

.small {
  font-size: 0.88rem;
}

.format {
  margin-top: 1rem;
}

.format summary {
  cursor: pointer;
  font-weight: 600;
}

.format pre {
  overflow-x: auto;
  padding: 0.85rem;
  border-radius: 12px;
  background: rgba(20, 53, 47, 0.06);
  font-size: 0.82rem;
}

.set-list,
.wrong-list ul,
.options {
  list-style: none;
  margin: 0;
  padding: 0;
}

.set {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  padding: 0.75rem 0;
  border-bottom: 1px solid var(--line);
}

.subject-row {
  flex-basis: 100%;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}

.subject-btn {
  padding: 0.3rem 0.7rem;
  font: inherit;
  font-size: 0.88rem;
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  cursor: pointer;
}

.subject-btn:hover {
  border-color: var(--mint);
}

.q-tag {
  margin-left: 0.4rem;
  padding: 0.1rem 0.55rem;
  border-radius: 999px;
  background: rgba(126, 184, 159, 0.22);
  color: var(--ink);
}

.q-num {
  font-weight: 700;
  margin-right: 0.25rem;
}

.subject-scores {
  margin: 0.5rem 0 1rem;
}

.subject-scores table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.95rem;
}

.subject-scores th,
.subject-scores td {
  padding: 0.45rem 0.5rem;
  text-align: left;
  border-bottom: 1px solid var(--line);
}

.subject-scores thead th {
  font-size: 0.8rem;
  color: var(--ink-soft);
}

.subject-scores tr.fail td,
.subject-scores tr.fail th {
  color: #b23a2f;
}

.set:last-child {
  border-bottom: 0;
}

.progress {
  margin: 0 0 0.4rem;
  font-size: 0.88rem;
  color: var(--ink-soft);
}

.progress-bar {
  height: 0.35rem;
  border-radius: 999px;
  background: var(--line);
  overflow: hidden;
  margin-bottom: 1rem;
}

.progress-bar span {
  display: block;
  height: 100%;
  background: var(--mint);
  transition: width 0.25s ease;
}

.question {
  margin: 0 0 1rem;
  font-size: 1.08rem;
  font-weight: 600;
  line-height: 1.6;
  white-space: pre-wrap;
}

.question.small {
  font-size: 0.95rem;
  margin-bottom: 0.3rem;
}

.options {
  display: grid;
  gap: 0.5rem;
}

.option {
  display: flex;
  gap: 0.6rem;
  width: 100%;
  padding: 0.75rem 0.9rem;
  text-align: left;
  font: inherit;
  color: var(--ink);
  background: #fff;
  border: 1.5px solid var(--line);
  border-radius: 12px;
  cursor: pointer;
}

.option:hover:not(:disabled) {
  border-color: var(--mint);
}

.option:disabled {
  cursor: default;
}

.option.correct {
  border-color: #1f7a4d;
  background: rgba(31, 122, 77, 0.1);
}

.option.wrong {
  border-color: #b23a2f;
  background: rgba(178, 58, 47, 0.08);
}

.option.dim {
  opacity: 0.55;
}

.num {
  font-weight: 700;
}

.feedback {
  margin-top: 1rem;
}

.feedback p {
  margin: 0 0 0.5rem;
}

.score {
  font-size: 1.1rem;
}

.sub {
  font-size: 0.95rem;
  margin: 1rem 0 0.5rem;
}

.wrong-list li {
  padding: 0.65rem 0;
  border-bottom: 1px solid var(--line);
}

.wrong-list p {
  margin: 0 0 0.25rem;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}

@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(12px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 520px) {
  .row {
    flex-direction: column;
  }
}
</style>
