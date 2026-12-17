<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { apiFetch } from "../api";

type SortKey = "tradeValue" | "volume" | "marketCap" | "gainers" | "losers";
type MarketKey = "ALL" | "KOSPI" | "KOSDAQ" | "KONEX";

interface StockRanking {
  basDt: string;
  sort: SortKey;
  market: MarketKey;
  query: string;
  summary: { total: number; rising: number; falling: number; flat: number; tradeValue: number };
  items: {
    rank: number;
    name: string;
    code: string;
    market: string;
    close: number | null;
    change: number | null;
    changeRate: number | null;
    volume: number | null;
    tradeValue: number;
    marketCap: number | null;
  }[];
}

const SORTS: { key: SortKey; label: string }[] = [
  { key: "tradeValue", label: "거래대금" },
  { key: "volume", label: "거래량" },
  { key: "marketCap", label: "시가총액" },
  { key: "gainers", label: "상승률" },
  { key: "losers", label: "하락률" },
];
const MARKETS: { key: MarketKey; label: string }[] = [
  { key: "ALL", label: "전체" },
  { key: "KOSPI", label: "코스피" },
  { key: "KOSDAQ", label: "코스닥" },
  { key: "KONEX", label: "코넥스" },
];

const sort = ref<SortKey>("tradeValue");
const market = ref<MarketKey>("ALL");
const limit = ref(10);
const searchInput = ref("");
const query = ref("");

const ranking = ref<StockRanking | null>(null);
const baseDate = computed(() => ranking.value?.basDt.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3"));
const error = ref("");
const loading = ref(true);
const integer = new Intl.NumberFormat("ko-KR");
const signed = new Intl.NumberFormat("ko-KR", {
  signDisplay: "exceptZero",
  maximumFractionDigits: 2,
});
const hundredMillion = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 });
const trillion = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 });

const caption = computed(() => {
  const marketLabel = MARKETS.find((m) => m.key === market.value)?.label ?? "";
  if (query.value) return `“${query.value}” 검색 결과 (${marketLabel})`;
  const sortLabel = SORTS.find((s) => s.key === sort.value)?.label ?? "";
  return `전날 ${marketLabel} ${sortLabel} 상위 ${limit.value}개 종목`;
});

const breadth = computed(() => {
  const summary = ranking.value?.summary;
  if (!summary || summary.total === 0) return null;
  const pct = (n: number) => (n / summary.total) * 100;
  return { ...summary, risingPct: pct(summary.rising), flatPct: pct(summary.flat), fallingPct: pct(summary.falling) };
});

function formatNumber(value: number | null) {
  return value === null ? "—" : integer.format(value);
}

function formatMarketCap(value: number | null) {
  if (value === null) return "—";
  return value >= 1_000_000_000_000
    ? `${trillion.format(value / 1_000_000_000_000)}조`
    : `${integer.format(Math.round(value / 100_000_000))}억`;
}

function movementClass(value: number | null) {
  if (value === null || value === 0) return "";
  return value > 0 ? "rising" : "falling";
}

let requestId = 0;
async function loadRanking() {
  const id = ++requestId;
  loading.value = true;
  error.value = "";
  const fallback = "주식시세를 불러오지 못했습니다.";
  const params = new URLSearchParams({ sort: sort.value, market: market.value, limit: String(limit.value) });
  if (query.value) params.set("q", query.value);
  try {
    const response = await apiFetch(`/api/stocks/top?${params}`);
    if (id !== requestId) return;
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      error.value = body?.detail ?? fallback;
      return;
    }
    const data = await response.json();
    if (id === requestId) ranking.value = data;
  } catch {
    if (id === requestId) error.value = fallback;
  } finally {
    if (id === requestId) loading.value = false;
  }
}

function submitSearch() {
  query.value = searchInput.value.trim();
}

function clearSearch() {
  searchInput.value = "";
  query.value = "";
}

watch([sort, market, limit, query], loadRanking);
onMounted(loadRanking);
</script>

