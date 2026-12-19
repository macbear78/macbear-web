<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { apiFetch } from "../api";

type Note = {
  id: number;
  tag: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
};

const props = defineProps<{
  /** Key the memos are stored under, e.g. "billsaver". */
  project: string;
  /** Categories offered when writing a memo; the first is the default. */
  tags?: string[];
}>();

const notes = ref<Note[]>([]);
const loading = ref(true);
const error = ref("");

const draft = ref("");
const draftTag = ref(props.tags?.[0] ?? "");
const saving = ref(false);

const editingId = ref<number | null>(null);
const editBody = ref("");
const editTag = ref("");

const filter = ref("");
const visible = computed(() => (filter.value ? notes.value.filter((n) => n.tag === filter.value) : notes.value));
const usedTags = computed(() => [...new Set(notes.value.map((n) => n.tag).filter((t): t is string => !!t))]);

const dateFormat = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : dateFormat.format(date);
}

async function request(url: string, init?: RequestInit) {
  const res = await apiFetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail ?? "요청에 실패했습니다.");
  return data;
}

async function load() {
  loading.value = true;
  error.value = "";
  try {
    const data = await request(`/api/project-notes?project=${encodeURIComponent(props.project)}`);
    notes.value = data.items ?? [];
  } catch (err) {
    error.value = err instanceof TypeError ? "서버에 연결할 수 없습니다." : (err as Error).message;
  } finally {
    loading.value = false;
  }
}

async function add() {
  if (!draft.value.trim()) return;
  saving.value = true;
  error.value = "";
  try {
    const note = await request("/api/project-notes", {
      method: "POST",
      body: JSON.stringify({ project: props.project, tag: draftTag.value, body: draft.value }),
    });
    notes.value = [note, ...notes.value];
    draft.value = "";
  } catch (err) {
    error.value = err instanceof TypeError ? "서버에 연결할 수 없습니다." : (err as Error).message;
  } finally {
    saving.value = false;
  }
}

function startEdit(note: Note) {
  editingId.value = note.id;
  editBody.value = note.body;
  editTag.value = note.tag ?? "";
}

async function saveEdit(note: Note) {
  saving.value = true;
  error.value = "";
  try {
    const updated = await request(`/api/project-notes/${note.id}`, {
      method: "PUT",
      body: JSON.stringify({ tag: editTag.value, body: editBody.value }),
    });
    notes.value = notes.value.map((n) => (n.id === note.id ? updated : n));
    editingId.value = null;
  } catch (err) {
    error.value = err instanceof TypeError ? "서버에 연결할 수 없습니다." : (err as Error).message;
  } finally {
    saving.value = false;
  }
}

async function remove(note: Note) {
  if (!confirm("이 메모를 삭제할까요?")) return;
  error.value = "";
  try {
    await request(`/api/project-notes/${note.id}`, { method: "DELETE" });
    notes.value = notes.value.filter((n) => n.id !== note.id);
  } catch (err) {
    error.value = err instanceof TypeError ? "서버에 연결할 수 없습니다." : (err as Error).message;
  }
}

onMounted(load);
</script>

