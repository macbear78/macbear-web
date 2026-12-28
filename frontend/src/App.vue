<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { RouterLink, RouterView, useRoute, useRouter } from "vue-router";
import { clearAuth, isUnlocked } from "./auth";

const route = useRoute();
const router = useRouter();

const unlocked = computed(() => {
  void route.fullPath;
  return isUnlocked() && !route.meta.gate;
});

/** Keeps a menu item highlighted on its sub-pages too, e.g. /research/3 under 시장조사. */
function inSection(prefix: string) {
  return route.path === prefix || route.path.startsWith(`${prefix}/`);
}

const MARKETING_LINKS = [
  { to: "/marketing/youtube", label: "유튜브" },
  { to: "/marketing/instagram", label: "인스타그램" },
  { to: "/marketing/blog", label: "블로그" },
];

const marketingOpen = ref(false);
const marketingMenu = ref<HTMLElement | null>(null);

watch(() => route.fullPath, () => (marketingOpen.value = false));

function onDocumentClick(event: MouseEvent) {
  if (marketingOpen.value && !marketingMenu.value?.contains(event.target as Node)) marketingOpen.value = false;
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") marketingOpen.value = false;
}

onMounted(() => {
  document.addEventListener("click", onDocumentClick);
  document.addEventListener("keydown", onKeydown);
});
onBeforeUnmount(() => {
  document.removeEventListener("click", onDocumentClick);
  document.removeEventListener("keydown", onKeydown);
});

function logout() {
  clearAuth();
  void router.replace({ name: "login" });
}
</script>

<template>
  <div class="app">
    <div class="bg" aria-hidden="true">
      <div class="bg-glow bg-glow-a" />
      <div class="bg-glow bg-glow-b" />
      <div class="bg-grid" />
    </div>

    <header class="header">
      <RouterLink :to="unlocked ? '/' : '/login'" class="brand">
        <span class="brand-mark" aria-hidden="true" />
        Macbear
      </RouterLink>
      <nav v-if="unlocked" class="nav" aria-label="주요 메뉴">
        <RouterLink to="/" class="nav-link">홈</RouterLink>
        <RouterLink to="/diary" class="nav-link" :class="{ 'router-link-active': inSection('/diary') }">일기</RouterLink>
        <RouterLink to="/research" class="nav-link" :class="{ 'router-link-active': inSection('/research') }">시장조사</RouterLink>
        <div ref="marketingMenu" class="nav-group">
          <button
            type="button"
            class="nav-link nav-toggle"
            :class="{ 'router-link-active': inSection('/marketing') }"
            aria-haspopup="true"
            :aria-expanded="marketingOpen"
            aria-controls="marketing-submenu"
            @click="marketingOpen = !marketingOpen"
          >
            마케팅<span class="caret" :class="{ up: marketingOpen }" aria-hidden="true" />
          </button>
          <div v-show="marketingOpen" id="marketing-submenu" class="submenu">
            <RouterLink v-for="link in MARKETING_LINKS" :key="link.to" :to="link.to" class="submenu-link">
              {{ link.label }}
            </RouterLink>
          </div>
        </div>
        <RouterLink to="/hardware" class="nav-link">하드웨어개발</RouterLink>
        <RouterLink to="/software" class="nav-link">소프트웨어개발</RouterLink>
        <RouterLink to="/cert" class="nav-link">기사자격증</RouterLink>
        <RouterLink to="/delivery" class="nav-link">배달일지</RouterLink>
        <RouterLink to="/billsaver" class="nav-link">빌세이버</RouterLink>
        <RouterLink to="/stock-trading" class="nav-link">주식매매</RouterLink>
        <button type="button" class="nav-link logout" @click="logout">로그아웃</button>
      </nav>
    </header>

    <main class="main">
      <RouterView />
    </main>
  </div>
</template>

<style scoped>
.app {
  --ink: #14352f;
  --ink-soft: #2a554c;
  --mint: #7eb89f;
  --paper: #f3f7f5;
  --paper-deep: #e4ede9;
  --accent: #e07a3a;
  --accent-deep: #c45f22;
  --line: rgba(20, 53, 47, 0.12);
  --shadow: 0 18px 40px rgba(20, 53, 47, 0.08);

  position: relative;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  font-family: "Figtree", sans-serif;
  color: var(--ink);
  background: var(--paper);
  overflow-x: hidden;
}

.bg {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 0;
}