<template>
  <section aria-labelledby="stock-trading-title">
    <h1 id="stock-trading-title">주식매매</h1>

    <div class="controls">
      <div class="segmented" role="group" aria-label="순위 기준">
        <button
          v-for="option in SORTS"
          :key="option.key"
          type="button"
          :aria-pressed="sort === option.key && !query"
          :disabled="!!query"
          @click="sort = option.key"
        >
          {{ option.label }}
        </button>
      </div>
      <div class="segmented" role="group" aria-label="시장">
        <button
          v-for="option in MARKETS"
          :key="option.key"
          type="button"
          :aria-pressed="market === option.key"
          @click="market = option.key"
        >
          {{ option.label }}
        </button>
      </div>
      <label class="limit">
        표시
        <select v-model.number="limit">
          <option :value="10">10개</option>
          <option :value="20">20개</option>
          <option :value="50">50개</option>
        </select>
      </label>
      <form class="search" role="search" @submit.prevent="submitSearch">
        <label class="visually-hidden" for="stock-search">종목명 또는 코드</label>
        <input id="stock-search" v-model="searchInput" type="search" maxlength="40" placeholder="종목명 / 코드 검색" />
        <button type="submit">검색</button>
        <button v-if="query" type="button" @click="clearSearch">초기화</button>
      </form>
    </div>

    <p v-if="loading && !ranking" role="status">주식시세를 불러오는 중입니다.</p>
    <div v-else-if="error">
      <p role="alert">{{ error }}</p>
      <button type="button" @click="loadRanking">다시 시도</button>
    </div>
    <template v-else-if="ranking">
      <p>기준일 <time :datetime="baseDate">{{ baseDate }}</time> (전 영업일)</p>

      <div v-if="breadth" class="breadth">
        <div class="breadth-bar" aria-hidden="true">
          <span class="bar-rising" :style="{ width: breadth.risingPct + '%' }"></span>
          <span class="bar-flat" :style="{ width: breadth.flatPct + '%' }"></span>
          <span class="bar-falling" :style="{ width: breadth.fallingPct + '%' }"></span>
        </div>
        <p class="breadth-text">
          <span class="rising">상승 {{ integer.format(breadth.rising) }}</span> ·
          보합 {{ integer.format(breadth.flat) }} ·
          <span class="falling">하락 {{ integer.format(breadth.falling) }}</span>
          (전체 {{ integer.format(breadth.total) }}종목, 거래대금 {{ trillion.format(breadth.tradeValue / 1_000_000_000_000) }}조 원)
        </p>
      </div>

      <div class="table-scroll" :class="{ stale: loading }" role="region" aria-labelledby="stock-ranking-caption" tabindex="0">
        <table>
          <caption id="stock-ranking-caption">{{ caption }}</caption>
          <thead>
            <tr>
              <th scope="col">순위</th>
              <th scope="col">종목명(코드)</th>
              <th scope="col">시장</th>
              <th scope="col">종가(원)</th>
              <th scope="col">전일대비(원)</th>
              <th scope="col">등락률</th>
              <th scope="col">거래량(주)</th>
              <th scope="col">거래대금(억 원)</th>
              <th scope="col">시가총액</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!ranking.items.length">
              <td colspan="9" class="empty">조건에 맞는 종목이 없습니다.</td>
            </tr>
            <tr v-for="stock in ranking.items" :key="stock.code">
              <td>{{ stock.rank }}</td>
              <th scope="row">{{ stock.name }} ({{ stock.code }})</th>
              <td>{{ stock.market }}</td>
              <td class="number">{{ formatNumber(stock.close) }}</td>
              <td class="number" :class="movementClass(stock.change)">
                {{ stock.change === null ? "—" : signed.format(stock.change) }}
              </td>
              <td class="number" :class="movementClass(stock.changeRate)">
                {{ stock.changeRate === null ? "—" : signed.format(stock.changeRate) + "%" }}
              </td>
              <td class="number">{{ formatNumber(stock.volume) }}</td>
              <td class="number">{{ hundredMillion.format(stock.tradeValue / 100_000_000) }}</td>
              <td class="number">{{ formatMarketCap(stock.marketCap) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="sort === 'gainers' || sort === 'losers'" class="source">
        등락률 순위는 거래대금 1억 원 미만 종목을 제외합니다.
      </p>
      <p class="source">출처 <a href="https://www.data.go.kr/data/15094808/openapi.do">금융위원회 주식시세정보</a></p>
    </template>
  </section>
</template>

<style scoped>
.controls {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem 1rem;
  align-items: center;
  margin-bottom: 1rem;
}

.segmented {
  display: inline-flex;
  border: 1px solid var(--line);
  border-radius: 999px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.72);
}

.segmented button {
  border: 0;
  border-radius: 0;
  padding: 0.4rem 0.8rem;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-size: 0.85rem;
  cursor: pointer;
}

.segmented button + button {
  border-left: 1px solid var(--line);
}

.segmented button[aria-pressed="true"] {
  background: var(--ink);
  color: #fff;
}

.segmented button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.limit {
  display: inline-flex;
  gap: 0.4rem;
  align-items: center;
  font-size: 0.85rem;
}

.search {
  display: inline-flex;
  gap: 0.4rem;
}

.search input {
  min-width: 11rem;
  padding: 0.35rem 0.6rem;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.breadth {
  margin-bottom: 1rem;
}

.breadth-bar {
  display: flex;
  height: 0.6rem;
  border-radius: 999px;
  overflow: hidden;
  background: var(--line);
}

.bar-rising {
  background: #b42318;
}

.bar-flat {
  background: #98a2b3;
}

.bar-falling {
  background: #1757b8;
}

.breadth-text {
  margin: 0.4rem 0 0;
  font-size: 0.85rem;
}

.stale {
  opacity: 0.55;
  transition: opacity 0.15s;
}

.empty {
  text-align: center;
  color: var(--ink-soft);
}

.table-scroll {
  overflow-x: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
  background: rgba(255, 255, 255, 0.72);
  font-size: 0.9rem;
}

caption {
  padding-bottom: 0.65rem;
  text-align: left;
  font-weight: 700;
}

th,
td {
  padding: 0.65rem 0.45rem;
  border-bottom: 1px solid var(--line);
  text-align: left;
  white-space: nowrap;
}

.number {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.rising {
  color: #b42318;
}

.falling {
  color: #1757b8;
}

.source {
  color: var(--ink-soft);
  font-size: 0.85rem;
}
</style>
