<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RouterLink, useRoute } from "vue-router";
import { BLOG, INSTAGRAM, YOUTUBE, type ChannelPost, type MarketingChannel } from "../marketing";

type ChannelKey = "youtube" | "instagram" | "blog";

const TABS: { key: ChannelKey; label: string }[] = [
  { key: "youtube", label: "유튜브" },
  { key: "instagram", label: "인스타그램" },
  { key: "blog", label: "블로그" },
];

const route = useRoute();
const channelKey = computed<ChannelKey>(() => {
  const key = String(route.params.channel ?? "");
  return key === "instagram" || key === "blog" ? key : "youtube";
});

const channel = computed<MarketingChannel>(() =>
  channelKey.value === "instagram" ? INSTAGRAM.channel : channelKey.value === "blog" ? BLOG.channel : YOUTUBE.channel
);
const posts = computed<ChannelPost[]>(() =>
  channelKey.value === "instagram" ? INSTAGRAM.posts : channelKey.value === "blog" ? BLOG.posts : []
);
const tabLabel = computed(() => TABS.find((t) => t.key === channelKey.value)?.label ?? "");

/** Videos load the YouTube player only when clicked, so the page stays light. */
const playing = ref<string | null>(null);
watch(channelKey, () => (playing.value = null));

function thumb(id: string) {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

function embed(id: string) {
  return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
}
</script>

<template>
  <section class="page">
    <h1 class="title">마케팅</h1>
    <p class="lede">맥베어를 알리는 채널을 한곳에서 봅니다.</p>

    <nav class="tabs" aria-label="마케팅 채널">
      <RouterLink
        v-for="tab in TABS"
        :key="tab.key"
        :to="`/marketing/${tab.key}`"
        class="tab"
        :class="{ active: tab.key === channelKey }"
        :aria-current="tab.key === channelKey ? 'page' : undefined"
      >
        {{ tab.label }}
      </RouterLink>
    </nav>

    <!-- 채널 카드 -->
    <div class="card channel" :class="channelKey">
      <span class="badge" aria-hidden="true">{{ tabLabel.slice(0, 1) }}</span>
      <div class="channel-info">
        <h2 class="channel-name">{{ channel.name }}</h2>
        <p v-if="channel.handle" class="handle">{{ channel.handle }}</p>
        <p class="desc">{{ channel.description }}</p>
      </div>
      <div v-if="channel.url" class="channel-actions">
        <a :href="channel.url" target="_blank" rel="noopener" class="btn">{{ tabLabel }} 열기</a>
        <a
          v-if="channelKey === 'youtube'"
          :href="`${channel.url}?sub_confirmation=1`"
          target="_blank"
          rel="noopener"
          class="btn secondary"
        >
          구독 링크
        </a>
      </div>
    </div>

    <!-- 유튜브 -->
    <template v-if="channelKey === 'youtube'">
      <h2 class="section-title">동영상 <span class="count">{{ YOUTUBE.videos.length }}</span></h2>
      <ul class="video-grid">
        <li v-for="video in YOUTUBE.videos" :key="video.id" class="video">
          <div class="frame">
            <iframe
              v-if="playing === video.id"
              :src="embed(video.id)"
              :title="video.title"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowfullscreen
            />
            <button v-else type="button" class="thumb" :aria-label="`${video.title} 재생`" @click="playing = video.id">
              <img :src="thumb(video.id)" :alt="''" loading="lazy" />
              <span class="play" aria-hidden="true" />
            </button>
          </div>
          <a :href="`https://www.youtube.com/watch?v=${video.id}`" target="_blank" rel="noopener" class="video-title">
            {{ video.title }}
          </a>
        </li>
      </ul>

      <template v-if="YOUTUBE.shorts.length">
        <h2 class="section-title">Shorts <span class="count">{{ YOUTUBE.shorts.length }}</span></h2>
        <ul class="shorts-grid">
          <li v-for="short in YOUTUBE.shorts" :key="short.id" class="video">
            <div class="frame tall">
              <iframe
                v-if="playing === short.id"
                :src="embed(short.id)"
                :title="short.title"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowfullscreen
              />
              <button v-else type="button" class="thumb" :aria-label="`${short.title} 재생`" @click="playing = short.id">
                <img :src="thumb(short.id)" :alt="''" loading="lazy" />
                <span class="play" aria-hidden="true" />
              </button>
            </div>
            <a :href="`https://www.youtube.com/shorts/${short.id}`" target="_blank" rel="noopener" class="video-title">
              {{ short.title }}
            </a>
          </li>
        </ul>
      </template>
    </template>

    <!-- 인스타그램 / 블로그 -->
    <template v-else>
      <div v-if="!channel.url" class="card empty">
        <p class="empty-title">아직 연결된 {{ tabLabel }} 계정이 없습니다.</p>
        <p class="muted">
          계정 주소를 알려 주시면 연결해 드립니다. 직접 넣으려면 <code>frontend/src/marketing.ts</code>의
          {{ channelKey === "instagram" ? "INSTAGRAM" : "BLOG" }} 항목에 <code>url</code>과 <code>handle</code>을 채우면 됩니다.
        </p>
      </div>

      <template v-if="posts.length">
        <h2 class="section-title">{{ channelKey === "blog" ? "글" : "게시물" }} <span class="count">{{ posts.length }}</span></h2>
        <ul class="post-list">
          <li v-for="post in posts" :key="post.url">
            <a :href="post.url" target="_blank" rel="noopener" class="post">
              <span class="post-title">{{ post.title }}</span>
              <span v-if="post.date" class="muted">{{ post.date }}</span>
            </a>
          </li>
        </ul>
      </template>
      <p v-else-if="channel.url" class="muted">등록된 {{ channelKey === "blog" ? "글" : "게시물" }}이 없습니다.</p>
    </template>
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

.tabs {
  display: inline-flex;
  max-width: 100%;
  margin-bottom: 1.25rem;
  border: 1px solid var(--line);
  border-radius: 999px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.72);
}

