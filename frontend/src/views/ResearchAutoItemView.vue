<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { RouterLink, useRoute } from "vue-router";
import "../mr.css";
import { fmtDateTime, hostOf, mrApi, safeUrl, SCORE_LABELS, VERDICT_KO } from "../mr";

type Fact = {
  id: number;
  content: string;
  sourceUrl: string;
  sourceTitle: string | null;
  publishedAt: string | null;
  checkedAt: string;
};
type Inference = { id: number; kind: string; content: string; factIds: number[] };
type CrossExam = {
  failure_reasons: { reason: string; basis: string }[];
  weak_facts: { fact_id: number; issue: string }[];
  kill_condition: string;
  cheap_test: string;
  verdict: string;
};
type Item = {
  id: number;
  name: string;
  targetCustomer: string | null;
  problem: string | null;
  currentSolution: string | null;
  solution: string | null;
  scores: Record<string, { score: number | null; reason: string }> | null;
  totalScore: number | null;
  verdict: string;
  verdictReason: string | null;
  prevVerdict: string | null;
  crossExam: CrossExam | null;
  feedback: { choice: string; memo: string | null } | null;
  facts: Fact[];
  inferences: Inference[];
  questions: { id: number; question: string; status: string; priority: number; depth: number }[];
  updatedAt: string;
};

const route = useRoute();
const item = ref<Item | null>(null);
const error = ref("");

const choice = ref<string | null>(null);
const memo = ref("");
const saving = ref(false);
const saveMsg = ref("");
const saveError = ref("");

const verifyInferences = computed(() => item.value?.inferences.filter((i) => i.kind === "verify") ?? []);

async function load() {
  error.value = "";
  try {
    item.value = await mrApi<Item>(`/items/${route.params.id}`);
    choice.value = item.value.feedback?.choice ?? null;
    memo.value = item.value.feedback?.memo ?? "";
  } catch (e) {
    error.value = (e as Error).message;
  }
}

