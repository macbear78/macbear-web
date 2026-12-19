<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from "vue";
import { apiFetch } from "../api";

type DeliveryLog = {
  id: number;
  workDate: string;
  platform: string;
  startTime: string | null;
  endTime: string | null;
  workMinutes: number | null;
  deliveries: number;
  earnings: number;
  distanceKm: number | null;
  fuelCost: number;
  otherCost: number;
  memo: string;
};

const PLATFORMS = ["배민커넥트", "쿠팡이츠", "요기요", "바로고", "생각대로", "부릉"];
const PLATFORM_KEY = "delivery.lastPlatform";
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const month = ref(today().slice(0, 7));
const items = ref<DeliveryLog[]>([]);
const loading = ref(true);
const error = ref("");

const formOpen = ref(false);
const editingId = ref<number | null>(null);
const saving = ref(false);
const formError = ref("");
const form = reactive({
  workDate: today(),
  platform: localStorage.getItem(PLATFORM_KEY) ?? PLATFORMS[0],
  startTime: "",
  endTime: "",
  hours: "",
  deliveries: "",
  earnings: "",
  distanceKm: "",
  fuelCost: "",
  otherCost: "",
  memo: "",
});

const monthLabel = computed(() => {
  const [y, m] = month.value.split("-");
  return `${y}년 ${Number(m)}월`;
});

