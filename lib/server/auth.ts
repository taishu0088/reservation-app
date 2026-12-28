import { createHash, createHmac, timingSafeEqual } from "crypto";
import type { NextRequest } from "next/server";

/**
 * サーバー専用: 名前＋パスワードの検証とセッションCookieの発行・検証。
 * このモジュールはAPI Routeからのみimportすること（クライアントに含めない）。
 */

export const SESSION_COOKIE_NAME = "reservation_session";
// ログインはその画面を開いている間だけ有効。リロード・再表示で再ログインが必要
// （クライアントが開いた時点でセッションを消す）。トークン自体の上限は12時間。
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 12; // 12時間

function getSessionSecret(): string | null {
  return (
    process.env.SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    null
  );
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const aHash = createHash("sha256").update(a).digest();
  const bHash = createHash("sha256").update(b).digest();
  return timingSafeEqual(aHash, bHash);
}

/** APP_USERS_JSON（{"名前": "パスワード", ...}）を読む。未設定・不正ならnull。 */
function getUsers(): Record<string, string> | null {
  const raw = process.env.APP_USERS_JSON;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const users: Record<string, string> = {};
    for (const [name, password] of Object.entries(parsed)) {
      if (typeof password === "string" && password.length > 0) {
        users[name] = password;
      }
    }
    return Object.keys(users).length > 0 ? users : null;
  } catch {
    return null;
  }
}

export type LoginCheck =
  | { ok: true }
  | { ok: false; reason: "not_configured" | "invalid" };

export function verifyCredentials(name: string, password: string): LoginCheck {
  const users = getUsers();
  if (!users) return { ok: false, reason: "not_configured" };
  const expected = users[name];
  if (!expected) {
    // ユーザー有無で応答時間が変わらないよう、ダミー比較も行う
    safeEqual(password, "dummy-password-for-timing");
    return { ok: false, reason: "invalid" };
  }
  return safeEqual(password, expected)
    ? { ok: true }
    : { ok: false, reason: "invalid" };
}

export function createSessionToken(user: string): string | null {
  const secret = getSessionSecret();
  if (!secret) return null;
  const payload = base64UrlEncode(
    JSON.stringify({
      user,
      exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS,
    })
  );
  return `${payload}.${sign(payload, secret)}`;
}

export function verifySessionToken(token: string | undefined): string | null {
  if (!token) return null;
  const secret = getSessionSecret();
  if (!secret) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  if (!safeEqual(signature, sign(payload, secret))) return null;
  try {
    const data = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    ) as { user?: unknown; exp?: unknown };
    if (typeof data.user !== "string" || !data.user) return null;
    if (typeof data.exp !== "number" || data.exp < Date.now() / 1000) {
      return null;
    }
    // 環境変数から消えたユーザーのセッションは無効にする
    const users = getUsers();
    if (users && !(data.user in users)) return null;
    return data.user;
  } catch {
    return null;
  }
}

export function getSessionUser(request: NextRequest): string | null {
  return verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
}

export const sessionCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "lax" as const,
  path: "/",
  // maxAgeなし＝ブラウザを閉じると消えるセッションCookie
};

/* ---------- 簡易レート制限（ログイン失敗） ---------- */
// サーバーレス環境ではインスタンスごとに保持されるため完全ではないが、
// 総当たりの速度を落とす用途には足りる。

const MAX_FAILURES = 10;
const WINDOW_MS = 10 * 60 * 1000;
const failures = new Map<string, { count: number; firstAt: number }>();

export function isLoginRateLimited(key: string): boolean {
  const entry = failures.get(key);
  if (!entry) return false;
  if (Date.now() - entry.firstAt > WINDOW_MS) {
    failures.delete(key);
    return false;
  }
  return entry.count >= MAX_FAILURES;
}

export function recordLoginFailure(key: string): void {
  const now = Date.now();
  const entry = failures.get(key);
  if (!entry || now - entry.firstAt > WINDOW_MS) {
    failures.set(key, { count: 1, firstAt: now });
  } else {
    entry.count += 1;
  }
}

export function clearLoginFailures(key: string): void {
  failures.delete(key);
}
