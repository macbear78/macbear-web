<script setup lang="ts">
import { onMounted, ref } from "vue";
import { RouterLink, useRouter } from "vue-router";
import { apiFetch } from "../api";
import ResearchTabs from "../components/ResearchTabs.vue";

type SavedDoc = {
  id: number;
  industry: string;
  focus: string | null;
  title: string;
  body: string;
  updatedAt: string;
};

const router = useRouter();

const industry = ref("");
const focus = ref("");
const report = ref("");
const loading = ref(false);
const error = ref("");

/** Industry and focus the current report was generated for (the inputs may change afterwards). */
const reportIndustry = ref("");
const reportFocus = ref("");
const saving = ref(false);
const saveError = ref("");

const docs = ref<SavedDoc[]>([]);
const docsLoading = ref(true);
const docsError = ref("");

async function generate() {
  const trimmedIndustry = industry.value.trim();
  if (!trimmedIndustry) {
    error.value = "업종을 입력해 주세요.";
    report.value = "";
    return;
  }

  loading.value = true;
  error.value = "";
  saveError.value = "";
  report.value = "";

  try {
    const res = await apiFetch("/api/research", {
      method: "POST",
      body: JSON.stringify({
        industry: trimmedIndustry,
        focus: focus.value.trim() || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      error.value = data.detail ?? data.error ?? "시장조사 초안 생성에 실패했습니다.";
      return;
    }
    report.value = data.report ?? "";
    reportIndustry.value = trimmedIndustry;
    reportFocus.value = focus.value.trim();
  } catch {
    error.value = "서버에 연결할 수 없습니다.";
  } finally {
    loading.value = false;
  }
}

async function save() {
  if (!report.value) return;
  saving.value = true;
  saveError.value = "";
  try {
    const res = await apiFetch("/api/research-docs", {
      method: "POST",
      body: JSON.stringify({
        industry: reportIndustry.value,
        focus: reportFocus.value || undefined,
        title: `${reportIndustry.value} 시장조사`,
        body: report.value,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      saveError.value = data.detail ?? "저장에 실패했습니다.";
      return;
    }
    await router.push(`/research/${data.id}`);
  } catch {
    saveError.value = "서버에 연결할 수 없습니다.";
  } finally {
    saving.value = false;
  }
}

async function loadDocs() {
  docsLoading.value = true;
  docsError.value = "";
  try {
    const res = await apiFetch("/api/research-docs");
    const data = await res.json();
    if (!res.ok) {
      docsError.value = data.detail ?? "저장된 문서를 불러오지 못했습니다.";
      return;
    }
    docs.value = data.items ?? [];
  } catch {
    docsError.value = "서버에 연결할 수 없습니다.";
  } finally {
    docsLoading.value = false;
  }
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("ko-KR", { year: "numeric", month: "short", day: "numeric" });
}

onMounted(loadDocs);
</script>

<template>
  <section class="page">
    <ResearchTabs />
    <h1 class="title">시장조사 초안</h1>
    <p class="lede">
      소규모 사업장 업종을 입력하면, 홈페이지 기반 Macbear IoT 관점의 조사 초안을 만듭니다.
    </p>

    <form class="form" @submit.prevent="generate">
      <label class="label" for="industry-input">업종</label>
      <input
        id="industry-input"
        v-model="industry"
        type="text"
        class="input"
        placeholder="예: 카페, 미용실, 소규모 공장"
        autocomplete="off"
        :disabled="loading"
      />

      <label class="label focus-label" for="focus-input">초점 (선택)</label>
      <input
        id="focus-input"
        v-model="focus"
        type="text"
        class="input"
        placeholder="예: 원격 모니터링, 알림, 홈페이지 연동"
        autocomplete="off"
        :disabled="loading"
      />

      <button type="submit" class="btn" :disabled="loading">
        <span v-if="loading" class="btn-spin" aria-hidden="true" />
        {{ loading ? "작성 중…" : "초안 만들기" }}
      </button>
    </form>

    <div
      class="result"
      :class="{ 'result-ready': report && !loading && !error }"
      aria-live="polite"
    >
      <div class="result-head">
        <h2 class="result-title">조사 초안</h2>
        <span v-if="report && !loading" class="result-tag">{{ reportIndustry }}</span>
      </div>

      <p v-if="error" class="error">{{ error }}</p>
      <p v-else-if="loading" class="placeholder">
        <span class="dots" aria-hidden="true"><i /><i /><i /></span>
        시장조사 초안을 작성하고 있습니다…
      </p>
      <p v-else-if="report" class="report">{{ report }}</p>
      <p v-else class="placeholder">결과가 여기에 표시됩니다.</p>

      <div v-if="report && !loading && !error" class="result-actions">
        <button type="button" class="btn btn-small" :disabled="saving" @click="save">
          {{ saving ? "저장 중…" : "저장하고 편집하기" }}
        </button>
        <p v-if="saveError" class="error">{{ saveError }}</p>
      </div>
    </div>

    <section class="saved" aria-labelledby="saved-title">
      <h2 id="saved-title" class="saved-title">저장된 조사</h2>
      <p v-if="docsLoading" class="placeholder">불러오는 중…</p>
      <p v-else-if="docsError" class="error">{{ docsError }}</p>
      <p v-else-if="!docs.length" class="placeholder">
        아직 저장된 조사가 없습니다. 초안을 만든 뒤 저장해 보세요.
      </p>
      <ul v-else class="saved-list">
        <li v-for="doc in docs" :key="doc.id">
          <RouterLink :to="`/research/${doc.id}`" class="saved-item">
            <span class="saved-row">
              <strong class="saved-name">{{ doc.title }}</strong>
              <span class="saved-date">{{ formatDate(doc.updatedAt) }}</span>
            </span>
            <span class="saved-meta">
              <span class="result-tag small">{{ doc.industry }}</span>
              <span v-if="doc.focus" class="saved-focus">{{ doc.focus }}</span>
            </span>
          </RouterLink>
        </li>
      </ul>
    </section>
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
  line-height: 1.2;
  margin: 0 0 0.55rem;
  color: var(--ink, #14352f);
}

.lede {
  margin: 0 0 1.75rem;
  font-size: 1.05rem;
  line-height: 1.5;
  color: var(--ink-soft, #2a554c);
}

.form {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  margin-bottom: 1.35rem;
}

.label {
  display: block;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--ink-soft, #2a554c);
}

.focus-label {
  margin-top: 0.45rem;
}

.input {
  width: 100%;
  box-sizing: border-box;
  padding: 0.9rem 1rem;
  font-family: inherit;
  font-size: 1.05rem;
  color: var(--ink, #14352f);
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.78);
  backdrop-filter: blur(8px);
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease,
    background 0.2s ease;
}

.input::placeholder {
  color: rgba(42, 85, 76, 0.45);
}

.input:focus {
  outline: none;
  border-color: var(--mint, #7eb89f);
  background: #fff;
  box-shadow: 0 0 0 4px rgba(126, 184, 159, 0.22);
}

.input:disabled {
  opacity: 0.7;
}

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  align-self: flex-start;
  margin-top: 0.55rem;
  padding: 0.9rem 1.35rem;
  font-family: inherit;
  font-size: 1rem;
  font-weight: 700;
  color: #fff;
  background: linear-gradient(160deg, var(--accent, #e07a3a), var(--accent-deep, #c45f22));
  border: none;
  border-radius: 14px;
  cursor: pointer;
  box-shadow: 0 10px 22px rgba(196, 95, 34, 0.28);
  transition:
    transform 0.15s ease,
    box-shadow 0.2s ease,
    filter 0.2s ease;
}

.btn:hover:not(:disabled) {
  transform: translateY(-1px);
  filter: brightness(1.04);
  box-shadow: 0 14px 26px rgba(196, 95, 34, 0.34);
}

.btn:active:not(:disabled) {
  transform: translateY(0);
}

.btn:disabled {
  opacity: 0.72;
  cursor: not-allowed;
  box-shadow: none;
}

.btn-spin {
  width: 0.95rem;
  height: 0.95rem;
  border: 2px solid rgba(255, 255, 255, 0.35);
  border-top-color: #fff;
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}

.result {
  min-height: 12rem;
  padding: 1.35rem 1.4rem 1.5rem;
  border-radius: 18px;
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: blur(10px);
  box-shadow: var(--shadow, 0 18px 40px rgba(20, 53, 47, 0.08));
  transition:
    border-color 0.25s ease,
    background 0.25s ease;
}

.result-ready {
  border-color: rgba(126, 184, 159, 0.55);
  background: rgba(255, 255, 255, 0.9);
  animation: softIn 0.45s ease both;
}

.result-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.85rem;
}

.result-title {
  margin: 0;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ink-soft, #2a554c);
}

.result-tag {
  font-family: "Fraunces", serif;
  font-size: 0.95rem;
  font-weight: 500;
  color: var(--ink, #14352f);
  padding: 0.2rem 0.65rem;
  border-radius: 999px;
  background: rgba(126, 184, 159, 0.22);
}

.report {
  margin: 0;
  font-size: 1.05rem;
  line-height: 1.7;
  white-space: pre-wrap;
  color: var(--ink, #14352f);
}

.result-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
  margin-top: 1.25rem;
  padding-top: 1.1rem;
  border-top: 1px solid var(--line, rgba(20, 53, 47, 0.12));
}

.btn-small {
  margin-top: 0;
  padding: 0.7rem 1.1rem;
  font-size: 0.95rem;
}

.saved {
  margin-top: 2.5rem;
}

.saved-title {
  margin: 0 0 0.85rem;
  font-family: "Fraunces", serif;
  font-size: 1.35rem;
  font-weight: 500;
  color: var(--ink, #14352f);
}

.saved-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.saved-item {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  padding: 0.95rem 1.1rem;
  border-radius: 16px;
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  background: rgba(255, 255, 255, 0.78);
  color: var(--ink, #14352f);
  text-decoration: none;
  transition:
    border-color 0.2s ease,
    transform 0.15s ease;
}

.saved-item:hover {
  border-color: rgba(126, 184, 159, 0.7);
  transform: translateY(-1px);
}

.saved-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.75rem;
}

.saved-name {
  font-weight: 700;
}

.saved-date {
  flex-shrink: 0;
  font-size: 0.85rem;
  color: var(--ink-soft, #2a554c);
}

.saved-meta {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  min-width: 0;
}

.result-tag.small {
  font-size: 0.82rem;
}

.saved-focus {
  font-size: 0.88rem;
  color: var(--ink-soft, #2a554c);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.placeholder {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  margin: 0;
  color: rgba(42, 85, 76, 0.55);
  line-height: 1.5;
}

.dots {
  display: inline-flex;
  gap: 0.2rem;
}

.dots i {
  width: 0.35rem;
  height: 0.35rem;
  border-radius: 50%;
  background: var(--mint, #7eb89f);
  animation: bounce 1s ease-in-out infinite;
}

.dots i:nth-child(2) {
  animation-delay: 0.15s;
}

.dots i:nth-child(3) {
  animation-delay: 0.3s;
}

.error {
  margin: 0;
  color: #b23a2f;
  line-height: 1.5;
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

@keyframes softIn {
  from {
    opacity: 0.4;
    transform: translateY(6px);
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

@keyframes bounce {
  0%,
  80%,
  100% {
    transform: translateY(0);
    opacity: 0.45;
  }
  40% {
    transform: translateY(-3px);
    opacity: 1;
  }
}

@media (max-width: 520px) {
  .btn {
    width: 100%;
    align-self: stretch;
  }
}
</style>
