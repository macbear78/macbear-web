<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { RouterLink } from "vue-router";
import { apiFetch } from "../api";
import ProjectNotes from "../components/ProjectNotes.vue";

type Reading = { currentA: number; measuredAt: string };

const latest = ref<Reading | null>(null);
const history = ref<Reading[]>([]);
const error = ref("");
let timer = 0;

// Placeholder numbers for the analysis preview. Not real data.
const sampleHourly = [
  0.3, 0.3, 0.2, 0.2, 0.2, 0.3, 0.6, 1.1, 1.4, 1.2, 1.0, 1.1,
  1.5, 1.3, 1.0, 0.9, 1.0, 1.3, 1.8, 2.1, 1.9, 1.4, 0.8, 0.4,
];
const sampleMax = Math.max(...sampleHourly);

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

    <section class="analysis" aria-labelledby="analysis-title">
      <div class="analysis-head">
        <h2 id="analysis-title" class="section-title">전류 분석</h2>
        <span class="sample-badge">예시 화면</span>
      </div>
      <p class="analysis-notice">데이터가 쌓이면 곧 표시될 예정입니다. 아래 숫자는 모두 예시입니다.</p>

      <div class="analysis-body" aria-hidden="true">
        <p class="analysis-range">최근 7일</p>
        <div class="stats">
          <div class="stat"><span>사용량</span><strong>12.4 kWh</strong></div>
          <div class="stat"><span>예상 요금</span><strong>약 1,860원</strong></div>
          <div class="stat"><span>사용 시간</span><strong>31시간 20분</strong></div>
          <div class="stat"><span>대기 시간</span><strong>136시간 40분</strong></div>
        </div>

        <p class="chart-label">시간대별 평균 사용량</p>
        <div class="bars">
          <span
            v-for="(value, hour) in sampleHourly"
            :key="hour"
            class="bar"
            :style="{ height: `${(value / sampleMax) * 100}%` }"
          />
        </div>
        <div class="bar-axis"><span>0시</span><span>6시</span><span>12시</span><span>18시</span><span>24시</span></div>

        <p class="chart-label">이상값</p>
        <ul class="anomalies">
          <li><span>16.8A</span><span>평소보다 크게 높음 · 12/18 19:42</span></li>
        </ul>
      </div>
      <p class="analysis-foot">요금은 220V, kWh당 150원으로 가정해 계산합니다.</p>
    </section>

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

    <section class="devices" aria-labelledby="devices-title">
      <h2 id="devices-title" class="section-title">준비 중인 기기</h2>
      <article class="device">
        <div class="device-head">
          <span class="device-icon light" aria-hidden="true" />
          <strong class="device-name">맥조명체크기</strong>
          <span class="status">준비 중</span>
        </div>
        <p class="device-desc">
          집 조명이 켜져 있는지 꺼져 있는지 확인하고, 깜빡 켜 두고 나왔으면 밖에서도 바로 끌 수 있게 한다.
        </p>
        <ul class="device-steps">
          <li>조명 켜짐/꺼짐 상태 확인</li>
          <li>켜져 있으면 원격으로 끄기</li>
        </ul>
      </article>
      <article class="device">
        <div class="device-head">
          <span class="device-icon plug" aria-hidden="true" />
          <strong class="device-name">맥콘센트</strong>
          <span class="status">준비 중</span>
        </div>
        <p class="device-desc">
          아무도 안 보는데 TV가 켜져 있으면 콘센트 전원을 끊어서 쓸데없이 새는 전기를 줄인다.
        </p>
        <ul class="device-steps">
          <li>TV 켜짐 여부 확인</li>
          <li>안 볼 때 콘센트 전원 차단으로 전기 낭비 줄이기</li>
        </ul>
      </article>
    </section>

    <ProjectNotes project="billsaver" :tags="['전체', '맥조명체크기', '맥콘센트', '전류 측정']" />

    <RouterLink to="/" class="back">홈으로</RouterLink>
  </section>
</template>

<style scoped>
.analysis {
  margin: 0 0 1.25rem;
  padding: 1.1rem 1.3rem 1rem;
  border-radius: 18px;
  border: 1.5px dashed rgba(20, 53, 47, 0.22);
  background: rgba(255, 255, 255, 0.6);
}

