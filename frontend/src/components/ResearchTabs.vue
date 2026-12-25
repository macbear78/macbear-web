<script setup lang="ts">
import { RouterLink, useRoute } from "vue-router";

const route = useRoute();
const isAuto = () => route.path.startsWith("/research/auto");
</script>

<template>
  <nav class="research-tabs" aria-label="시장조사 보기">
    <RouterLink to="/research" class="research-tab" :class="{ active: !isAuto() }">초안</RouterLink>
    <RouterLink to="/research/auto" class="research-tab" :class="{ active: isAuto() }">자동 조사</RouterLink>
  </nav>
</template>

<style scoped>
.research-tabs {
  display: inline-flex;
  gap: 0.25rem;
  padding: 0.25rem;
  margin-bottom: 1.25rem;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.7);
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
}

.research-tab {
  padding: 0.45rem 1rem;
  border-radius: 999px;
  font-weight: 700;
  font-size: 0.92rem;
  color: var(--ink-soft, #2a554c);
  text-decoration: none;
}

.research-tab.active {
  background: var(--ink, #14352f);
  color: #fff;
}
</style>
