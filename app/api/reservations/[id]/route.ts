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

const formatJst = (date: Date): string =>
  new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);

type ReservationRow = {
  id: string;
  user: string;
  car: string;
  start_time: string;
  end_time: string;
  created_at: string;
};

/**
 * 返却・延長。
 * - ボディなし／{ action: "return" }: 返却（従来仕様。利用中の本人の予約だけ
 *   end_timeを現在時刻に更新する）
 * - { action: "extend", minutes: 30 | 60 }: 延長。次の予約と重なる場合は
 *   409で「何時までなら延ばせるか」を返す。
 */
export async function PATCH(request: NextRequest, context: RouteContext) {
  const user = getSessionUser(request);
  if (!user) return unauthorized();

  const supabase = getSupabaseAdmin();
  if (!supabase) return serverConfigError();

  const { id } = await context.params;

  let action = "return";
  let minutes = 0;
  try {
    const body = (await request.json()) as {
      action?: unknown;
      minutes?: unknown;
    } | null;
    if (body && typeof body === "object") {
      if (typeof body.action === "string") action = body.action;
      if (typeof body.minutes === "number") minutes = body.minutes;
    }
  } catch {
    // ボディなしは従来どおり返却として扱う
  }

  if (action !== "return" && action !== "extend") {
    return NextResponse.json({ error: "操作が不正です" }, { status: 400 });
  }

  const now = new Date();
  const nowIso = now.toISOString();

  if (action === "return") {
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

  /* ---- 延長 ---- */
  if (minutes !== 30 && minutes !== 60) {
    return NextResponse.json(
      { error: "延長は30分または1時間で指定してください" },
      { status: 400 }
    );
  }

  const { data: own, error: ownError } = await supabase
    .from("reservation")
    .select(RESERVATION_COLUMNS)
    .eq("id", id)
    .eq("user", user)
    .maybeSingle();

  if (ownError) {
    console.error("failed to fetch reservation for extend", ownError.message);
    return NextResponse.json(
      { error: "延長処理に失敗しました" },
      { status: 500 }
    );
  }
  if (!own) {
    return NextResponse.json(
      { error: "対象の予約が見つかりません" },
      { status: 404 }
    );
  }

  const reservation = own as ReservationRow;
  const start = new Date(reservation.start_time);
  const end = new Date(reservation.end_time);
  if (now < start || now > end) {
    return NextResponse.json(
      { error: "利用中の予約だけ延長できます" },
      { status: 409 }
    );
  }

  const newEnd = new Date(end.getTime() + minutes * 60 * 1000);

  // 同じ車の他の予約と重ならないか確認する
  const { data: overlapping, error: overlapError } = await supabase
    .from("reservation")
    .select("id, start_time, end_time")
    .eq("car", reservation.car)
    .neq("id", id)
    .lt("start_time", newEnd.toISOString())
    .gt("end_time", end.toISOString())
    .order("start_time", { ascending: true })
    .limit(1);

  if (overlapError) {
    console.error("failed to check overlap for extend", overlapError.message);
    return NextResponse.json(
      { error: "延長処理に失敗しました" },
      { status: 500 }
    );
  }
  if (overlapping && overlapping.length > 0) {
    const nextStart = new Date(overlapping[0].start_time as string);
    const limit =
      nextStart > end
        ? `${formatJst(nextStart)}までなら延ばせます`
        : "次の予約があるため延ばせません";
    return NextResponse.json(
      { error: `次の予約と重なります。${limit}` },
      { status: 409 }
    );
  }

  const { data, error } = await supabase
    .from("reservation")
    .update({ end_time: newEnd.toISOString() })
    .eq("id", id)
    .eq("user", user)
    .eq("end_time", reservation.end_time)
    .select(RESERVATION_COLUMNS);

  if (error) {
    console.error("failed to extend reservation", error.message);
    return NextResponse.json(
      { error: "延長処理に失敗しました" },
      { status: 500 }
    );
  }
  if (!data || data.length === 0) {
    return NextResponse.json(
      { error: "予約の状態が変わりました。画面を更新してください" },
      { status: 409 }
    );
  }
  return NextResponse.json({ reservation: data[0] });
}
