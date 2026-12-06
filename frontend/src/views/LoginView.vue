<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import { setAuth } from "../auth";

const router = useRouter();
const username = ref("");
const password = ref("");
const loading = ref(false);
const error = ref("");

async function login() {
  loading.value = true;
  error.value = "";
  try {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: username.value.trim(),
        password: password.value,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      error.value = data.detail ?? "로그인에 실패했습니다.";
      return;
    }
    setAuth(data.token, "pin");
    await router.replace({ name: "pin" });
  } catch {
    error.value = "서버에 연결할 수 없습니다.";
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <section class="gate">
    <h1 class="title">Macbear</h1>
    <p class="lede">로그인한 뒤 암호를 입력해야 들어갑니다.</p>

    <form class="form" @submit.prevent="login">
      <label class="label" for="username">아이디</label>
      <input
        id="username"
        v-model="username"
        class="input"
        type="text"
        autocomplete="username"
        :disabled="loading"
        required
      />

      <label class="label" for="password">비밀번호</label>
      <input
        id="password"
        v-model="password"
        class="input"
        type="password"
        autocomplete="current-password"
        :disabled="loading"
        required
      />

      <p v-if="error" class="error">{{ error }}</p>

      <button type="submit" class="btn" :disabled="loading">
        {{ loading ? "확인 중…" : "로그인" }}
      </button>
    </form>
  </section>
</template>

<style scoped>
.gate {
  animation: rise 0.7s ease both;
  max-width: 22rem;
  margin: 2rem auto 0;
}

.title {
  font-family: "Fraunces", serif;
  font-size: clamp(2rem, 6vw, 2.6rem);
  font-weight: 700;
  letter-spacing: -0.02em;
  margin: 0 0 0.45rem;
  color: var(--ink, #14352f);
}

.lede {
  margin: 0 0 1.5rem;
  color: var(--ink-soft, #2a554c);
  line-height: 1.5;
}

.form {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.label {
  margin-top: 0.35rem;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--ink-soft, #2a554c);
}

.input {
  padding: 0.85rem 1rem;
  font-family: inherit;
  font-size: 1.05rem;
  border: 1.5px solid var(--line, rgba(20, 53, 47, 0.12));
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.82);
  color: var(--ink, #14352f);
}

.input:focus {
  outline: none;
  border-color: var(--mint, #7eb89f);
  box-shadow: 0 0 0 4px rgba(126, 184, 159, 0.22);
}

.btn {
  margin-top: 0.85rem;
  padding: 0.9rem 1.2rem;
  font-family: inherit;
  font-size: 1rem;
  font-weight: 700;
  color: #fff;
  border: none;
  border-radius: 14px;
  cursor: pointer;
  background: linear-gradient(160deg, var(--accent, #e07a3a), var(--accent-deep, #c45f22));
  box-shadow: 0 10px 22px rgba(196, 95, 34, 0.28);
}

.btn:disabled {
  opacity: 0.7;
  cursor: not-allowed;
}

.error {
  margin: 0.35rem 0 0;
  color: #b23a2f;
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
