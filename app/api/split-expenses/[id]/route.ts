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

type RouteContext = { params: Promise<{ id: string }> };

const unauthorized = () =>
  NextResponse.json({ error: "ログインしてください" }, { status: 401 });

const notFoundOrSettled = () =>
  NextResponse.json(
    { error: "対象の立て替えが見つかりません（精算済みは変更できません）" },
    { status: 404 }
  );

/** 編集: 払った人がログイン中の本人・未精算のものだけ。 */
export async function PATCH(request: NextRequest, context: RouteContext) {
  const user = getSessionUser(request);
  if (!user) return unauthorized();

  const supabase = getSupabaseAdmin();
  if (!supabase) return splitServerConfigError();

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
  if (parsed.values.payer !== user) {
    return NextResponse.json(
      { error: "払った人は変更できません" },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const { data, error } = await supabase
    .from("split_expenses")
    .update({ ...parsed.values, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("payer", user)
    .is("settled_at", null)
    .select(SPLIT_EXPENSE_COLUMNS);

  if (error) {
    if (isSplitTableMissing(error)) return splitTableMissingError();
    console.error("failed to update split expense", error.message);
    return NextResponse.json(
      { error: "立て替えの更新に失敗しました" },
      { status: 500 }
    );
  }
  if (!data || data.length === 0) return notFoundOrSettled();
  return NextResponse.json({ expense: data[0] });
}

/** 削除: 払った人がログイン中の本人・未精算のものだけ。 */
export async function DELETE(request: NextRequest, context: RouteContext) {
  const user = getSessionUser(request);
  if (!user) return unauthorized();

  const supabase = getSupabaseAdmin();
  if (!supabase) return splitServerConfigError();

  const { id } = await context.params;
  const { data, error } = await supabase
    .from("split_expenses")
    .delete()
    .eq("id", id)
    .eq("payer", user)
    .is("settled_at", null)
    .select("id");

  if (error) {
    if (isSplitTableMissing(error)) return splitTableMissingError();
    console.error("failed to delete split expense", error.message);
    return NextResponse.json(
      { error: "立て替えの削除に失敗しました" },
      { status: 500 }
    );
  }
  if (!data || data.length === 0) return notFoundOrSettled();
  return NextResponse.json({ ok: true });
}