function shiftMonth(delta: number) {
  const [y, m] = month.value.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  month.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

const isCurrentMonth = computed(() => month.value === today().slice(0, 7));

/* ---------- 계산 ---------- */
function costOf(log: DeliveryLog) {
  return log.fuelCost + log.otherCost;
}

function netOf(log: DeliveryLog) {
  return log.earnings - costOf(log);
}

const summary = computed(() => {
  const list = items.value;
  const earnings = list.reduce((s, l) => s + l.earnings, 0);
  const cost = list.reduce((s, l) => s + costOf(l), 0);
  const deliveries = list.reduce((s, l) => s + l.deliveries, 0);
  const timed = list.filter((l) => l.workMinutes);
  const minutes = timed.reduce((s, l) => s + (l.workMinutes ?? 0), 0);
  const timedNet = timed.reduce((s, l) => s + netOf(l), 0);
  const distance = list.reduce((s, l) => s + (l.distanceKm ?? 0), 0);
  return {
    earnings,
    cost,
    net: earnings - cost,
    deliveries,
    minutes,
    days: new Set(list.map((l) => l.workDate)).size,
    distance,
    /** Only entries with recorded hours count toward the hourly rate. */
    hourly: minutes ? Math.round(timedNet / (minutes / 60)) : null,
    perDelivery: deliveries ? Math.round(earnings / deliveries) : null,
  };
});

const byPlatform = computed(() => {
  const map = new Map<string, { earnings: number; deliveries: number; count: number }>();
  for (const l of items.value) {
    const row = map.get(l.platform) ?? { earnings: 0, deliveries: 0, count: 0 };
    row.earnings += l.earnings;
    row.deliveries += l.deliveries;
    row.count += 1;
    map.set(l.platform, row);
  }
  return [...map].map(([name, row]) => ({ name, ...row })).sort((a, b) => b.earnings - a.earnings);
});

/** Live preview of the hours the form will save. */
const formMinutes = computed(() => {
  if (form.startTime && form.endTime) {
    const [sh, sm] = form.startTime.split(":").map(Number);
    const [eh, em] = form.endTime.split(":").map(Number);
    let minutes = eh * 60 + em - (sh * 60 + sm);
    if (minutes <= 0) minutes += 24 * 60;
    return minutes;
  }
  const hours = Number(form.hours);
  return form.hours && Number.isFinite(hours) && hours > 0 ? Math.round(hours * 60) : null;
});

function won(value: number) {
  return `${value.toLocaleString("ko-KR")}원`;
}

function duration(minutes: number | null) {
  if (!minutes) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h && m ? `${h}시간 ${m}분` : h ? `${h}시간` : `${m}분`;
}

function dayLabel(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return `${m}/${d} (${WEEKDAYS[new Date(y, m - 1, d).getDay()]})`;
}

/* ---------- 불러오기 / 저장 ---------- */
async function load() {
  loading.value = true;
  error.value = "";
  try {
    const res = await apiFetch(`/api/delivery-logs?month=${month.value}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      error.value = data.detail ?? "배달일지를 불러오지 못했습니다.";
      items.value = [];
      return;
    }
    items.value = data.items ?? [];
  } catch {
    error.value = "서버에 연결할 수 없습니다.";
  } finally {
    loading.value = false;
  }
}

watch(month, load);
onMounted(load);

function resetForm() {
  editingId.value = null;
  formError.value = "";
  Object.assign(form, {
    workDate: isCurrentMonth.value ? today() : `${month.value}-01`,
    platform: localStorage.getItem(PLATFORM_KEY) ?? PLATFORMS[0],
    startTime: "",
    endTime: "",
    hours: "",
    deliveries: "",
    earnings: "",
    distanceKm: "",
    fuelCost: "",
    otherCost: "",
    memo: "",
  });
}

function openNew() {
  resetForm();
  formOpen.value = true;
}

function openEdit(log: DeliveryLog) {
  editingId.value = log.id;
  formError.value = "";
  Object.assign(form, {
    workDate: log.workDate,
    platform: log.platform,
    startTime: log.startTime ?? "",
    endTime: log.endTime ?? "",
    hours: !log.startTime && log.workMinutes ? String(Math.round((log.workMinutes / 60) * 10) / 10) : "",
    deliveries: String(log.deliveries || ""),
    earnings: String(log.earnings || ""),
    distanceKm: log.distanceKm === null ? "" : String(log.distanceKm),
    fuelCost: String(log.fuelCost || ""),
    otherCost: String(log.otherCost || ""),
    memo: log.memo,
  });
  formOpen.value = true;
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function closeForm() {
  formOpen.value = false;
  resetForm();
}

/** Accepts "35,000" as well as "35000". */
function num(value: string) {
  return value.replace(/[,\s원]/g, "");
}

async function save() {
  if ((form.startTime && !form.endTime) || (!form.startTime && form.endTime)) {
    formError.value = "시작과 종료 시간을 둘 다 넣거나 둘 다 비워 주세요.";
    return;
  }
  saving.value = true;
  formError.value = "";
  const payload = {
    workDate: form.workDate,
    platform: form.platform.trim(),
    startTime: form.startTime || null,
    endTime: form.endTime || null,
    workMinutes: formMinutes.value,
    deliveries: num(form.deliveries),
    earnings: num(form.earnings),
    distanceKm: num(form.distanceKm),
    fuelCost: num(form.fuelCost),
    otherCost: num(form.otherCost),
    memo: form.memo,
  };
  try {
    const res = await apiFetch(editingId.value ? `/api/delivery-logs/${editingId.value}` : "/api/delivery-logs", {
      method: editingId.value ? "PUT" : "POST",
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      formError.value = data.detail ?? "저장에 실패했습니다.";
      return;
    }
    localStorage.setItem(PLATFORM_KEY, payload.platform);
    formOpen.value = false;
    const savedMonth = String(data.workDate ?? payload.workDate).slice(0, 7);
    if (savedMonth !== month.value) month.value = savedMonth;
    else await load();
    resetForm();
  } catch {
    formError.value = "서버에 연결할 수 없습니다.";
  } finally {
    saving.value = false;
  }
}

async function remove(log: DeliveryLog) {
  if (!confirm(`${dayLabel(log.workDate)} ${log.platform} 기록을 삭제할까요?`)) return;
  try {
    const res = await apiFetch(`/api/delivery-logs/${log.id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      error.value = data.detail ?? "삭제에 실패했습니다.";
      return;
    }
    if (editingId.value === log.id) closeForm();
    await load();
  } catch {
    error.value = "서버에 연결할 수 없습니다.";
  }
}
</script>

<template>
  <section class="page">
    <div class="head">
      <div>
        <h1 class="title">오토바이 배달일지</h1>
        <p class="lede">오늘 번 돈, 쓴 돈, 탄 시간을 적고 시급을 확인합니다.</p>
      </div>
      <button v-if="!formOpen" type="button" class="btn" @click="openNew">+ 기록 추가</button>
    </div>

    <!-- 입력 폼 -->
    <form v-if="formOpen" class="card form" @submit.prevent="save">
      <h2 class="card-title">{{ editingId ? "기록 수정" : "새 기록" }}</h2>

      <div class="grid">
        <label class="field">
          <span class="label">날짜</span>
          <input v-model="form.workDate" type="date" class="input" required />
        </label>
        <label class="field">
          <span class="label">플랫폼</span>
          <input v-model="form.platform" class="input" list="platform-list" maxlength="30" required />
          <datalist id="platform-list">
            <option v-for="p in PLATFORMS" :key="p" :value="p" />
          </datalist>
        </label>
        <label class="field">
          <span class="label">시작</span>
          <input v-model="form.startTime" type="time" class="input" />
        </label>
        <label class="field">
          <span class="label">종료</span>
          <input v-model="form.endTime" type="time" class="input" />
        </label>
        <label v-if="!form.startTime && !form.endTime" class="field">
          <span class="label">근무시간 (시간)</span>
          <input v-model="form.hours" inputmode="decimal" class="input" placeholder="예: 5.5" />
        </label>
        <label class="field">
          <span class="label">배달 건수</span>
          <input v-model="form.deliveries" inputmode="numeric" class="input" placeholder="0" />
        </label>
        <label class="field">
          <span class="label">수입 (원)</span>
          <input v-model="form.earnings" inputmode="numeric" class="input" placeholder="예: 120000" />
        </label>
        <label class="field">
          <span class="label">주행거리 (km)</span>
          <input v-model="form.distanceKm" inputmode="decimal" class="input" placeholder="선택" />
        </label>
        <label class="field">
          <span class="label">기름값 (원)</span>
          <input v-model="form.fuelCost" inputmode="numeric" class="input" placeholder="0" />
        </label>
        <label class="field">
          <span class="label">기타 비용 (원)</span>
          <input v-model="form.otherCost" inputmode="numeric" class="input" placeholder="식비, 정비 등" />
        </label>
      </div>

      <label class="field">
        <span class="label">메모</span>
        <textarea v-model="form.memo" class="input" rows="2" maxlength="2000" placeholder="날씨, 콜 상황, 특이사항" />
      </label>

      <p v-if="formMinutes" class="small muted form-hint">근무시간 {{ duration(formMinutes) }}</p>
      <p v-if="formError" class="error">{{ formError }}</p>

      <div class="actions">
        <button type="submit" class="btn" :disabled="saving">{{ saving ? "저장 중…" : "저장" }}</button>
        <button type="button" class="btn secondary" :disabled="saving" @click="closeForm">취소</button>
      </div>
    </form>

    <!-- 월 이동 -->
    <div class="month-bar">
      <button type="button" class="icon-btn" aria-label="이전 달" @click="shiftMonth(-1)">‹</button>
      <strong class="month">{{ monthLabel }}</strong>
      <button type="button" class="icon-btn" aria-label="다음 달" :disabled="isCurrentMonth" @click="shiftMonth(1)">›</button>
    </div>

    <!-- 요약 -->
    <div class="stats">
      <div class="stat main">
        <span class="stat-label">순수입</span>
        <strong class="stat-value">{{ won(summary.net) }}</strong>
        <span class="stat-sub">수입 {{ won(summary.earnings) }} − 비용 {{ won(summary.cost) }}</span>
      </div>
      <div class="stat">
        <span class="stat-label">시급</span>
        <strong class="stat-value">{{ summary.hourly === null ? "–" : won(summary.hourly) }}</strong>
        <span class="stat-sub">{{ summary.minutes ? duration(summary.minutes) : "근무시간 없음" }}</span>
      </div>
      <div class="stat">
        <span class="stat-label">배달</span>
        <strong class="stat-value">{{ summary.deliveries.toLocaleString("ko-KR") }}건</strong>
        <span class="stat-sub">건당 {{ summary.perDelivery === null ? "–" : won(summary.perDelivery) }}</span>
      </div>
      <div class="stat">
        <span class="stat-label">일한 날</span>
        <strong class="stat-value">{{ summary.days }}일</strong>
        <span class="stat-sub">{{ summary.distance ? `${Math.round(summary.distance).toLocaleString("ko-KR")}km` : "주행거리 없음" }}</span>
      </div>
    </div>

    <div v-if="byPlatform.length > 1" class="card platforms">
      <h2 class="card-title">플랫폼별</h2>
      <ul>
        <li v-for="p in byPlatform" :key="p.name">
          <span class="chip">{{ p.name }}</span>
          <span>{{ won(p.earnings) }}</span>
          <span class="muted">{{ p.deliveries }}건 · {{ p.count }}회</span>
        </li>
      </ul>
    </div>

    <!-- 기록 목록 -->
    <p v-if="loading" class="muted">불러오는 중…</p>
    <p v-else-if="error" class="error">{{ error }}</p>
    <p v-else-if="!items.length" class="card muted empty">{{ monthLabel }} 기록이 없습니다. [+ 기록 추가]로 오늘 일한 내용을 적어 보세요.</p>
    <ul v-else class="log-list">
      <li v-for="log in items" :key="log.id" class="card log">
        <div class="log-head">
          <strong>{{ dayLabel(log.workDate) }}</strong>
          <span class="chip">{{ log.platform }}</span>
          <strong class="log-net">{{ won(netOf(log)) }}</strong>
        </div>
        <p class="log-meta">
          <span v-if="log.startTime">{{ log.startTime }}–{{ log.endTime }}</span>
          <span v-if="log.workMinutes">{{ duration(log.workMinutes) }}</span>
          <span>{{ log.deliveries }}건</span>
          <span>수입 {{ won(log.earnings) }}</span>
          <span v-if="costOf(log)">비용 {{ won(costOf(log)) }}</span>
          <span v-if="log.distanceKm !== null">{{ log.distanceKm }}km</span>
          <span v-if="log.workMinutes">시급 {{ won(Math.round(netOf(log) / (log.workMinutes / 60))) }}</span>
        </p>
        <p v-if="log.memo" class="log-memo">{{ log.memo }}</p>
        <div class="log-actions">
          <button type="button" class="link" @click="openEdit(log)">수정</button>
          <button type="button" class="link danger" @click="remove(log)">삭제</button>
        </div>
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
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 0.75rem 1rem;
  margin-bottom: 1.25rem;
}

.title {
  font-family: "Fraunces", serif;
  font-size: clamp(1.65rem, 4.5vw, 2.15rem);
  font-weight: 500;
  letter-spacing: -0.02em;
  margin: 0 0 0.4rem;
  color: var(--ink);
}

.lede {
  margin: 0;
  font-size: 1.02rem;
  color: var(--ink-soft);
}

.card {
  padding: 1.1rem 1.2rem;
  border-radius: 18px;
  border: 1.5px solid var(--line);
  background: rgba(255, 255, 255, 0.85);
  box-shadow: var(--shadow);
}

.card-title {
  margin: 0 0 0.85rem;
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: var(--ink-soft);
}

.form {
  margin-bottom: 1.5rem;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 9.5rem), 1fr));
  gap: 0.75rem;
  margin-bottom: 0.75rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  min-width: 0;
}

