import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/server/auth";
import {
  getSupabaseAdmin,
  RESERVATION_COLUMNS,
} from "@/lib/server/supabase-admin";

export const dynamic = "force-dynamic";

const serverConfigError = () =>
  NextResponse.json(
    { error: "サーバー設定が未完了です（Supabase接続）" },
    { status: 500 }
  );

/**
 * 予約一覧。既存UIがログイン前にもカレンダー／一覧を表示していたため、
 * 見え方を変えずに公開GETとし、表示に必要な列だけ返す。
 */
export async function GET() {
  const supabase = getSupabaseAdmin();
  if (!supabase) return serverConfigError();

  const { data, error } = await supabase
    .from("reservation")
    .select(RESERVATION_COLUMNS)
    .order("start_time", { ascending: true });

  if (error) {
    console.error("failed to fetch reservations", error.message);
    return NextResponse.json(
      { error: "予約一覧の取得に失敗しました" },
      { status: 500 }
    );
  }
  return NextResponse.json({ reservations: data ?? [] });
}

export async function POST(request: NextRequest) {
  const user = getSessionUser(request);
  if (!user) {
    return NextResponse.json(
      { error: "ログインしてください" },
      { status: 401 }
    );
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return serverConfigError();

  let body: { car?: unknown; start_time?: unknown; end_time?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "予約内容が不正です" }, { status: 400 });
  }

  const car = typeof body.car === "string" ? body.car.trim() : "";
  const start = new Date(
    typeof body.start_time === "string" ? body.start_time : ""
  );
  const end = new Date(
    typeof body.end_time === "string" ? body.end_time : ""
  );

  if (!car || car.length > 100) {
    return NextResponse.json({ error: "車種が不正です" }, { status: 400 });
  }
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return NextResponse.json({ error: "日時が不正です" }, { status: 400 });
  }
  if (start.getTime() < Date.now()) {
    return NextResponse.json(
      { error: "過去の日時は予約できません" },
      { status: 400 }
    );
  }
  if (end <= start) {
    return NextResponse.json(
      { error: "返却日時は借りる日時より後にしてください" },
      { status: 400 }
    );
  }

  // 同一車種内の重複チェック（クライアント側チェックと同等）
  const { data: overlapping, error: overlapError } = await supabase
    .from("reservation")
    .select("id")
    .eq("car", car)
    .lt("start_time", end.toISOString())
    .gt("end_time", start.toISOString())
    .limit(1);

  if (overlapError) {
    console.error("failed to check overlap", overlapError.message);
    return NextResponse.json(
      { error: "予約の保存に失敗しました" },
      { status: 500 }
    );
  }
  if (overlapping && overlapping.length > 0) {
    return NextResponse.json(
      { error: "その車種はすでに予約があります" },
      { status: 409 }
    );
  }

  const { data, error } = await supabase
    .from("reservation")
    .insert([
      {
        // user列はセッションの名前を強制し、クライアント送信値は信用しない
        user,
        car,
        start_time: start.toISOString(),
        end_time: end.toISOString(),
      },
    ])
    .select(RESERVATION_COLUMNS)
    .single();

  if (error) {
    console.error("failed to insert reservation", error.message);
    return NextResponse.json(
      { error: "予約の保存に失敗しました" },
      { status: 500 }
    );
  }
  return NextResponse.json({ reservation: data }, { status: 201 });
}
