<script setup lang="ts">
import { onMounted, ref } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import { apiFetch } from "../api";

type DiaryItem = {
  id: number;
  entryDate: string;
  title: string;
  body: string;
  updatedAt?: string;
};

const route = useRoute();
const router = useRouter();

const item = ref<DiaryItem | null>(null);
const loading = ref(true);
const error = ref("");
const deleting = ref(false);

async function load() {
  loading.value = true;
  error.value = "";
  try {
    const res = await apiFetch(`/api/diaries/${route.params.id}`);
    const data = await res.json();
    if (!res.ok) {
      error.value = data.detail ?? "일기를 불러오지 못했습니다.";
      item.value = null;
      return;
    }
    item.value = data;
  } catch {
    error.value = "서버에 연결할 수 없습니다.";
  } finally {
    loading.value = false;
  }
}

async function remove() {
  if (!item.value) return;
  if (!confirm("이 일기를 삭제할까요?")) return;

  deleting.value = true;
  error.value = "";
  try {
    const res = await apiFetch(`/api/diaries/${item.value.id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      error.value = data.detail ?? "삭제에 실패했습니다.";
      return;
    }
    await router.push("/diary");
  } catch {
    error.value = "서버에 연결할 수 없습니다.";
  } finally {
    deleting.value = false;
  }
}

onMounted(load);
</script>

<template>
  <section class="page">
    <p v-if="loading" class="placeholder">불러오는 중…</p>
    <template v-else-if="item">
      <div class="meta">
        <span class="date">{{ item.entryDate }}</span>
        <div class="actions">
          <RouterLink :to="`/diary/${item.id}/edit`" class="btn-ghost">수정</RouterLink>
          <button type="button" class="btn-danger" :disabled="deleting" @click="remove">
            {{ deleting ? "삭제 중…" : "삭제" }}
          </button>
        </div>
      </div>
      <h1 class="title">{{ item.title }}</h1>
      <p class="body">{{ item.body }}</p>
      <RouterLink to="/diary" class="back">← 목록으로</RouterLink>
    </template>
    <p v-else-if="error" class="error">{{ error }}</p>
    <p v-if="item && error" class="error">{{ error }}</p>
  </section>
</template>

<style scoped>
.page {
  animation: rise 0.75s ease 0.08s both;
}

.meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.75rem;
}

.date {
  font-size: 0.85rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--ink-soft, #2a554c);
}

.actions {
  display: flex;
  gap: 0.5rem;
}

.btn-ghost,
.btn-danger {
  padding: 0.5rem 0.9rem;
  font-family: inherit;
  font-size: 0.9rem;
  font-weight: 700;
  border-radius: 12px;
  cursor: pointer;
  text-decoration: none;
}

.btn-ghost {
  color: var(--ink, #14352f);
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  background: rgba(255, 255, 255, 0.7);
}

.btn-danger {
  color: #b23a2f;
  border: 1.5px solid rgba(178, 58, 47, 0.25);
  background: rgba(255, 255, 255, 0.7);
}

.btn-danger:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.title {
  font-family: "Fraunces", serif;
  font-size: clamp(1.7rem, 4.5vw, 2.2rem);
  font-weight: 500;
  letter-spacing: -0.02em;
  margin: 0 0 1.1rem;
  color: var(--ink, #14352f);
}

.body {
  margin: 0 0 1.5rem;
  padding: 1.25rem 1.35rem;
  white-space: pre-wrap;
  line-height: 1.7;
  font-size: 1.05rem;
  border-radius: 18px;
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  background: rgba(255, 255, 255, 0.78);
  color: var(--ink, #14352f);
}

.back {
  color: var(--ink-soft, #2a554c);
  font-weight: 600;
  text-decoration: none;
}

.back:hover {
  color: var(--ink, #14352f);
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
  margin-top: 0.75rem;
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
