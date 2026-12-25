<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import ResearchTabs from "../components/ResearchTabs.vue";
import "../mr.css";
import {
  fmtDateTime,
  fmtNumber,
  mrApi,
  RUN_STATUS_KO,
  VERDICT_FILTERS,
  VERDICT_KO,
} from "../mr";

type Summary = {
  newItemIds: number[];
  verified: { id: number; name: string; verdict: string; total: number | null; reason: string | null; error: string | null; isNew: boolean }[];
  changed: { id: number; name: string; from: string; to: string }[];
  newQuestions: { question: string; priority: number }[];
};
type Report = { runId: number; body: string; summary: Summary | null; createdAt: string };
type Run = {
  id: number;
  day: string;
  trigger: string;
  status: string;
  stage: string;
  resumedFrom: number | null;
  searches: number;
  apiCalls: number;
  inputTokens: number;
  outputTokens: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  hasReport?: boolean;
};
type Overview = {
  report: Report | null;
  lastRun: Run | null;
  autoEnabled: boolean;
  running: boolean;
  usageToday: { runs: number; searches: number; calls: number; tokens: number };
  limits: { runs: number; searches: number; calls: number; tokens: number | null };
  scope: string;
  verdictCounts: Record<string, number>;
  pendingQuestions: number;
};
type ItemRow = {
  id: number;
  name: string;
  targetCustomer: string | null;
  problem: string | null;
  totalScore: number | null;
  verdict: string;
  verdictReason: string | null;
  feedback: { choice: string; memo: string | null } | null;
  updatedAt: string;
};
type Question = {
  id: number;
  question: string;
  itemId: number | null;
  itemName: string | null;
  depth: number;
  priority: number;
  status: string;
  source: string;
};

const route = useRoute();
const router = useRouter();
const tab = computed(() => (route.params.tab as string) || "report");

const overview = ref<Overview | null>(null);
const loadError = ref("");
const actionMsg = ref("");
const actionError = ref("");
const busy = ref(false);
let poll: ReturnType<typeof setInterval> | null = null;

async function loadOverview() {
  try {
    overview.value = await mrApi<Overview>("/overview");
    loadError.value = "";
  } catch (e) {
    loadError.value = (e as Error).message;
  }
}

/** The panel shows only what the server confirms: it changes after the save succeeds, never before. */
async function setAuto(enabled: boolean) {
  if (!enabled && !confirm("자동 실행을 끌까요? 끄면 매일 오전 5시 조사가 멈춥니다.")) return;
  busy.value = true;
  actionMsg.value = "";
  actionError.value = "";
  try {
    const saved = await mrApi<{ autoEnabled: boolean }>("/settings", {
      method: "PUT",
      body: JSON.stringify({ autoEnabled: enabled }),
    });
    if (overview.value) overview.value.autoEnabled = saved.autoEnabled;
    actionMsg.value = saved.autoEnabled ? "자동 실행을 켰습니다. 서버에 저장됐습니다." : "자동 실행을 껐습니다. 서버에 저장됐습니다.";
  } catch (e) {
    actionError.value = `저장하지 못했습니다: ${(e as Error).message}`;
  } finally {
    busy.value = false;
    await loadOverview();
  }
}

/** Next 05:00 in Korea time (= 20:00 UTC), when cron starts the engine. */
const nextRunText = computed(() => {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const next = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate(), 5 - 9));
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next.toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
});

async function runNow() {
  if (!confirm("지금 조사를 실행할까요? 하루 상한이 그대로 적용되고 API 비용이 듭니다.")) return;
  busy.value = true;
  actionError.value = "";
  try {
    const data = await mrApi<{ detail: string }>("/run-now", { method: "POST", body: "{}" });
    actionMsg.value = data.detail;
  } catch (e) {
    actionError.value = (e as Error).message;
  } finally {
    busy.value = false;
    setTimeout(loadOverview, 1500);
  }
}

// ---- 보고 tab (?run= shows an older report)
const selectedReport = ref<Report | null>(null);
const reportError = ref("");
async function loadReport() {
  reportError.value = "";
  const runId = Number(route.query.run);
  if (!runId) {
    selectedReport.value = null;
    return;
  }
  try {
    selectedReport.value = await mrApi<Report>(`/reports/${runId}`);
  } catch (e) {
    reportError.value = (e as Error).message;
  }
}
const report = computed(() => selectedReport.value ?? overview.value?.report ?? null);
const newItems = computed(() => report.value?.summary?.verified.filter((v) => v.isNew) ?? []);
const otherVerified = computed(() => report.value?.summary?.verified.filter((v) => !v.isNew) ?? []);