.analysis-head {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}

.analysis-head .section-title {
  margin: 0;
}

.sample-badge {
  margin-left: auto;
  padding: 0.15rem 0.6rem;
  font-size: 0.78rem;
  font-weight: 700;
  border-radius: 999px;
  color: var(--accent-deep, #c45f22);
  background: rgba(224, 122, 58, 0.12);
}

.analysis-notice {
  margin: 0.5rem 0 0.9rem;
  font-weight: 700;
  color: var(--accent-deep, #c45f22);
}

.analysis-body {
  opacity: 0.5;
  filter: grayscale(0.6);
  user-select: none;
}

.analysis-range,
.chart-label {
  margin: 0 0 0.45rem;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: var(--ink-soft, #2a554c);
}

.stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0.5rem;
  margin-bottom: 1rem;
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  padding: 0.65rem 0.7rem;
  border-radius: 12px;
  background: rgba(232, 244, 238, 0.8);
}

.stat span {
  font-size: 0.78rem;
  color: var(--ink-soft, #2a554c);
}

.stat strong {
  font-size: 1rem;
  color: var(--ink, #14352f);
}

.bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 80px;
}

.bar {
  flex: 1;
  min-height: 3px;
  border-radius: 3px 3px 0 0;
  background: var(--mint, #7eb89f);
}

.bar-axis {
  display: flex;
  justify-content: space-between;
  margin: 0.25rem 0 1rem;
  font-size: 0.72rem;
  color: var(--ink-soft, #2a554c);
}

.anomalies {
  list-style: none;
  margin: 0;
  padding: 0;
}

.anomalies li {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  font-size: 0.92rem;
  color: var(--ink, #14352f);
}

.analysis-foot {
  margin: 0.8rem 0 0;
  font-size: 0.8rem;
  color: var(--ink-soft, #2a554c);
}

.devices {
  margin: 1.75rem 0 0;
}

.section-title {
  margin: 0 0 0.75rem;
  font-family: "Fraunces", serif;
  font-size: 1.3rem;
  font-weight: 500;
  color: var(--ink, #14352f);
}

.device {
  margin-bottom: 0.75rem;
  padding: 1rem 1.15rem;
  border-radius: 16px;
  border: 1.5px dashed rgba(224, 122, 58, 0.45);
  background: rgba(255, 255, 255, 0.75);
}

.device-head {
  display: flex;
  align-items: center;
  gap: 0.55rem;
}

.device-icon {
  width: 1.9rem;
  height: 1.9rem;
  flex-shrink: 0;
  border-radius: 50%;
  background: rgba(126, 184, 159, 0.25);
  position: relative;
}

/* Bulb: a warm dot. Plug: two prongs. */
.device-icon.light::after {
  content: "";
  position: absolute;
  inset: 0.5rem;
  border-radius: 50%;
  background: #f2b33d;
  box-shadow: 0 0 8px rgba(242, 179, 61, 0.8);
}

.device-icon.plug::before,
.device-icon.plug::after {
  content: "";
  position: absolute;
  top: 0.55rem;
  width: 0.2rem;
  height: 0.8rem;
  border-radius: 2px;
  background: var(--ink, #14352f);
}

.device-icon.plug::before {
  left: 0.6rem;
}

.device-icon.plug::after {
  right: 0.6rem;
}

.device-name {
  font-size: 1.05rem;
  color: var(--ink, #14352f);
}

.status {
  margin-left: auto;
  padding: 0.15rem 0.6rem;
  font-size: 0.78rem;
  font-weight: 700;
  border-radius: 999px;
  color: var(--accent-deep, #c45f22);
  background: rgba(224, 122, 58, 0.12);
}

.device-desc {
  margin: 0.6rem 0 0.4rem;
  line-height: 1.6;
  color: var(--ink, #14352f);
}

.device-steps {
  margin: 0;
  padding-left: 1.1rem;
  font-size: 0.92rem;
  line-height: 1.6;
  color: var(--ink-soft, #2a554c);
}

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

  .stats {
    grid-template-columns: repeat(2, 1fr);
  }
}
</style>