.tab {
  padding: 0.6rem 1.1rem;
  font-weight: 700;
  font-size: 0.95rem;
  color: var(--ink-soft);
  text-decoration: none;
  white-space: nowrap;
}

.tab.active {
  color: #fff;
  background: var(--ink);
}

.card {
  padding: 1.25rem 1.3rem;
  margin-bottom: 1.5rem;
  border-radius: 18px;
  border: 1.5px solid var(--line);
  background: rgba(255, 255, 255, 0.85);
  box-shadow: var(--shadow);
}

.channel {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.9rem 1rem;
  align-items: center;
}

.badge {
  display: grid;
  place-items: center;
  width: 3.2rem;
  height: 3.2rem;
  border-radius: 50%;
  font-weight: 700;
  font-size: 1.2rem;
  color: #fff;
  background: var(--ink);
}

.youtube .badge {
  background: #d93025;
}

.instagram .badge {
  background: linear-gradient(135deg, #f58529, #dd2a7b 55%, #8134af);
}

.blog .badge {
  background: #2e9e57;
}

.channel-name {
  margin: 0;
  font-size: 1.2rem;
  color: var(--ink);
}

.handle {
  margin: 0.1rem 0 0;
  font-size: 0.9rem;
  color: var(--ink-soft);
}

.desc {
  margin: 0.4rem 0 0;
  line-height: 1.55;
  color: var(--ink-soft);
}

.channel-actions {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.btn {
  display: inline-flex;
  align-items: center;
  padding: 0.6rem 1rem;
  font-weight: 700;
  font-size: 0.92rem;
  color: #fff;
  text-decoration: none;
  border-radius: 12px;
  background: linear-gradient(160deg, var(--accent), var(--accent-deep));
  box-shadow: 0 8px 18px rgba(196, 95, 34, 0.24);
}

.btn.secondary {
  color: var(--ink);
  background: rgba(255, 255, 255, 0.85);
  border: 1.5px solid var(--line);
  box-shadow: none;
}

.section-title {
  margin: 0 0 0.75rem;
  font-family: "Fraunces", serif;
  font-size: 1.3rem;
  font-weight: 500;
  color: var(--ink);
}

.count {
  font-family: "Figtree", sans-serif;
  font-size: 0.9rem;
  color: var(--ink-soft);
}

.video-grid,
.shorts-grid,
.post-list {
  list-style: none;
  margin: 0 0 1.75rem;
  padding: 0;
  display: grid;
  gap: 1rem;
}

.video-grid {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
}

.shorts-grid {
  grid-template-columns: repeat(auto-fill, minmax(10rem, 12rem));
}

.frame {
  position: relative;
  aspect-ratio: 16 / 9;
  border-radius: 14px;
  overflow: hidden;
  background: #111;
}

.frame.tall {
  aspect-ratio: 9 / 16;
}

.frame iframe,
.thumb {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
}

.thumb {
  padding: 0;
  cursor: pointer;
  background: #111;
}

.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.play {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 3.2rem;
  height: 2.3rem;
  transform: translate(-50%, -50%);
  border-radius: 12px;
  background: rgba(217, 48, 37, 0.92);
}

.play::after {
  content: "";
  position: absolute;
  left: 54%;
  top: 50%;
  transform: translate(-50%, -50%);
  border-left: 0.85rem solid #fff;
  border-top: 0.55rem solid transparent;
  border-bottom: 0.55rem solid transparent;
}

.video-title {
  display: block;
  margin-top: 0.5rem;
  font-weight: 600;
  line-height: 1.4;
  color: var(--ink);
  text-decoration: none;
}

.video-title:hover {
  text-decoration: underline;
}

.empty-title {
  margin: 0 0 0.4rem;
  font-weight: 700;
  color: var(--ink);
}

.muted {
  margin: 0;
  line-height: 1.55;
  color: var(--ink-soft);
}

code {
  font-size: 0.85em;
  padding: 0.05rem 0.3rem;
  border-radius: 6px;
  background: rgba(20, 53, 47, 0.07);
}

.post {
  display: flex;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.85rem 1rem;
  border-radius: 14px;
  border: 1.5px solid var(--line);
  background: rgba(255, 255, 255, 0.85);
  color: var(--ink);
  text-decoration: none;
}

.post-title {
  font-weight: 600;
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