// ---- 아이템 tab
const verdictFilter = ref("");
const sort = ref<"score" | "date">("score");
const items = ref<ItemRow[]>([]);
const itemsLoading = ref(false);
const itemsError = ref("");
async function loadItems() {
  itemsLoading.value = true;
  itemsError.value = "";
  try {
    const params = new URLSearchParams({ sort: sort.value });
    if (verdictFilter.value) params.set("verdict", verdictFilter.value);
    items.value = (await mrApi<{ items: ItemRow[] }>(`/items?${params}`)).items;
  } catch (e) {
    itemsError.value = (e as Error).message;
  } finally {
    itemsLoading.value = false;
  }
}

// ---- 질문 대기열 tab
const questionStatus = ref<"pending" | "done">("pending");
const questions = ref<Question[]>([]);
const questionsError = ref("");
const newQuestion = ref("");
const newPriority = ref(3);
const questionMsg = ref("");
async function loadQuestions() {
  questionsError.value = "";
  try {
    questions.value = (await mrApi<{ items: Question[] }>(`/questions?status=${questionStatus.value}`)).items;
  } catch (e) {
    questionsError.value = (e as Error).message;
  }
}
async function addQuestion() {
  questionsError.value = "";
  questionMsg.value = "";
  try {
    await mrApi("/questions", {
      method: "POST",
      body: JSON.stringify({ question: newQuestion.value, priority: newPriority.value }),
    });
    newQuestion.value = "";
    questionMsg.value = "질문을 대기열에 넣었습니다. 다음 회차의 발굴에 쓰입니다.";
    await loadQuestions();
  } catch (e) {
    questionsError.value = (e as Error).message;
  }
}
async function setPriority(q: Question, event: Event) {
  const priority = Number((event.target as HTMLSelectElement).value);
  try {
    await mrApi(`/questions/${q.id}`, { method: "PATCH", body: JSON.stringify({ priority }) });
    q.priority = priority;
  } catch (e) {
    questionsError.value = (e as Error).message;
  }
}
async function dropQuestion(q: Question) {
  if (!confirm("이 질문을 대기열에서 뺄까요?")) return;
  try {
    await mrApi(`/questions/${q.id}`, { method: "DELETE" });
    questions.value = questions.value.filter((x) => x.id !== q.id);
  } catch (e) {
    questionsError.value = (e as Error).message;
  }
}

// ---- 실행 기록 tab
const runs = ref<Run[]>([]);
const runsError = ref("");
async function loadRuns() {
  runsError.value = "";
  try {
    runs.value = (await mrApi<{ items: Run[] }>("/runs?limit=30")).items;
  } catch (e) {
    runsError.value = (e as Error).message;
  }
}

function loadTab() {
  if (tab.value === "report") loadReport();
  if (tab.value === "items") loadItems();
  if (tab.value === "questions") loadQuestions();
  if (tab.value === "runs") loadRuns();
}

watch(() => [route.params.tab, route.query.run], loadTab);
watch([verdictFilter, sort], loadItems);
watch(questionStatus, loadQuestions);

onMounted(async () => {
  await loadOverview();
  loadTab();
  // While a run is in progress, refresh the status every 10 seconds.
  poll = setInterval(() => {
    if (overview.value?.running) {
      loadOverview();
      if (tab.value === "runs") loadRuns();
    }
  }, 10000);
});
onBeforeUnmount(() => {
  if (poll) clearInterval(poll);
});

const TABS = [
  { key: "report", label: "오늘의 보고" },
  { key: "items", label: "아이템" },
  { key: "questions", label: "질문 대기열" },
  { key: "runs", label: "실행 기록" },
];

function usageText(used: number, limit: number | null) {
  return limit ? `${fmtNumber(used)} / ${fmtNumber(limit)}` : `${fmtNumber(used)} / 미설정`;
}

function showReport(runId: number) {
  router.push({ path: "/research/auto/report", query: { run: String(runId) } });
}
</script>

