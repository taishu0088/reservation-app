import { NextRequest, NextResponse } from "next/server";
import {
  clearLoginFailures,
  createSessionToken,
  isLoginRateLimited,
  recordLoginFailure,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  verifyCredentials,
} from "@/lib/server/auth";

export const dynamic = "force-dynamic";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function POST(request: NextRequest) {
  let body: { name?: unknown; password?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: "ユーザーとパスワードを入力してください" },
      { status: 400 }
    );
  }

  const name = typeof body.name === "string" ? body.name : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!name || !password) {
    return NextResponse.json(
      { error: "ユーザーとパスワードを入力してください" },
      { status: 400 }
    );
  }

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  const rateKey = `${ip}:${name}`;
  if (isLoginRateLimited(rateKey)) {
    return NextResponse.json(
      { error: "ログイン試行が多すぎます。しばらく待ってから試してください" },
      { status: 429 }
    );
  }

  const result = verifyCredentials(name, password);
  if (!result.ok) {
    if (result.reason === "not_configured") {
      return NextResponse.json(
        { error: "サーバー設定が未完了です（APP_USERS_JSON）" },
        { status: 500 }
      );
    }
    recordLoginFailure(rateKey);
    await sleep(600);
    return NextResponse.json(
      { error: "ユーザー名またはパスワードが違います" },
      { status: 401 }
    );
  }

  const token = createSessionToken(name);
  if (!token) {
    return NextResponse.json(
      { error: "サーバー設定が未完了です（セッション署名鍵）" },
      { status: 500 }
    );
  }

  clearLoginFailures(rateKey);
  const response = NextResponse.json({ user: name });
  response.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions);
  return response;
}
