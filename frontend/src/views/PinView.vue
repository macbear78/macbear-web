<script setup lang="ts">
import { nextTick, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { clearAuth, getToken, setAuth } from "../auth";

const router = useRouter();
const digits = ref(["", "", "", ""]);
const inputs = ref<HTMLInputElement[]>([]);
const loading = ref(false);
const error = ref("");

function setInputRef(el: unknown, index: number) {
  if (el) inputs.value[index] = el as HTMLInputElement;
}

function onInput(index: number, event: Event) {
  const target = event.target as HTMLInputElement;
  const value = target.value.replace(/\D/g, "").slice(-1);
  digits.value[index] = value;
  target.value = value;
  error.value = "";

  if (value && index < 3) {
    inputs.value[index + 1]?.focus();
  }

  if (digits.value.every((d) => d.length === 1)) {
    void submitPin();
  }
}

function onKeydown(index: number, event: KeyboardEvent) {
  if (event.key === "Backspace" && !digits.value[index] && index > 0) {
    inputs.value[index - 1]?.focus();
  }
}

function onPaste(event: ClipboardEvent) {
  event.preventDefault();
  const text = event.clipboardData?.getData("text") ?? "";
  const nums = text.replace(/\D/g, "").slice(0, 4).split("");
  digits.value = ["", "", "", ""].map((_, i) => nums[i] ?? "");
  void nextTick(() => {
    const nextIndex = Math.min(nums.length, 3);
    inputs.value[nextIndex]?.focus();
    if (nums.length === 4) void submitPin();
  });
}

async function submitPin() {
  const pin = digits.value.join("");
  if (pin.length !== 4) return;

  const token = getToken();
  if (!token) {
    clearAuth();
    await router.replace({ name: "login" });
    return;
  }

  loading.value = true;
  error.value = "";
  try {
    const res = await fetch("/api/auth/pin", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ pin }),
    });
    const data = await res.json();
    if (!res.ok) {
      error.value = data.detail ?? "암호가 올바르지 않습니다.";
      digits.value = ["", "", "", ""];
      await nextTick(() => inputs.value[0]?.focus());
      return;
    }
    setAuth(data.token, "ready");
    await router.replace({ name: "home" });
  } catch {
    error.value = "서버에 연결할 수 없습니다.";
  } finally {
    loading.value = false;
  }
}

function backToLogin() {
  clearAuth();
  void router.replace({ name: "login" });
}

onMounted(() => {
  inputs.value[0]?.focus();
});
</script>

<template>
  <section class="gate">
    <h1 class="title">암호 입력</h1>
    <p class="lede">4자리 암호를 입력하면 홈으로 들어갑니다.</p>

    <div class="pin-row" @paste="onPaste">
      <input
        v-for="(_, index) in digits"
        :key="index"
        :ref="(el) => setInputRef(el, index)"
        class="pin-box"
        type="password"
        inputmode="numeric"
        pattern="[0-9]*"
        maxlength="1"
        :value="digits[index]"
        :disabled="loading"
        aria-label="암호 자리"
        @input="onInput(index, $event)"
        @keydown="onKeydown(index, $event)"
      />
    </div>

    <p v-if="loading" class="placeholder">확인 중…</p>
    <p v-else-if="error" class="error">{{ error }}</p>

    <button type="button" class="link" @click="backToLogin">로그인으로 돌아가기</button>
  </section>
</template>

<style scoped>
.gate {
  animation: rise 0.7s ease both;
  max-width: 22rem;
  margin: 2rem auto 0;
  text-align: center;
}

.title {
  font-family: "Fraunces", serif;
  font-size: clamp(1.8rem, 5vw, 2.3rem);
  font-weight: 700;
  letter-spacing: -0.02em;
  margin: 0 0 0.45rem;
  color: var(--ink, #14352f);
}

.lede {
  margin: 0 0 1.75rem;
  color: var(--ink-soft, #2a554c);
  line-height: 1.5;
}

.pin-row {
  display: flex;
  justify-content: center;
  gap: 0.7rem;
  margin-bottom: 1.1rem;
}

.pin-box {
  width: 3.2rem;
  height: 3.8rem;
  text-align: center;
  font-size: 1.5rem;
  font-family: inherit;
  font-weight: 700;
  border-radius: 14px;
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  background: rgba(255, 255, 255, 0.85);
  color: var(--ink, #14352f);
}

.pin-box:focus {
  outline: none;
  border-color: var(--mint, #7eb89f);
  box-shadow: 0 0 0 4px rgba(126, 184, 159, 0.22);
}

.placeholder,
.error {
  min-height: 1.4rem;
  margin: 0 0 1rem;
}

.placeholder {
  color: rgba(42, 85, 76, 0.55);
}

.error {
  color: #b23a2f;
}

.link {
  border: none;
  background: none;
  color: var(--ink-soft, #2a554c);
  font-family: inherit;
  font-weight: 600;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 3px;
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
