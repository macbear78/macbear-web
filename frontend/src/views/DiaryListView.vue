<script setup lang="ts">
import { onMounted, ref } from "vue";
import { RouterLink } from "vue-router";
import { apiFetch } from "../api";

type DiaryItem = {
  id: number;
  entryDate: string;
  title: string;
  body: string;
};

const items = ref<DiaryItem[]>([]);
const loading = ref(true);
const error = ref("");

async function load() {
  loading.value = true;
  error.value = "";
  try {
    const res = await apiFetch("/api/diaries");
    const data = await res.json();
    if (!res.ok) {
      error.value = data.detail ?? "일기 목록을 불러오지 못했습니다.";
      return;
    }
    items.value = data.items ?? [];
  } catch {
    error.value = "서버에 연결할 수 없습니다.";
  } finally {
    loading.value = false;
  }
}

function preview(body: string) {
  const text = body.replace(/\s+/g, " ").trim();
  return text.length > 90 ? `${text.slice(0, 90)}…` : text;
}

onMounted(load);
</script>

<template>
  <section class="page">
    <div class="head">
      <div>
        <h1 class="title">일기</h1>
        <p class="lede">매일 쓴 기록을 게시판처럼 모으고 다시 읽습니다.</p>
      </div>
      <RouterLink to="/diary/new" class="btn">새 일기</RouterLink>
    </div>

    <p v-if="loading" class="placeholder">목록을 불러오는 중…</p>
    <p v-else-if="error" class="error">{{ error }}</p>
    <p v-else-if="!items.length" class="placeholder">아직 일기가 없습니다. 오늘 한 줄부터 적어 보세요.</p>

    <ul v-else class="list">
      <li v-for="item in items" :key="item.id">
        <RouterLink :to="`/diary/${item.id}`" class="card">
          <span class="date">{{ item.entryDate }}</span>
          <strong class="card-title">{{ item.title }}</strong>
          <span class="card-body">{{ preview(item.body) }}</span>
        </RouterLink>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.page {
  animation: rise 0.75s ease 0.08s both;
}

.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 1.5rem;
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
  margin: 0;
  font-size: 1.05rem;
  line-height: 1.5;
  color: var(--ink-soft, #2a554c);
}

.btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  padding: 0.75rem 1.15rem;
  font-weight: 700;
  color: #fff;
  text-decoration: none;
  border-radius: 14px;
  background: linear-gradient(160deg, var(--accent, #e07a3a), var(--accent-deep, #c45f22));
  box-shadow: 0 10px 22px rgba(196, 95, 34, 0.28);
}

.list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.75rem;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  padding: 1.1rem 1.25rem;
  text-decoration: none;
  color: inherit;
  border-radius: 16px;
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  background: rgba(255, 255, 255, 0.78);
  transition:
    transform 0.15s ease,
    border-color 0.2s ease;
}

.card:hover {
  transform: translateY(-1px);
  border-color: rgba(126, 184, 159, 0.55);
}

.date {
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--ink-soft, #2a554c);
}

.card-title {
  font-family: "Fraunces", serif;
  font-size: 1.2rem;
  font-weight: 500;
  color: var(--ink, #14352f);
}

.card-body {
  font-size: 0.95rem;
  line-height: 1.45;
  color: var(--ink-soft, #2a554c);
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

@media (max-width: 520px) {
  .head {
    flex-direction: column;
  }

  .btn {
    width: 100%;
    justify-content: center;
  }
}
</style>