.label {
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--ink-soft);
}

.input {
  width: 100%;
  min-width: 0;
  padding: 0.7rem 0.8rem;
  font: inherit;
  font-size: 1rem;
  color: var(--ink);
  border: 1.5px solid var(--line);
  border-radius: 12px;
  background: #fff;
}

.input:focus {
  outline: none;
  border-color: var(--mint);
  box-shadow: 0 0 0 4px rgba(126, 184, 159, 0.22);
}

textarea.input {
  resize: vertical;
}

.actions {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.9rem;
}

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0.7rem 1.15rem;
  font: inherit;
  font-weight: 700;
  font-size: 0.95rem;
  color: #fff;
  border: none;
  border-radius: 12px;
  cursor: pointer;
  background: linear-gradient(160deg, var(--accent), var(--accent-deep));
  box-shadow: 0 8px 18px rgba(196, 95, 34, 0.24);
}

.btn.secondary {
  color: var(--ink);
  background: rgba(255, 255, 255, 0.85);
  border: 1.5px solid var(--line);
  box-shadow: none;
}

.btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.month-bar {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 1rem;
  margin-bottom: 1rem;
}

.month {
  font-size: 1.15rem;
  color: var(--ink);
  min-width: 7.5rem;
  text-align: center;
}

.icon-btn {
  width: 2.4rem;
  height: 2.4rem;
  font-size: 1.4rem;
  line-height: 1;
  color: var(--ink);
  border: 1.5px solid var(--line);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.85);
  cursor: pointer;
}