<template>
  <section class="mr-page">
    <ResearchTabs />
    <h1 class="mr-title">자동 조사</h1>
    <p class="mr-lede">
      정해진 시간마다 사업 아이템을 찾고 검증합니다.
      <template v-if="overview">탐색 범위: {{ overview.scope }}</template>
    </p>

    <p v-if="loadError" class="mr-error">{{ loadError }}</p>

    <div v-if="overview" class="mr-card">
      <div class="mr-auto" :class="overview.autoEnabled ? 'mr-auto-on' : 'mr-auto-off'" role="status" aria-live="polite">
        <div class="mr-auto-text">
          <strong class="mr-auto-state">
            <span class="mr-auto-dot" aria-hidden="true" />
            자동 실행 {{ overview.autoEnabled ? "켜짐" : "꺼짐" }}
          </strong>
          <span class="mr-auto-sub">
            <template v-if="overview.autoEnabled">매일 오전 5시(한국 시간)에 조사합니다. 다음 실행: {{ nextRunText }}</template>
            <template v-else>꺼져 있어 매일 자동 조사를 하지 않습니다. "지금 실행"은 쓸 수 있습니다.</template>
          </span>
        </div>
        <button
          type="button"
          class="mr-btn"
          :class="{ 'mr-btn-ghost': overview.autoEnabled }"
          :disabled="busy"
          @click="setAuto(!overview.autoEnabled)"
        >
          {{ busy ? "저장 중…" : overview.autoEnabled ? "끄기" : "켜기" }}
        </button>
      </div>
      <div class="mr-row" style="margin-top: 0.8rem">
        <button type="button" class="mr-btn mr-btn-ghost" :disabled="busy || overview.running" @click="runNow">
          {{ overview.running ? "실행 중…" : "지금 실행" }}
        </button>
      </div>
      <p v-if="actionMsg" class="mr-ok">{{ actionMsg }}</p>
      <p v-if="actionError" class="mr-error">{{ actionError }}</p>
      <div class="mr-stats" aria-label="오늘 사용량">
        <div class="mr-stat"><b>{{ usageText(overview.usageToday.runs, overview.limits.runs) }}</b><span>오늘 실행</span></div>
        <div class="mr-stat"><b>{{ usageText(overview.usageToday.searches, overview.limits.searches) }}</b><span>웹 검색</span></div>
        <div class="mr-stat"><b>{{ usageText(overview.usageToday.calls, overview.limits.calls) }}</b><span>API 호출</span></div>
        <div class="mr-stat"><b>{{ usageText(overview.usageToday.tokens, overview.limits.tokens) }}</b><span>토큰</span></div>
      </div>
      <p v-if="overview.lastRun" class="mr-muted" style="margin: 0.7rem 0 0">
        마지막 실행 #{{ overview.lastRun.id }} · {{ fmtDateTime(overview.lastRun.startedAt) }} ·
        {{ RUN_STATUS_KO[overview.lastRun.status] ?? overview.lastRun.status }}
      </p>
    </div>

    <nav class="mr-tabs" aria-label="자동 조사 화면">
      <RouterLink
        v-for="t in TABS"
        :key="t.key"
        :to="`/research/auto/${t.key}`"
        class="mr-tab"
        :class="{ active: tab === t.key }"
      >
        {{ t.label }}
      </RouterLink>
    </nav>

    <!-- 오늘의 보고 -->
    <template v-if="tab === 'report'">
      <p v-if="reportError" class="mr-error">{{ reportError }}</p>
      <p v-if="!report" class="mr-placeholder">아직 보고서가 없습니다. 첫 실행이 끝나면 여기에 나옵니다.</p>
      <template v-else>
        <p class="mr-muted">
          회차 #{{ report.runId }} · {{ fmtDateTime(report.createdAt) }}
          <RouterLink v-if="selectedReport" to="/research/auto/report">최신 보고 보기</RouterLink>
        </p>

        <div class="mr-card">
          <h2 class="mr-card-title">새 아이템</h2>
          <p v-if="!newItems.length" class="mr-placeholder">이번 회차에 새로 검증한 아이템이 없습니다.</p>
          <ul v-else class="mr-list">
            <li v-for="v in newItems" :key="v.id">
              <RouterLink :to="`/research/auto/items/${v.id}`" class="mr-list-item">
                <div class="mr-row mr-spread">
                  <span class="mr-item-name">{{ v.name }}</span>
                  <span v-if="v.error" class="mr-badge mr-v-drop">오류</span>
                  <span v-else class="mr-row">
                    <span v-if="v.total !== null" class="mr-score">{{ v.total.toFixed(2) }}</span>
                    <span class="mr-badge" :class="`mr-v-${v.verdict}`">{{ VERDICT_KO[v.verdict] }}</span>
                  </span>
                </div>
                <p v-if="v.reason || v.error" class="mr-muted" style="margin: 0.4rem 0 0">{{ v.error ?? v.reason }}</p>
              </RouterLink>
            </li>
          </ul>
        </div>

        <div class="mr-card">
          <h2 class="mr-card-title">판정이 바뀐 아이템</h2>
          <p v-if="!report.summary?.changed.length" class="mr-placeholder">없음</p>
          <ul v-else class="mr-list">
            <li v-for="c in report.summary.changed" :key="c.id">
              <RouterLink :to="`/research/auto/items/${c.id}`" class="mr-list-item mr-row mr-spread">
                <span class="mr-item-name">{{ c.name }}</span>
                <span class="mr-row">
                  <span class="mr-badge" :class="`mr-v-${c.from}`">{{ VERDICT_KO[c.from] }}</span>→
                  <span class="mr-badge" :class="`mr-v-${c.to}`">{{ VERDICT_KO[c.to] }}</span>
                </span>
              </RouterLink>
            </li>
          </ul>
        </div>

        <div v-if="otherVerified.length" class="mr-card">
          <h2 class="mr-card-title">다시 검증한 아이템</h2>
          <ul class="mr-list">
            <li v-for="v in otherVerified" :key="v.id">
              <RouterLink :to="`/research/auto/items/${v.id}`" class="mr-list-item mr-row mr-spread">
                <span class="mr-item-name">{{ v.name }}</span>
                <span class="mr-badge" :class="v.error ? 'mr-v-drop' : `mr-v-${v.verdict}`">
                  {{ v.error ? "오류" : VERDICT_KO[v.verdict] }}
                </span>
              </RouterLink>
            </li>
          </ul>
        </div>

        <details class="mr-card mr-details">
          <summary>회차 요약 전문</summary>
          <p class="mr-pre" style="margin-top: 0.8rem">{{ report.body }}</p>
        </details>
      </template>
    </template>

    <!-- 아이템 목록 -->
    <template v-if="tab === 'items'">
      <div class="mr-row" style="margin-bottom: 0.8rem">
        <button type="button" class="mr-chip" :class="{ active: !verdictFilter }" @click="verdictFilter = ''">
          전체
        </button>
        <button
          v-for="v in VERDICT_FILTERS"
          :key="v"
          type="button"
          class="mr-chip"
          :class="{ active: verdictFilter === v }"
          @click="verdictFilter = v"
        >
          {{ VERDICT_KO[v] }}
          <template v-if="overview?.verdictCounts[v]">{{ overview.verdictCounts[v] }}</template>
        </button>
      </div>
      <div class="mr-row" style="margin-bottom: 0.9rem">
        <label class="mr-muted" for="mr-sort">정렬</label>
        <select id="mr-sort" v-model="sort" class="mr-select">
          <option value="score">점수순</option>
          <option value="date">날짜순</option>
        </select>
      </div>
      <p v-if="itemsError" class="mr-error">{{ itemsError }}</p>
      <p v-else-if="itemsLoading" class="mr-placeholder">불러오는 중…</p>
      <p v-else-if="!items.length" class="mr-placeholder">해당하는 아이템이 없습니다.</p>
      <ul v-else class="mr-list">
        <li v-for="item in items" :key="item.id">
          <RouterLink :to="`/research/auto/items/${item.id}`" class="mr-list-item">
            <div class="mr-row mr-spread">
              <span class="mr-item-name">{{ item.name }}</span>
              <span class="mr-row">
                <span v-if="item.feedback" class="mr-badge">{{ item.feedback.choice === "interest" ? "★ 관심" : "제외함" }}</span>
                <span v-if="item.totalScore !== null" class="mr-score">{{ item.totalScore.toFixed(2) }}</span>
                <span class="mr-badge" :class="`mr-v-${item.verdict}`">{{ VERDICT_KO[item.verdict] }}</span>
              </span>
            </div>
            <p class="mr-muted" style="margin: 0.35rem 0 0">
              {{ item.targetCustomer }} · {{ fmtDateTime(item.updatedAt) }}
            </p>
          </RouterLink>
        </li>
      </ul>
    </template>

    <!-- 질문 대기열 -->
    <template v-if="tab === 'questions'">
      <form class="mr-card" @submit.prevent="addQuestion">
        <h2 class="mr-card-title">질문 직접 추가</h2>
        <textarea
          v-model="newQuestion"
          class="mr-textarea"
          maxlength="500"
          placeholder="예: 소규모 식당의 냉동고 고장 알림 수요가 있는가?"
        />
        <div class="mr-row" style="margin-top: 0.6rem">
          <label class="mr-muted" for="mr-new-priority">우선순위</label>
          <select id="mr-new-priority" v-model.number="newPriority" class="mr-select">
            <option v-for="p in [5, 4, 3, 2, 1]" :key="p" :value="p">{{ p }}</option>
          </select>
          <button type="submit" class="mr-btn" :disabled="!newQuestion.trim()">추가</button>
        </div>
        <p v-if="questionMsg" class="mr-ok">{{ questionMsg }}</p>
      </form>

      <div class="mr-row" style="margin-bottom: 0.8rem">
        <button type="button" class="mr-chip" :class="{ active: questionStatus === 'pending' }" @click="questionStatus = 'pending'">
          대기 중
        </button>
        <button type="button" class="mr-chip" :class="{ active: questionStatus === 'done' }" @click="questionStatus = 'done'">
          조사함
        </button>
      </div>
      <p v-if="questionsError" class="mr-error">{{ questionsError }}</p>
      <p v-if="!questions.length" class="mr-placeholder">질문이 없습니다.</p>
      <ul v-else class="mr-list">
        <li v-for="q in questions" :key="q.id" class="mr-list-item">
          <p style="margin: 0 0 0.5rem; line-height: 1.5">{{ q.question }}</p>
          <div class="mr-row mr-spread">
            <span class="mr-muted">
              <span class="mr-badge">{{ q.source === "user" ? "직접" : "AI" }}</span>
              깊이 {{ q.depth }}
              <template v-if="q.itemId">
                · <RouterLink :to="`/research/auto/items/${q.itemId}`">{{ q.itemName ?? `아이템 #${q.itemId}` }}</RouterLink>
              </template>
              <template v-else> · 발굴용</template>
            </span>
            <span v-if="q.status === 'pending'" class="mr-row">
              <select class="mr-select" :value="q.priority" aria-label="우선순위" @change="setPriority(q, $event)">
                <option v-for="p in [5, 4, 3, 2, 1]" :key="p" :value="p">우선순위 {{ p }}</option>
              </select>
              <button type="button" class="mr-btn mr-btn-small mr-btn-danger" @click="dropQuestion(q)">삭제</button>
            </span>
            <span v-else class="mr-muted">우선순위 {{ q.priority }}</span>
          </div>
        </li>
      </ul>
    </template>

    <!-- 실행 기록 -->
    <template v-if="tab === 'runs'">
      <p v-if="runsError" class="mr-error">{{ runsError }}</p>
      <p v-else-if="!runs.length" class="mr-placeholder">실행 기록이 없습니다.</p>
      <ul v-else class="mr-list">
        <li v-for="r in runs" :key="r.id" class="mr-list-item">
          <div class="mr-row mr-spread">
            <span class="mr-item-name">#{{ r.id }} · {{ r.day }}</span>
            <span class="mr-badge" :class="`mr-s-${r.status}`">{{ RUN_STATUS_KO[r.status] ?? r.status }}</span>
          </div>
          <p class="mr-muted" style="margin: 0.4rem 0 0">
            {{ r.trigger === "manual" ? "지금 실행" : "자동" }} · {{ fmtDateTime(r.startedAt) }}
            <template v-if="r.finishedAt"> ~ {{ fmtDateTime(r.finishedAt) }}</template>
            · 단계 {{ r.stage }}
            <template v-if="r.resumedFrom"> · #{{ r.resumedFrom }} 이어서</template>
          </p>
          <p class="mr-muted" style="margin: 0.3rem 0 0">
            검색 {{ r.searches }}회 · API 호출 {{ r.apiCalls }}회 · 토큰 입력 {{ fmtNumber(r.inputTokens) }} / 출력
            {{ fmtNumber(r.outputTokens) }}
          </p>
          <p v-if="r.error" class="mr-error" style="font-size: 0.9rem">{{ r.error }}</p>
          <button v-if="r.hasReport" type="button" class="mr-btn mr-btn-ghost mr-btn-small" style="margin-top: 0.5rem" @click="showReport(r.id)">
            보고서 보기
          </button>
        </li>
      </ul>
    </template>
  </section>
</template>
