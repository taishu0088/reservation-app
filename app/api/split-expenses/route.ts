import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/server/auth";
import { getSupabaseAdmin } from "@/lib/server/supabase-admin";
import {
  isSplitTableMissing,
  parseSplitExpenseBody,
  SPLIT_EXPENSE_COLUMNS,
  splitServerConfigError,
  splitTableMissingError,
} from "@/lib/server/split-expenses";

export const dynamic = "force-dynamic";

/** 割り勘一覧。予約一覧と同じく未ログインでも見られる。 */
export async function GET() {
  const supabase = getSupabaseAdmin();
  if (!supabase) return splitServerConfigError();

  const { data, error } = await supabase
    .from("split_expenses")
    .select(SPLIT_EXPENSE_COLUMNS)
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(500);

  if (error) {
    if (isSplitTableMissing(error)) return splitTableMissingError();
    console.error("failed to fetch split expenses", error.message);
    return NextResponse.json(
      { error: "割り勘一覧の取得に失敗しました" },
      { status: 500 }
    );
  }
  return NextResponse.json({ expenses: data ?? [] });
}

/**
 * 立て替えの追加。未ログインでも可能（払った人は3人から選択、サーバーで検証）。
 * created_byはログイン中なら本人、未ログインなら払った人の名前。
 * 編集・削除・精算はログイン必須（別ルートで担保）。
 */
export async function POST(request: NextRequest) {
  const user = getSessionUser(request);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "入力内容が不正です" }, { status: 400 });
  }
  const parsed = parseSplitExpenseBody(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return splitServerConfigError();

  const { data, error } = await supabase
    .from("split_expenses")
    .insert([
      { ...parsed.values, created_by: user ?? parsed.values.payer },
    ])
    .select(SPLIT_EXPENSE_COLUMNS)
    .single();

  if (error) {
    if (isSplitTableMissing(error)) return splitTableMissingError();
    console.error("failed to insert split expense", error.message);
    return NextResponse.json(
      { error: "立て替えの保存に失敗しました" },
      { status: 500 }
    );
  }
  return NextResponse.json({ expense: data }, { status: 201 });
}
