<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { RouterLink } from "vue-router";
import { apiFetch } from "../api";

type Reading = { currentA: number; measuredAt: string };

const latest = ref<Reading | null>(null);
const history = ref<Reading[]>([]);
const error = ref("");
let timer = 0;

function formatAmps(value: number) {
  const text = value.toFixed(3).replace(/\.?0+$/, "");
  return `${text}A`;
}

function formatTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

async function loadCurrent() {
  try {
    const res = await apiFetch("/api/iot/current");
    const data = await res.json();
    if (!res.ok) {
      error.value = "전류를 불러오지 못했습니다.";
      return;
    }
    error.value = "";
    latest.value = data.latest ?? null;
    history.value = Array.isArray(data.history) ? data.history : [];
  } catch {
    error.value = "전류를 불러오지 못했습니다.";
  }
}

onMounted(() => {
  void loadCurrent();
  timer = window.setInterval(() => void loadCurrent(), 15000);
});

onUnmounted(() => {
  window.clearInterval(timer);
});
</script>

<template>
  <section class="page">
    <p class="eyebrow">Macbear</p>
    <h1 class="title">빌세이버</h1>
    <p class="lede">전기요금을 덜 내는 쪽부터 시작한다.</p>

    <div class="meter" aria-live="polite">
      <p class="meter-label">지금 전류</p>
      <p v-if="error" class="meter-error">{{ error }}</p>
      <p v-else-if="latest" class="meter-value">{{ formatAmps(latest.currentA) }}</p>
      <p v-else class="meter-empty">아직 측정값이 없습니다.</p>
      <p v-if="latest && !error" class="meter-time">측정 {{ formatTime(latest.measuredAt) }}</p>
      <ul v-if="history.length && !error" class="history">
        <li v-for="(row, index) in history" :key="`${row.measuredAt}-${index}`">
          <span>{{ formatAmps(row.currentA) }}</span>
          <span>{{ formatTime(row.measuredAt) }}</span>
        </li>
      </ul>
    </div>

    <div class="note">
      <p>
        가정과 작은 사업장에서 전력이 어디로 새는지 보이게 하고, 안 쓸 때는 덜 쓰게 만든다.
        지구를 덜 덥히는 일도, 생활비를 남기는 일도 여기서 시작한다.
      </p>
    </div>

    <div class="points">
      <div class="point">
        <span class="num">01</span>
        <strong>요금</strong>
        <span>어디에 쓰이는지 보이게</span>
      </div>
      <div class="point">
        <span class="num">02</span>
        <strong>대기전력</strong>
        <span>안 쓸 때 덜 새게</span>
      </div>
      <div class="point">
        <span class="num">03</span>
        <strong>관리</strong>
        <span>멀리서도 끄고 켜게</span>
      </div>
    </div>

    <RouterLink to="/" class="back">홈으로</RouterLink>
  </section>
</template>

<style scoped>
.page {
  animation: rise 0.7s ease both;
}

.eyebrow {
  margin: 0 0 0.55rem;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ink-soft, #2a554c);
}

.title {
  font-family: "Fraunces", serif;
  font-size: clamp(2rem, 6vw, 2.6rem);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.15;
  margin: 0 0 0.7rem;
  color: var(--ink, #14352f);
}

.lede {
  margin: 0 0 1.4rem;
  font-size: 1.15rem;
  font-weight: 700;
  color: var(--accent-deep, #c45f22);
}

.meter {
  margin: 0 0 1.25rem;
  padding: 1.15rem 1.3rem 1rem;
  border-radius: 18px;
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  background: rgba(255, 255, 255, 0.72);
}

.meter-label {
  margin: 0 0 0.35rem;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--ink-soft, #2a554c);
}

.meter-value {
  margin: 0;
  font-family: "Fraunces", serif;
  font-size: clamp(2.4rem, 7vw, 3.2rem);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.1;
  color: var(--ink, #14352f);
}

.meter-empty,
.meter-error,
.meter-time {
  margin: 0.35rem 0 0;
  color: var(--ink-soft, #2a554c);
}

.meter-error {
  color: var(--accent-deep, #c45f22);
  font-weight: 700;
}

.history {
  list-style: none;
  margin: 0.9rem 0 0;
  padding: 0.75rem 0 0;
  border-top: 1px solid rgba(20, 53, 47, 0.1);
}

.history li {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.28rem 0;
  font-size: 0.92rem;
  color: var(--ink, #14352f);
}

.history li span:last-child {
  color: var(--ink-soft, #2a554c);
}

.note {
  margin: 0 0 1.25rem;
  padding: 1.25rem 1.3rem;
  border-radius: 18px;
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  background: linear-gradient(165deg, rgba(255, 255, 255, 0.92), rgba(232, 244, 238, 0.75));
  box-shadow: var(--shadow, 0 18px 40px rgba(20, 53, 47, 0.08));
}

.note p {
  margin: 0;
  font-size: 1.05rem;
  line-height: 1.75;
  color: var(--ink, #14352f);
}

.points {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.65rem;
  margin: 0 0 1.5rem;
}

.point {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  padding: 0.9rem 0.85rem;
  border-radius: 14px;
  border: 1.5px solid rgba(126, 184, 159, 0.35);
  background: rgba(255, 255, 255, 0.55);
}

.num {
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--mint, #7eb89f);
}

.point strong {
  font-family: "Fraunces", serif;
  font-size: 1.1rem;
  font-weight: 600;
  color: var(--ink, #14352f);
}

.point span:last-child {
  font-size: 0.85rem;
  line-height: 1.35;
  color: var(--ink-soft, #2a554c);
}

.back {
  display: inline-block;
  font-weight: 700;
  color: var(--ink-soft, #2a554c);
  text-decoration: none;
  border-bottom: 2px solid transparent;
}

.back:hover {
  color: var(--ink, #14352f);
  border-bottom-color: var(--accent, #e07a3a);
}

@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (max-width: 520px) {
  .points {
    grid-template-columns: 1fr;
  }
}
</style>
