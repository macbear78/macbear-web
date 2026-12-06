import { clearAuth, getToken } from "./auth";

export async function apiFetch(input: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers ?? {});
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(input, { ...init, headers });

  if (res.status === 401 || res.status === 403) {
    clearAuth();
    const { router } = await import("./router");
    if (router.currentRoute.value.name !== "login") {
      await router.replace({ name: "login" });
    }
  }

  return res;
}
