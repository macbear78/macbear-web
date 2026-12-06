import crypto from "node:crypto";

const USERNAME = process.env.AUTH_USERNAME ?? "admin";
const PASSWORD = process.env.AUTH_PASSWORD ?? "admin";
const PIN = process.env.AUTH_PIN ?? "0608";
const SECRET =
  process.env.AUTH_SECRET ?? "macbear-dev-secret-change-me";
const TOKEN_TTL_MS = Number(process.env.AUTH_TOKEN_TTL_MS ?? 12 * 60 * 60 * 1000);

function b64url(input) {
  return Buffer.from(input).toString("base64url");
}

function fromB64url(input) {
  return Buffer.from(input, "base64url").toString("utf8");
}

export function signToken(payload) {
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(fromB64url(body));
    if (!payload?.exp || Date.now() > payload.exp) return null;
    if (payload.stage !== "pin" && payload.stage !== "ready") return null;
    return payload;
  } catch {
    return null;
  }
}

function getBearer(req) {
  const header = req.headers.authorization ?? "";
  const [type, token] = header.split(" ");
  if (type !== "Bearer" || !token) return null;
  return token;
}

export function requireAuth(minStage = "ready") {
  return (req, res, next) => {
    const payload = verifyToken(getBearer(req));
    if (!payload) {
      res.status(401).json({ error: "unauthorized", detail: "로그인이 필요합니다." });
      return;
    }
    if (minStage === "ready" && payload.stage !== "ready") {
      res.status(403).json({ error: "pin_required", detail: "암호를 입력해 주세요." });
      return;
    }
    req.auth = payload;
    next();
  };
}

export function registerAuthRoutes(app) {
  app.post("/api/auth/login", (req, res) => {
    const username = String(req.body?.username ?? "").trim();
    const password = String(req.body?.password ?? "");

    if (username !== USERNAME || password !== PASSWORD) {
      res.status(401).json({ error: "invalid_credentials", detail: "아이디 또는 비밀번호가 올바르지 않습니다." });
      return;
    }

    const token = signToken({
      sub: username,
      stage: "pin",
      exp: Date.now() + TOKEN_TTL_MS,
    });
    res.json({ token, stage: "pin" });
  });

  app.post("/api/auth/pin", (req, res) => {
    const payload = verifyToken(getBearer(req));
    if (!payload || payload.stage !== "pin") {
      res.status(401).json({ error: "unauthorized", detail: "먼저 로그인해 주세요." });
      return;
    }

    const pin = String(req.body?.pin ?? "").trim();
    if (!/^\d{4}$/.test(pin)) {
      res.status(400).json({ error: "invalid_pin_format", detail: "암호 4자리를 입력해 주세요." });
      return;
    }
    if (pin !== PIN) {
      res.status(401).json({ error: "invalid_pin", detail: "암호가 올바르지 않습니다." });
      return;
    }

    const token = signToken({
      sub: payload.sub,
      stage: "ready",
      exp: Date.now() + TOKEN_TTL_MS,
    });
    res.json({ token, stage: "ready" });
  });

  app.get("/api/auth/me", (req, res) => {
    const payload = verifyToken(getBearer(req));
    if (!payload) {
      res.status(401).json({ error: "unauthorized", detail: "로그인이 필요합니다." });
      return;
    }
    res.json({ username: payload.sub, stage: payload.stage });
  });
}