.bg-glow {
  position: absolute;
  border-radius: 50%;
  filter: blur(48px);
  opacity: 0.55;
  animation: drift 14s ease-in-out infinite alternate;
}

.bg-glow-a {
  width: min(70vw, 520px);
  height: min(70vw, 520px);
  top: -12%;
  right: -8%;
  background: radial-gradient(circle, #b8dfcf 0%, transparent 70%);
}

.bg-glow-b {
  width: min(60vw, 420px);
  height: min(60vw, 420px);
  bottom: -10%;
  left: -12%;
  background: radial-gradient(circle, #f0c9a8 0%, transparent 70%);
  animation-delay: -4s;
}

.bg-grid {
  position: absolute;
  inset: 0;
  opacity: 0.35;
  background-image:
    linear-gradient(var(--line) 1px, transparent 1px),
    linear-gradient(90deg, var(--line) 1px, transparent 1px);
  background-size: 48px 48px;
  mask-image: radial-gradient(ellipse 80% 70% at 50% 30%, black, transparent);
}

.header {
  position: relative;
  /* Above .main so the 마케팅 submenu is not covered by page content. */
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem 1.25rem;
  padding: 1.35rem 1.5rem 0.5rem;
  max-width: 720px;
  width: 100%;
  margin: 0 auto;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 0.55rem;
  font-family: "Fraunces", serif;
  font-size: clamp(1.75rem, 4vw, 2.25rem);
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--ink);
  text-decoration: none;
  animation: rise 0.7s ease both;
}

.brand-mark {
  width: 0.7rem;
  height: 0.7rem;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--mint), var(--accent));
  box-shadow: 0 0 0 4px rgba(126, 184, 159, 0.25);
}

.nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 0.85rem;
  animation: rise 0.7s ease 0.05s both;
}

.nav-link {
  font-size: 0.95rem;
  font-weight: 600;
  color: var(--ink-soft);
  text-decoration: none;
  padding: 0.25rem 0;
  border: none;
  background: none;
  font-family: inherit;
  cursor: pointer;
  border-bottom: 2px solid transparent;
  transition:
    color 0.15s ease,
    border-color 0.15s ease;
}

.nav-link:hover {
  color: var(--ink);
}

.nav-link.router-link-active {
  color: var(--ink);
  border-bottom-color: var(--accent);
}

.nav-group {
  position: relative;
}

.nav-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
}

.caret {
  width: 0.4rem;
  height: 0.4rem;
  margin-top: -0.2rem;
  border-right: 2px solid currentColor;
  border-bottom: 2px solid currentColor;
  transform: rotate(45deg);
  transition: transform 0.15s ease;
}

.caret.up {
  margin-top: 0.2rem;
  transform: rotate(-135deg);
}

.submenu {
  position: absolute;
  top: calc(100% + 0.4rem);
  left: 50%;
  z-index: 20;
  min-width: 8.5rem;
  padding: 0.35rem;
  transform: translateX(-50%);
  border-radius: 14px;
  border: 1px solid var(--line);
  background: #fff;
  box-shadow: var(--shadow);
  animation: drop 0.15s ease both;
}

.submenu-link {
  display: block;
  padding: 0.6rem 0.8rem;
  border-radius: 10px;
  font-size: 0.95rem;
  font-weight: 600;
  color: var(--ink-soft);
  text-decoration: none;
  white-space: nowrap;
}

.submenu-link:hover {
  background: rgba(126, 184, 159, 0.15);
  color: var(--ink);
}

.submenu-link.router-link-active {
  color: var(--ink);
  background: rgba(126, 184, 159, 0.22);
}

.logout {
  color: #9a5a3a;
}

.main {
  position: relative;
  z-index: 1;
  flex: 1;
  max-width: 720px;
  width: 100%;
  margin: 0 auto;
  padding: 1rem 1.5rem 3rem;
}

@media (max-width: 520px) {
  .header {
    padding: 1rem 1rem 0.35rem;
    gap: 0.5rem;
  }

  .nav {
    gap: 0.25rem 0.8rem;
  }

  .nav-link {
    font-size: 0.92rem;
  }

  .main {
    padding: 0.75rem 1rem 2.5rem;
  }
}

@keyframes drop {
  from {
    opacity: 0;
    transform: translate(-50%, -4px);
  }
  to {
    opacity: 1;
    transform: translate(-50%, 0);
  }
}

@keyframes drift {
  from {
    transform: translate(0, 0) scale(1);
  }
  to {
    transform: translate(-18px, 22px) scale(1.06);
  }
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
</style>
