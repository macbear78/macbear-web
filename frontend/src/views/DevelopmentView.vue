<script setup lang="ts">
import { RouterLink } from "vue-router";
import ProjectNotes from "../components/ProjectNotes.vue";

defineProps<{
  title: string;
  lede: string;
  /** Key the memos are stored under. */
  project: string;
  tags: string[];
}>();
</script>

<template>
  <section class="page">
    <h1 class="title">{{ title }}</h1>
    <p class="lede">{{ lede }}</p>

    <!-- Keyed: both development pages share this view, and the memos load only on mount. -->
    <ProjectNotes :key="project" :project="project" :tags="tags" />

    <RouterLink to="/" class="back">홈으로</RouterLink>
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
  margin: 0 0 0.55rem;
  color: var(--ink);
}

.lede {
  margin: 0 0 1.25rem;
  font-size: 1.05rem;
  color: var(--ink-soft);
}

.back {
  display: inline-block;
  font-weight: 700;
  color: var(--ink-soft);
  text-decoration: none;
  border-bottom: 2px solid transparent;
}

.back:hover {
  color: var(--ink);
  border-bottom-color: var(--accent);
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
