<script setup lang="ts">
import { RouterLink } from "vue-router";
</script>

<template>
  <section class="home">
    <p class="eyebrow">Macbear Intelligent IoT Lab</p>
    <h1 class="title">
      남은 생을,<br />
      센서와 회로에 걸다.
    </h1>
    <p class="slogan">생활비를 벌고, 지구를 덜 덥히자.</p>

    <div class="manifesto">
      <p>
        직장은 지금의 발판이다. 나이는 핑계가 아니라, 더 이상 미루지 말라는 신호다.
        언젠가 오피스텔에 <strong>맥베어 지능형 IoT 연구소</strong>를 세운다.
      </p>
      <p>
        사물인터넷이 더딘 이유는 기술이 없어서가 아니다.
        <em>수익성, 관리, 센서 배터리</em> — 이 세 가지가 사람을 지치게 하기 때문이다.
        내가 가진 PCB·웹·IoT로 그 벽을 낮춘다.
      </p>
      <p class="closer">
        흔들릴 때마다 여기로 돌아와라.<br />
        작은 사업장과 일상의 에너지부터, 세상은 바뀐다.
      </p>
    </div>

    <div class="pillars" aria-label="다짐 세 가지">
      <div class="pillar">
        <span class="pillar-num">01</span>
        <strong>수익</strong>
        <span>팔릴 만큼 단순하게</span>
      </div>
      <div class="pillar">
        <span class="pillar-num">02</span>
        <strong>관리</strong>
        <span>홈페이지로 끝까지</span>
      </div>
      <div class="pillar">
        <span class="pillar-num">03</span>
        <strong>배터리</strong>
        <span>충전 걱정 없이</span>
      </div>
    </div>

    <h2 class="tools-heading">오늘의 준비</h2>
    <div class="tools">
      <RouterLink to="/diary" class="tool">
        <span class="tool-label">도구 01</span>
        <strong class="tool-title">일기</strong>
        <span class="tool-desc">흔들린 날도, 전진한 날도 기록한다.</span>
      </RouterLink>

      <RouterLink to="/research" class="tool">
        <span class="tool-label">도구 02</span>
        <strong class="tool-title">시장조사 초안</strong>
        <span class="tool-desc">소규모 사업장 IoT, 어디에 팔지 먼저 본다.</span>
      </RouterLink>

      <RouterLink to="/translate" class="tool">
        <span class="tool-label">도구 03</span>
        <strong class="tool-title">영어 단어 해석</strong>
        <span class="tool-desc">기술 문서의 단어를 붙잡고 앞으로 간다.</span>
      </RouterLink>

      <RouterLink to="/billsaver" class="tool">
        <span class="tool-label">도구 04</span>
        <strong class="tool-title">빌세이버</strong>
        <span class="tool-desc">전기요금을 줄이는 쪽을 먼저 둔다.</span>
      </RouterLink>

      <RouterLink to="/stock-trading" class="tool">
        <strong class="tool-title">주식매매</strong>
      </RouterLink>
    </div>
  </section>
</template>

<style scoped>
.home {
  animation: rise 0.75s ease 0.08s both;
}

.eyebrow {
  margin: 0 0 0.65rem;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--ink-soft, #2a554c);
}

.title {
  font-family: "Fraunces", serif;
  font-size: clamp(2rem, 6.5vw, 2.85rem);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.15;
  margin: 0 0 0.85rem;
  color: var(--ink, #14352f);
}

.slogan {
  margin: 0 0 1.75rem;
  font-size: clamp(1.15rem, 3vw, 1.35rem);
  font-weight: 700;
  line-height: 1.4;
  color: var(--accent-deep, #c45f22);
}

.manifesto {
  margin: 0 0 1.5rem;
  padding: 1.35rem 1.4rem 1.45rem;
  border-radius: 18px;
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  background:
    linear-gradient(165deg, rgba(255, 255, 255, 0.92), rgba(232, 244, 238, 0.75));
  box-shadow: var(--shadow, 0 18px 40px rgba(20, 53, 47, 0.08));
  animation: softIn 0.8s ease 0.15s both;
}

.manifesto p {
  margin: 0 0 0.95rem;
  font-size: 1.05rem;
  line-height: 1.75;
  color: var(--ink, #14352f);
}

.manifesto p:last-child {
  margin-bottom: 0;
}

.manifesto strong {
  font-weight: 700;
}

.manifesto em {
  font-style: normal;
  font-weight: 700;
  color: var(--accent-deep, #c45f22);
}

.closer {
  font-family: "Fraunces", serif;
  font-size: 1.15rem !important;
  font-weight: 500;
  letter-spacing: -0.01em;
  color: var(--ink-soft, #2a554c) !important;
}

.pillars {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.65rem;
  margin: 0 0 2.25rem;
}

.pillar {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  padding: 0.9rem 0.85rem;
  border-radius: 14px;
  border: 1.5px solid rgba(126, 184, 159, 0.35);
  background: rgba(255, 255, 255, 0.55);
}

.pillar-num {
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--mint, #7eb89f);
}

.pillar strong {
  font-family: "Fraunces", serif;
  font-size: 1.1rem;
  font-weight: 600;
  color: var(--ink, #14352f);
}

.pillar span:last-child {
  font-size: 0.85rem;
  line-height: 1.35;
  color: var(--ink-soft, #2a554c);
}

.tools-heading {
  margin: 0 0 0.85rem;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ink-soft, #2a554c);
}

.tools {
  display: grid;
  gap: 0.9rem;
}

.tool {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  padding: 1.25rem 1.35rem;
  text-decoration: none;
  color: inherit;
  border-radius: 18px;
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: blur(10px);
  box-shadow: var(--shadow, 0 18px 40px rgba(20, 53, 47, 0.08));
  transition:
    transform 0.18s ease,
    border-color 0.2s ease,
    background 0.2s ease;
}

.tool:hover {
  transform: translateY(-2px);
  border-color: rgba(126, 184, 159, 0.55);
  background: rgba(255, 255, 255, 0.92);
}

.tool-label {
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ink-soft, #2a554c);
}

.tool-title {
  font-family: "Fraunces", serif;
  font-size: 1.35rem;
  font-weight: 500;
  color: var(--ink, #14352f);
}

.tool-desc {
  font-size: 0.98rem;
  line-height: 1.5;
  color: var(--ink-soft, #2a554c);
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
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (max-width: 520px) {
  .pillars {
    grid-template-columns: 1fr;
  }
}
</style>
