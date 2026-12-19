<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { RouterLink, onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import { apiFetch } from "../api";

type ResearchDoc = {
  id: number;
  industry: string;
  focus: string | null;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
};

const SUGGESTIONS = [
  "6번 조사 질문마다 예상 답과 확인 방법을 붙여 줘",
  "경쟁/대안을 표처럼 항목별로 더 구체적으로 비교해 줘",
  "도입 비용과 월 요금 가정을 추가해 줘",
  "마케팅 메시지를 3개 더 써 줘",
];

const route = useRoute();
const router = useRouter();

const doc = ref<ResearchDoc | null>(null);
const loading = ref(true);
const error = ref("");

const editing = ref(false);
const draftTitle = ref("");
const draftBody = ref("");
const saving = ref(false);
const deleting = ref(false);

const instruction = ref("");
const refining = ref(false);
const refineError = ref("");
const proposal = ref("");

const dirty = computed(
  () => editing.value && !!doc.value && (draftTitle.value !== doc.value.title || draftBody.value !== doc.value.body)
);
/** The text the user is looking at: the unsaved draft while editing, otherwise the stored body. */
const workingBody = computed(() => (editing.value ? draftBody.value : doc.value?.body ?? ""));
const busy = computed(() => saving.value || deleting.value || refining.value);

async function load() {
  loading.value = true;
  error.value = "";
  try {
    const res = await apiFetch(`/api/research-docs/${route.params.id}`);
    const data = await res.json();
    if (!res.ok) {
      error.value = data.detail ?? "문서를 불러오지 못했습니다.";
      return;
    }
    doc.value = data;
  } catch {
    error.value = "서버에 연결할 수 없습니다.";
  } finally {
    loading.value = false;
  }
}

function startEdit() {
  if (!doc.value) return;
  draftTitle.value = doc.value.title;
  draftBody.value = doc.value.body;
  editing.value = true;
  error.value = "";
}

function cancelEdit() {
  if (dirty.value && !confirm("저장하지 않은 수정 내용을 버릴까요?")) return;
  editing.value = false;
  error.value = "";
}

async function save(title: string, body: string) {
  if (!doc.value) return false;
  saving.value = true;
  error.value = "";
  try {
    const res = await apiFetch(`/api/research-docs/${doc.value.id}`, {
      method: "PUT",
      body: JSON.stringify({ title, body }),
    });
    const data = await res.json();
    if (!res.ok) {
      error.value = data.detail ?? "저장에 실패했습니다.";
      return false;
    }
    doc.value = data;
    return true;
  } catch {
    error.value = "서버에 연결할 수 없습니다.";
    return false;
  } finally {
    saving.value = false;
  }
}

async function saveEdit() {
  if (await save(draftTitle.value, draftBody.value)) editing.value = false;
}

async function remove() {
  if (!doc.value || !confirm("이 조사 문서를 삭제할까요?")) return;
  deleting.value = true;
  error.value = "";
  try {
    const res = await apiFetch(`/api/research-docs/${doc.value.id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      error.value = data.detail ?? "삭제에 실패했습니다.";
      return;
    }
    editing.value = false;
    await router.push("/research");
  } catch {
    error.value = "서버에 연결할 수 없습니다.";
  } finally {
    deleting.value = false;
  }
}

async function refine() {
  if (!doc.value) return;
  const text = instruction.value.trim();
  if (!text) {
    refineError.value = "어떻게 보완할지 입력해 주세요.";
    return;
  }
  refining.value = true;
  refineError.value = "";
  proposal.value = "";
  try {
    const res = await apiFetch(`/api/research-docs/${doc.value.id}/refine`, {
      method: "POST",
      body: JSON.stringify({ instruction: text, body: workingBody.value }),
    });
    const data = await res.json();
    if (!res.ok) {
      refineError.value = data.detail ?? "AI 보완에 실패했습니다.";
      return;
    }
    proposal.value = data.body ?? "";
  } catch {
    refineError.value = "서버에 연결할 수 없습니다.";
  } finally {
    refining.value = false;
  }
}

/** While editing, the proposal goes into the editor; otherwise it is saved right away. */
async function applyProposal() {
  if (!doc.value || !proposal.value) return;
  if (editing.value) {
    draftBody.value = proposal.value;
  } else if (!(await save(doc.value.title, proposal.value))) {
    return;
  }
  proposal.value = "";
  instruction.value = "";
}

function discardProposal() {
  proposal.value = "";
}

function formatDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString("ko-KR", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

onBeforeRouteLeave(() => {
  if (dirty.value || proposal.value) {
    return confirm("저장하지 않은 내용이 있습니다. 이 페이지를 떠날까요?");
  }
  return true;
});

onMounted(load);
</script>

<template>
  <section class="page">
    <RouterLink to="/research" class="back">← 시장조사로</RouterLink>

    <p v-if="loading" class="placeholder">불러오는 중…</p>
    <p v-else-if="!doc" class="error">{{ error }}</p>

    <template v-else>
      <div class="meta">
        <div class="tags">
          <span class="tag">{{ doc.industry }}</span>
          <span v-if="doc.focus" class="focus">{{ doc.focus }}</span>
        </div>
        <span class="updated">수정 {{ formatDateTime(doc.updatedAt) }}</span>
      </div>

      <template v-if="editing">
        <label class="label" for="doc-title">제목</label>
        <input id="doc-title" v-model="draftTitle" type="text" class="input" maxlength="200" :disabled="busy" />
        <label class="label" for="doc-body">본문</label>
        <textarea id="doc-body" v-model="draftBody" class="input textarea" :disabled="busy" />
        <div class="actions">
          <button type="button" class="btn" :disabled="busy || !dirty" @click="saveEdit">
            {{ saving ? "저장 중…" : "저장" }}
          </button>
          <button type="button" class="btn-ghost" :disabled="busy" @click="cancelEdit">취소</button>
        </div>
      </template>

      <template v-else>
        <div class="title-row">
          <h1 class="title">{{ doc.title }}</h1>
          <div class="actions">
            <button type="button" class="btn-ghost" :disabled="busy" @click="startEdit">편집</button>
            <button type="button" class="btn-danger" :disabled="busy" @click="remove">
              {{ deleting ? "삭제 중…" : "삭제" }}
            </button>
          </div>
        </div>
        <p class="body">{{ doc.body }}</p>
      </template>

      <p v-if="error" class="error">{{ error }}</p>

      <section class="refine" aria-labelledby="refine-title">
        <h2 id="refine-title" class="refine-title">AI로 보완하기</h2>
        <p class="refine-help">
          무엇을 고치거나 더할지 적으면 Claude가 문서 전체를 다시 써서 보여 줍니다.
          {{ editing ? "적용하면 편집 중인 본문에 들어갑니다. 저장해야 반영됩니다." : "적용하면 바로 저장됩니다." }}
        </p>

        <div class="chips">
          <button
            v-for="text in SUGGESTIONS"
            :key="text"
            type="button"
            class="chip"
            :disabled="busy"
            @click="instruction = text"
          >
            {{ text }}
          </button>
        </div>

        <form class="refine-form" @submit.prevent="refine">
          <textarea
            v-model="instruction"
            class="input refine-input"
            rows="2"
            maxlength="1000"
            placeholder="예: 반려견 호텔 사장님 인터뷰 결과를 반영해 핵심 문제를 고쳐 줘 — 야간 짖음 민원이 가장 큰 걱정이었음"
            :disabled="busy"
          />
          <button type="submit" class="btn" :disabled="busy || !instruction.trim()">
            <span v-if="refining" class="btn-spin" aria-hidden="true" />
            {{ refining ? "보완 중…" : "보완안 만들기" }}
          </button>
        </form>
        <p v-if="refineError" class="error">{{ refineError }}</p>

        <div v-if="proposal" class="proposal" aria-live="polite">
          <div class="proposal-head">
            <span class="proposal-label">보완안</span>
            <div class="actions">
              <button type="button" class="btn" :disabled="busy" @click="applyProposal">
                {{ saving ? "저장 중…" : "적용" }}
              </button>
              <button type="button" class="btn-ghost" :disabled="busy" @click="discardProposal">버리기</button>
            </div>
          </div>
          <p class="body proposal-body">{{ proposal }}</p>
        </div>
      </section>
    </template>
  </section>
</template>

<style scoped>
.page {
  animation: rise 0.75s ease 0.08s both;
}

.back {
  display: inline-block;
  margin-bottom: 1.1rem;
  color: var(--ink-soft, #2a554c);
  font-weight: 600;
  text-decoration: none;
}

.back:hover {
  color: var(--ink, #14352f);
}

.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 0.75rem;
  margin-bottom: 0.85rem;
}

.tags {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  min-width: 0;
}

.tag {
  font-family: "Fraunces", serif;
  font-size: 0.95rem;
  color: var(--ink, #14352f);
  padding: 0.2rem 0.65rem;
  border-radius: 999px;
  background: rgba(126, 184, 159, 0.22);
}

.focus,
.updated {
  font-size: 0.88rem;
  color: var(--ink-soft, #2a554c);
}

.title-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 1rem;
}

.title {
  font-family: "Fraunces", serif;
  font-size: clamp(1.6rem, 4.5vw, 2.1rem);
  font-weight: 500;
  letter-spacing: -0.02em;
  line-height: 1.2;
  margin: 0;
  color: var(--ink, #14352f);
}

.actions {
  display: flex;
  flex-shrink: 0;
  gap: 0.5rem;
}

.label {
  display: block;
  margin: 0.4rem 0 0.45rem;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--ink-soft, #2a554c);
}

.input {
  width: 100%;
  box-sizing: border-box;
  padding: 0.85rem 1rem;
  font-family: inherit;
  font-size: 1.02rem;
  color: var(--ink, #14352f);
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.85);
  margin-bottom: 0.6rem;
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

.textarea {
  min-height: 28rem;
  line-height: 1.7;
  resize: vertical;
}

.body {
  margin: 0 0 1rem;
  padding: 1.25rem 1.35rem;
  white-space: pre-wrap;
  line-height: 1.7;
  font-size: 1.05rem;
  border-radius: 18px;
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  background: rgba(255, 255, 255, 0.85);
  color: var(--ink, #14352f);
}

.btn,
.btn-ghost,
.btn-danger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  padding: 0.6rem 1rem;
  font-family: inherit;
  font-size: 0.92rem;
  font-weight: 700;
  border-radius: 12px;
  cursor: pointer;
}

.btn {
  color: #fff;
  border: none;
  background: linear-gradient(160deg, var(--accent, #e07a3a), var(--accent-deep, #c45f22));
  box-shadow: 0 8px 18px rgba(196, 95, 34, 0.24);
}

.btn-ghost {
  color: var(--ink, #14352f);
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  background: rgba(255, 255, 255, 0.75);
}

.btn-danger {
  color: #b23a2f;
  border: 1.5px solid rgba(178, 58, 47, 0.25);
  background: rgba(255, 255, 255, 0.75);
}

.btn:disabled,
.btn-ghost:disabled,
.btn-danger:disabled {
  opacity: 0.6;
  cursor: not-allowed;
  box-shadow: none;
}

.btn-spin {
  width: 0.9rem;
  height: 0.9rem;
  border: 2px solid rgba(255, 255, 255, 0.35);
  border-top-color: #fff;
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}

.refine {
  margin-top: 2rem;
  padding: 1.3rem 1.35rem 1.4rem;
  border-radius: 18px;
  border: 1.5px solid rgba(126, 184, 159, 0.5);
  background: rgba(126, 184, 159, 0.08);
}

.refine-title {
  margin: 0 0 0.35rem;
  font-family: "Fraunces", serif;
  font-size: 1.3rem;
  font-weight: 500;
  color: var(--ink, #14352f);
}

.refine-help {
  margin: 0 0 0.9rem;
  font-size: 0.92rem;
  line-height: 1.55;
  color: var(--ink-soft, #2a554c);
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
  margin-bottom: 0.8rem;
}

.chip {
  padding: 0.4rem 0.75rem;
  font-family: inherit;
  font-size: 0.85rem;
  color: var(--ink, #14352f);
  border: 1px solid var(--line, rgba(20, 53, 47, 0.12));
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.85);
  cursor: pointer;
}

.chip:hover:not(:disabled) {
  border-color: var(--mint, #7eb89f);
}

.chip:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.refine-form {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}

.refine-input {
  resize: vertical;
  line-height: 1.55;
}

.proposal {
  margin-top: 1.2rem;
}

.proposal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.6rem;
}

.proposal-label {
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: var(--ink-soft, #2a554c);
}

.proposal-body {
  border-color: rgba(224, 122, 58, 0.45);
  background: #fff;
}

.placeholder {
  margin: 0;
  color: rgba(42, 85, 76, 0.55);
}

.error {
  margin: 0.5rem 0 0;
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

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 520px) {
  .title-row,
  .proposal-head {
    flex-direction: column;
    align-items: stretch;
  }
}
</style>