async function saveFeedback(next: string | null) {
  saving.value = true;
  saveMsg.value = "";
  saveError.value = "";
  try {
    await mrApi(`/items/${route.params.id}/feedback`, {
      method: "PUT",
      body: JSON.stringify({ choice: next, memo: memo.value }),
    });
    choice.value = next;
    saveMsg.value =
      next === "exclude"
        ? "제외했습니다. 다음 회차부터 비슷한 아이템이 다시 나오지 않습니다."
        : next === "interest"
          ? "관심으로 표시했습니다. 다음 발굴에 반영됩니다."
          : "선택을 지웠습니다.";
  } catch (e) {
    saveError.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}

function toggle(next: "interest" | "exclude") {
  saveFeedback(choice.value === next ? null : next);
}

onMounted(load);
</script>

<template>
  <section class="mr-page">
    <RouterLink to="/research/auto/items" class="mr-muted">← 아이템 목록</RouterLink>

    <p v-if="error" class="mr-error">{{ error }}</p>
    <p v-else-if="!item" class="mr-placeholder">불러오는 중…</p>

    <template v-else>
      <h1 class="mr-title" style="margin-top: 0.6rem">{{ item.name }}</h1>
      <div class="mr-row" style="margin-bottom: 1rem">
        <span class="mr-badge" :class="`mr-v-${item.verdict}`">{{ VERDICT_KO[item.verdict] }}</span>
        <span v-if="item.totalScore !== null" class="mr-score">평균 {{ item.totalScore.toFixed(2) }} / 5</span>
        <span v-if="item.prevVerdict && item.prevVerdict !== item.verdict && item.prevVerdict !== 'candidate'" class="mr-muted">
          이전 판정: {{ VERDICT_KO[item.prevVerdict] }}
        </span>
        <span class="mr-muted">{{ fmtDateTime(item.updatedAt) }}</span>
      </div>

      <div class="mr-card">
        <h2 class="mr-card-title">내 선택</h2>
        <div class="mr-row">
          <button type="button" class="mr-btn mr-btn-ghost" :class="{ on: choice === 'interest' }" :disabled="saving" @click="toggle('interest')">
            ★ 관심
          </button>
          <button type="button" class="mr-btn mr-btn-ghost" :class="{ on: choice === 'exclude' }" :disabled="saving" @click="toggle('exclude')">
            제외
          </button>
        </div>
        <textarea v-model="memo" class="mr-textarea" style="margin-top: 0.6rem" maxlength="1000" placeholder="메모 (다음 조사에 이유로 전달됩니다)" />
        <button type="button" class="mr-btn mr-btn-small" style="margin-top: 0.5rem" :disabled="saving || !choice" @click="saveFeedback(choice)">
          메모 저장
        </button>
        <p v-if="saveMsg" class="mr-ok">{{ saveMsg }}</p>
        <p v-if="saveError" class="mr-error">{{ saveError }}</p>
      </div>

      <div class="mr-card">
        <h2 class="mr-card-title">아이템</h2>
        <p class="mr-pre"><b>대상 고객</b> {{ item.targetCustomer }}</p>
        <p class="mr-pre"><b>겪는 문제</b> {{ item.problem }}</p>
        <p class="mr-pre"><b>지금 쓰는 해결책</b> {{ item.currentSolution }}</p>
        <p class="mr-pre"><b>해결 방법</b> {{ item.solution }}</p>
      </div>

      <div class="mr-card">
        <h2 class="mr-card-title">판정 이유</h2>
        <div class="mr-ai">
          <span class="mr-ai-label">AI 판단</span>
          <p class="mr-pre">{{ item.verdictReason ?? "아직 판정 전입니다." }}</p>
        </div>
      </div>

      <div v-if="item.scores" class="mr-card">
        <h2 class="mr-card-title">항목별 점수 (AI 평가)</h2>
        <div class="mr-scores">
          <div v-for="s in SCORE_LABELS" :key="s.key" class="mr-score-row">
            <b>{{ s.label }}</b>
            <span>
              <template v-if="item.scores[s.key]?.score != null">
                <span class="mr-score">{{ item.scores[s.key].score }}</span> / 5
                <span class="mr-bar"><i :style="{ width: `${(item.scores[s.key].score ?? 0) * 20}%` }" /></span>
              </template>
              <span v-else class="mr-muted">근거 없음</span>
            </span>
            <span class="mr-score-reason mr-muted">{{ item.scores[s.key]?.reason }}</span>
          </div>
        </div>
      </div>

      <h2 class="mr-h2">확인된 사실 {{ item.facts.length }}개</h2>
      <p class="mr-muted" style="margin-top: -0.4rem">웹 검색 결과에서 출처를 확인한 내용만 보여 줍니다. 원문과 맞는지 열어서 확인하세요.</p>
      <p v-if="!item.facts.length" class="mr-placeholder">아직 없습니다.</p>
      <ul v-else class="mr-list">
        <li v-for="f in item.facts" :key="f.id" class="mr-fact">
          <span class="mr-fact-label">사실 F{{ f.id }}</span>
          <p class="mr-pre">{{ f.content }}</p>
          <span class="mr-fact-source">
            출처:
            <a v-if="safeUrl(f.sourceUrl)" :href="safeUrl(f.sourceUrl)!" target="_blank" rel="noopener noreferrer nofollow">
              {{ f.sourceTitle || hostOf(f.sourceUrl) }}
            </a>
            <span v-else>{{ f.sourceUrl }} (링크 아님)</span>
            <template v-if="f.publishedAt"> · 발행 {{ f.publishedAt }}</template>
            · 확인 {{ fmtDateTime(f.checkedAt) }}
          </span>
        </li>
      </ul>

      <h2 class="mr-h2">AI 추론</h2>
      <p class="mr-muted" style="margin-top: -0.4rem">사실에서 AI가 끌어낸 생각입니다. 사실이 아니며, 다음 조사의 근거로 쓰지 않습니다.</p>
      <p v-if="!verifyInferences.length" class="mr-placeholder">없음</p>
      <ul v-else class="mr-list">
        <li v-for="n in verifyInferences" :key="n.id" class="mr-ai">
          <span class="mr-ai-label">AI 추론</span>
          <p class="mr-pre">{{ n.content }}</p>
          <span v-if="n.factIds.length" class="mr-muted">근거: {{ n.factIds.map((id) => `F${id}`).join(", ") }}</span>
        </li>
      </ul>

      <template v-if="item.crossExam">
        <h2 class="mr-h2">실패할 이유 (반대 심문)</h2>
        <div class="mr-ai">
          <span class="mr-ai-label">AI 심사자 의견</span>
          <ol style="margin: 0.3rem 0 0.6rem; padding-left: 1.2rem; line-height: 1.6">
            <li v-for="(r, i) in item.crossExam.failure_reasons" :key="i">
              <b>{{ r.reason }}</b>
              <span class="mr-muted"> — {{ r.basis }}</span>
            </li>
          </ol>
          <p v-if="item.crossExam.weak_facts.length" class="mr-pre">
            <b>약한 근거</b><br />
            <template v-for="w in item.crossExam.weak_facts" :key="w.fact_id">F{{ w.fact_id }}: {{ w.issue }}<br /></template>
          </p>
          <p class="mr-pre"><b>바로 접을 조건</b> {{ item.crossExam.kill_condition }}</p>
          <p class="mr-pre"><b>2주·100만 원 이하 검증</b> {{ item.crossExam.cheap_test }}</p>
          <p class="mr-muted">심사자 판정: {{ VERDICT_KO[item.crossExam.verdict] }}</p>
        </div>
      </template>

      <template v-if="item.questions.length">
        <h2 class="mr-h2">이 아이템의 조사 질문</h2>
        <ul class="mr-list">
          <li v-for="q in item.questions" :key="q.id" class="mr-list-item">
            <p style="margin: 0 0 0.3rem">{{ q.question }}</p>
            <span class="mr-muted">{{ q.status === "pending" ? "대기 중" : "조사함" }} · 우선순위 {{ q.priority }} · 깊이 {{ q.depth }}</span>
          </li>
        </ul>
      </template>
    </template>
  </section>
</template>
