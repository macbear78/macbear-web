const TOKEN_KEY = "macbear_auth_token";
const STAGE_KEY = "macbear_auth_stage";

export type AuthStage = "pin" | "ready" | null;

export function getToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function getStage(): AuthStage {
  const stage = sessionStorage.getItem(STAGE_KEY);
  if (stage === "pin" || stage === "ready") return stage;
  return null;
}

export function setAuth(token: string, stage: "pin" | "ready") {
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(STAGE_KEY, stage);
}

export function clearAuth() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(STAGE_KEY);
}

export function isUnlocked(): boolean {
  return Boolean(getToken()) && getStage() === "ready";
}