.icon-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.6rem;
  margin-bottom: 1rem;
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  min-width: 0;
  padding: 0.85rem 0.9rem;
  border-radius: 16px;
  border: 1.5px solid var(--line);
  background: rgba(255, 255, 255, 0.85);
}

.stat.main {
  grid-column: 1 / -1;
  border-color: rgba(224, 122, 58, 0.4);
}

.stat-label {
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--ink-soft);
}

.stat-value {
  font-size: 1.2rem;
  color: var(--ink);
  overflow-wrap: anywhere;
}

.stat.main .stat-value {
  font-size: 1.7rem;
  color: var(--accent-deep);
}

.stat-sub {
  font-size: 0.8rem;
  color: var(--ink-soft);
}

.platforms {
  margin-bottom: 1rem;
}

.platforms ul {
  list-style: none;
  margin: 0;
  padding: 0;
}

.platforms li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 0.75rem;
  padding: 0.45rem 0;
  border-bottom: 1px solid var(--line);
}

.platforms li:last-child {
  border-bottom: none;
}

.chip {
  padding: 0.15rem 0.6rem;
  font-size: 0.85rem;
  border-radius: 999px;
  background: rgba(126, 184, 159, 0.22);
  color: var(--ink);
}

.log-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.log-head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.log-net {
  margin-left: auto;
  color: var(--accent-deep);
}

.log-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.75rem;
  margin: 0.5rem 0 0;
  font-size: 0.9rem;
  color: var(--ink-soft);
}

.log-memo {
  margin: 0.5rem 0 0;
  white-space: pre-wrap;
  line-height: 1.55;
  color: var(--ink);
}

.log-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.9rem;
  margin-top: 0.4rem;
}

.link {
  padding: 0.2rem 0;
  font: inherit;
  font-size: 0.9rem;
  font-weight: 600;
  color: var(--ink-soft);
  border: none;
  background: none;
  cursor: pointer;
  text-decoration: underline;
}

.link.danger {
  color: #b23a2f;
}

.empty {
  margin: 0;
}

.muted {
  color: var(--ink-soft);
}

.small {
  font-size: 0.88rem;
  margin: 0;
}

.form-hint {
  margin-top: 0.6rem;
}

.error {
  margin: 0.5rem 0 0;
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
  .stats {
    grid-template-columns: repeat(2, 1fr);
  }

  .stat:not(.main):last-child {
    grid-column: 1 / -1;
  }

  .head .btn {
    width: 100%;
  }
}
</style>
