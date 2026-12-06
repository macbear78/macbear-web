<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { apiFetch } from "../api";

const route = useRoute();
const router = useRouter();

const isEdit = computed(() => route.name === "diary-edit");
const id = computed(() => Number(route.params.id));

const entryDate = ref(today());
const title = ref("");
const body = ref("");
const loading = ref(false);
const saving = ref(false);
const error = ref("");

function today() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

async function load() {
  if (!isEdit.value) return;
  loading.value = true;
  error.value = "";
  try {
    const res = await apiFetch(`/api/diaries/${id.value}`);
    const data = await res.json();
    if (!res.ok) {
      error.value = data.detail ?? "일기를 불러오지 못했습니다.";
      return;
    }
    entryDate.value = data.entryDate ?? today();
    title.value = data.title ?? "";
    body.value = data.body ?? "";
  } catch {
    error.value = "서버에 연결할 수 없습니다.";
  } finally {
    loading.value = false;
  }
}

async function save() {
  saving.value = true;
  error.value = "";
  try {
    const res = await apiFetch(isEdit.value ? `/api/diaries/${id.value}` : "/api/diaries", {
      method: isEdit.value ? "PUT" : "POST",
      body: JSON.stringify({
        entryDate: entryDate.value,
        title: title.value,
        body: body.value,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      error.value = data.detail ?? "저장에 실패했습니다.";
      return;
    }
    await router.push(`/diary/${data.id}`);
  } catch {
    error.value = "서버에 연결할 수 없습니다.";
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <section class="page">
    <h1 class="title">{{ isEdit ? "일기 수정" : "새 일기" }}</h1>
    <p class="lede">날짜·제목·본문을 적어 두고 나중에 다시 고칠 수 있습니다.</p>

    <p v-if="loading" class="placeholder">불러오는 중…</p>

    <form v-else class="form" @submit.prevent="save">
      <label class="label" for="entry-date">날짜</label>
      <input
        id="entry-date"
        v-model="entryDate"
        type="date"
        class="input"
        :disabled="saving"
        required
      />

      <label class="label" for="entry-title">제목</label>
      <input
        id="entry-title"
        v-model="title"
        type="text"
        class="input"
        placeholder="오늘의 한 줄"
        maxlength="200"
        :disabled="saving"
        required
      />

      <label class="label" for="entry-body">본문</label>
      <textarea
        id="entry-body"
        v-model="body"
        class="textarea"
        rows="12"
        placeholder="오늘 한 일, 생각, 다음에 할 일을 자유롭게 적으세요."
        :disabled="saving"
        required
      />

      <p v-if="error" class="error">{{ error }}</p>

      <div class="actions">
        <button type="submit" class="btn" :disabled="saving">
          {{ saving ? "저장 중…" : "저장" }}
        </button>
        <button type="button" class="btn-ghost" :disabled="saving" @click="router.back()">
          취소
        </button>
      </div>
    </form>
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
  margin: 0 0 0.45rem;
  color: var(--ink, #14352f);
}

.lede {
  margin: 0 0 1.5rem;
  font-size: 1.05rem;
  line-height: 1.5;
  color: var(--ink-soft, #2a554c);
}

.form {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.label {
  margin-top: 0.35rem;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--ink-soft, #2a554c);
}

.input,
.textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 0.85rem 1rem;
  font-family: inherit;
  font-size: 1.05rem;
  color: var(--ink, #14352f);
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.78);
}

.textarea {
  resize: vertical;
  line-height: 1.6;
  min-height: 16rem;
}

.input:focus,
.textarea:focus {
  outline: none;
  border-color: var(--mint, #7eb89f);
  background: #fff;
  box-shadow: 0 0 0 4px rgba(126, 184, 159, 0.22);
}

.actions {
  display: flex;
  gap: 0.65rem;
  margin-top: 0.75rem;
}

.btn,
.btn-ghost {
  padding: 0.85rem 1.25rem;
  font-family: inherit;
  font-size: 1rem;
  font-weight: 700;
  border-radius: 14px;
  cursor: pointer;
}

.btn {
  color: #fff;
  border: none;
  background: linear-gradient(160deg, var(--accent, #e07a3a), var(--accent-deep, #c45f22));
  box-shadow: 0 10px 22px rgba(196, 95, 34, 0.28);
}

.btn-ghost {
  color: var(--ink-soft, #2a554c);
  background: transparent;
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
}

.btn:disabled,
.btn-ghost:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}

.placeholder,
.error {
  margin: 0;
  line-height: 1.5;
}

.placeholder {
  color: rgba(42, 85, 76, 0.55);
}

.error {
  color: #b23a2f;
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
</style>
