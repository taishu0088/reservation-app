import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/server/supabase-admin";

export const dynamic = "force-dynamic";

/**
 * Supabase無料プランの「7日間低活動で一時停止」を防ぐためのkeep-alive。
 * Vercel Cronから1日1回呼ばれる想定（vercel.json参照）。
 * CRON_SECRETが設定されている場合はAuthorizationヘッダーを検証する
 * （Vercel Cronは自動で Bearer <CRON_SECRET> を付けて呼び出す）。
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const authorization = request.headers.get("authorization");
    if (authorization !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ ok: false }, { status: 401 });
    }
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "サーバー設定が未完了です（Supabase接続）" },
      { status: 500 }
    );
  }

  const { error } = await supabase.from("reservation").select("id").limit(1);
  if (error) {
    console.error("keep-alive query failed", error.message);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
