import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/server/auth";
import {
  getSupabaseAdmin,
  RESERVATION_COLUMNS,
} from "@/lib/server/supabase-admin";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

const serverConfigError = () =>
  NextResponse.json(
    { error: "サーバー設定が未完了です（Supabase接続）" },
    { status: 500 }
  );

const unauthorized = () =>
  NextResponse.json({ error: "ログインしてください" }, { status: 401 });

/** キャンセル: 本人（セッション名とuser列が一致）の予約だけ削除する */
export async function DELETE(request: NextRequest, context: RouteContext) {
  const user = getSessionUser(request);
  if (!user) return unauthorized();

  const supabase = getSupabaseAdmin();
  if (!supabase) return serverConfigError();

  const { id } = await context.params;
  const { data, error } = await supabase
    .from("reservation")
    .delete()
    .eq("id", id)
    .eq("user", user)
    .select("id");

  if (error) {
    console.error("failed to delete reservation", error.message);
    return NextResponse.json(
      { error: "キャンセルに失敗しました" },
      { status: 500 }
    );
  }
  if (!data || data.length === 0) {
    return NextResponse.json(
      { error: "対象の予約が見つかりません" },
      { status: 404 }
    );
  }
  return NextResponse.json({ ok: true });
}

/**
 * 返却: 利用中（開始済み・終了前）の本人の予約だけ、
 * end_timeを現在時刻に更新する（既存UIの返却仕様に合わせる）。
 */
export async function PATCH(request: NextRequest, context: RouteContext) {
  const user = getSessionUser(request);
  if (!user) return unauthorized();

  const supabase = getSupabaseAdmin();
  if (!supabase) return serverConfigError();

  const { id } = await context.params;
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from("reservation")
    .update({ end_time: nowIso })
    .eq("id", id)
    .eq("user", user)
    .lte("start_time", nowIso)
    .gte("end_time", nowIso)
    .select(RESERVATION_COLUMNS);

  if (error) {
    console.error("failed to return reservation", error.message);
    return NextResponse.json(
      { error: "返却処理に失敗しました" },
      { status: 500 }
    );
  }
  if (!data || data.length === 0) {
    return NextResponse.json(
      { error: "返却できる予約が見つかりません" },
      { status: 404 }
    );
  }
  return NextResponse.json({ reservation: data[0] });
}
