<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { apiFetch } from "../api";

interface StockRanking {
  basDt: string;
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
  }[];
}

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

function formatNumber(value: number | null) {
  return value === null ? "—" : integer.format(value);
}

function movementClass(value: number | null) {
  if (value === null || value === 0) return "";
  return value > 0 ? "rising" : "falling";
}

async function loadRanking() {
  loading.value = true;
  error.value = "";
  const fallback = "주식시세를 불러오지 못했습니다.";
  try {
    const response = await apiFetch("/api/stocks/top");
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      error.value = body?.detail ?? fallback;
      return;
    }
    ranking.value = await response.json();
  } catch {
    error.value = fallback;
  } finally {
    loading.value = false;
  }
}

onMounted(loadRanking);
</script>

<template>
  <section aria-labelledby="stock-trading-title">
    <h1 id="stock-trading-title">주식매매</h1>
    <p v-if="loading" role="status">주식시세를 불러오는 중입니다.</p>
    <div v-else-if="error">
      <p role="alert">{{ error }}</p>
      <button type="button" @click="loadRanking">다시 시도</button>
    </div>
    <template v-else-if="ranking">
      <p>기준일 <time :datetime="baseDate">{{ baseDate }}</time> (전 영업일)</p>
      <div class="table-scroll" role="region" aria-labelledby="stock-ranking-caption" tabindex="0">
        <table>
          <caption id="stock-ranking-caption">전날 거래대금 상위 10개 종목</caption>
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
            </tr>
          </thead>
          <tbody>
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
            </tr>
          </tbody>
        </table>
      </div>
      <p class="source">출처 <a href="https://www.data.go.kr/data/15094808/openapi.do">금융위원회 주식시세정보</a></p>
    </template>
  </section>
</template>

<style scoped>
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