<template>
  <section class="notes" aria-labelledby="notes-title">
    <h2 id="notes-title" class="notes-title">프로젝트 메모</h2>
    <p class="notes-help">아이디어, 진행 상황, 할 일을 적어 두세요. 최신 메모가 위에 옵니다.</p>

    <form class="compose" @submit.prevent="add">
      <div v-if="tags?.length" class="tag-pick" role="radiogroup" aria-label="분류">
        <button
          v-for="tag in tags"
          :key="tag"
          type="button"
          class="tag-btn"
          role="radio"
          :aria-checked="draftTag === tag"
          :class="{ on: draftTag === tag }"
          @click="draftTag = tag"
        >
          {{ tag }}
        </button>
      </div>
      <textarea
        v-model="draft"
        class="input"
        rows="3"
        maxlength="10000"
        placeholder="예: 맥콘센트 — TV 대기전력 측정해 보고 차단 기준(W) 정하기"
        :disabled="saving"
        @keydown.ctrl.enter.prevent="add"
        @keydown.meta.enter.prevent="add"
      />
      <button type="submit" class="btn" :disabled="saving || !draft.trim()">{{ saving ? "저장 중…" : "메모 추가" }}</button>
    </form>

    <p v-if="error" class="error">{{ error }}</p>

    <div v-if="usedTags.length > 1" class="filter">
      <button type="button" class="filter-btn" :class="{ on: !filter }" @click="filter = ''">전체 {{ notes.length }}</button>
      <button
        v-for="tag in usedTags"
        :key="tag"
        type="button"
        class="filter-btn"
        :class="{ on: filter === tag }"
        @click="filter = tag"
      >
        {{ tag }} {{ notes.filter((n) => n.tag === tag).length }}
      </button>
    </div>

    <p v-if="loading" class="muted">불러오는 중…</p>
    <p v-else-if="!notes.length && !error" class="muted">아직 메모가 없습니다.</p>
    <ul v-else class="note-list">
      <li v-for="note in visible" :key="note.id" class="note">
        <template v-if="editingId === note.id">
          <div v-if="tags?.length" class="tag-pick">
            <button
              v-for="tag in tags"
              :key="tag"
              type="button"
              class="tag-btn"
              :class="{ on: editTag === tag }"
              @click="editTag = tag"
            >
              {{ tag }}
            </button>
          </div>
          <textarea v-model="editBody" class="input" rows="4" maxlength="10000" :disabled="saving" />
          <div class="note-actions">
            <button type="button" class="link" :disabled="saving || !editBody.trim()" @click="saveEdit(note)">저장</button>
            <button type="button" class="link" :disabled="saving" @click="editingId = null">취소</button>
          </div>
        </template>
        <template v-else>
          <div class="note-head">
            <span v-if="note.tag" class="chip">{{ note.tag }}</span>
            <span class="muted small">
              {{ formatDate(note.createdAt) }}
              <template v-if="note.updatedAt !== note.createdAt"> · 수정됨</template>
            </span>
          </div>
          <p class="note-body">{{ note.body }}</p>
          <div class="note-actions">
            <button type="button" class="link" @click="startEdit(note)">수정</button>
            <button type="button" class="link danger" @click="remove(note)">삭제</button>
          </div>
        </template>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.notes {
  margin: 1.75rem 0 1.5rem;
  padding: 1.2rem 1.25rem 1.3rem;
  border-radius: 18px;
  border: 1.5px solid var(--line);
  background: rgba(255, 255, 255, 0.8);
}

.notes-title {
  margin: 0 0 0.3rem;
  font-family: "Fraunces", serif;
  font-size: 1.3rem;
  font-weight: 500;
  color: var(--ink);
}

.notes-help {
  margin: 0 0 0.9rem;
  font-size: 0.92rem;
  color: var(--ink-soft);
}

.compose {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.55rem;
}

.tag-pick,
.filter {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.filter {
  margin: 1.1rem 0 0.2rem;
}

.tag-btn,
.filter-btn {
  padding: 0.35rem 0.75rem;
  font: inherit;
  font-size: 0.86rem;
  color: var(--ink-soft);
  border: 1px solid var(--line);
  border-radius: 999px;
  background: #fff;
  cursor: pointer;
}

.tag-btn.on,
.filter-btn.on {
  color: #fff;
  border-color: var(--ink);
  background: var(--ink);
}

.input {
  width: 100%;
  padding: 0.75rem 0.85rem;
  font: inherit;
  font-size: 1rem;
  line-height: 1.55;
  color: var(--ink);
  border: 1.5px solid var(--line);
  border-radius: 12px;
  background: #fff;
  resize: vertical;
}

.input:focus {
  outline: none;
  border-color: var(--mint);
  box-shadow: 0 0 0 4px rgba(126, 184, 159, 0.22);
}

.btn {
  padding: 0.6rem 1.05rem;
  font: inherit;
  font-weight: 700;
  font-size: 0.92rem;
  color: #fff;
  border: none;
  border-radius: 12px;
  cursor: pointer;
  background: linear-gradient(160deg, var(--accent), var(--accent-deep));
}

.btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.note-list {
  list-style: none;
  margin: 0.9rem 0 0;
  padding: 0;
}

.note {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  padding: 0.85rem 0;
  border-top: 1px solid var(--line);
}

.note-head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.chip {
  padding: 0.12rem 0.55rem;
  font-size: 0.8rem;
  font-weight: 600;
  border-radius: 999px;
  background: rgba(126, 184, 159, 0.22);
  color: var(--ink);
}

.note-body {
  margin: 0;
  white-space: pre-wrap;
  line-height: 1.6;
  color: var(--ink);
}

.note-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.9rem;
}

.link {
  padding: 0;
  font: inherit;
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--ink-soft);
  border: none;
  background: none;
  text-decoration: underline;
  cursor: pointer;
}

.link.danger {
  color: #b23a2f;
}

.link:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.muted {
  margin: 0.75rem 0 0;
  color: var(--ink-soft);
}

.small {
  margin: 0;
  font-size: 0.82rem;
}

.error {
  margin: 0.6rem 0 0;
  color: #b23a2f;
}
</style>
