import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/server/auth";
import { getSupabaseAdmin } from "@/lib/server/supabase-admin";
import {
  isSplitTableMissing,
  splitServerConfigError,
  splitTableMissingError,
} from "@/lib/server/split-expenses";

export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 精算: 未精算の立て替えを精算済みにする（履歴は残る）。
 * body に ids 配列があればその分だけ、無ければ全部。
 * ログイン必須。既に精算済みのものが混ざっていたらエラーにする。
 */
export async function POST(request: NextRequest) {
  const user = getSessionUser(request);
  if (!user) {
    return NextResponse.json({ error: "ログインしてください" }, { status: 401 });
  }

  let ids: string[] | null = null;
  const body = await request.json().catch(() => null);
  if (body && typeof body === "object" && "ids" in body) {
    const raw = (body as { ids: unknown }).ids;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 500) {
      return NextResponse.json(
        { error: "精算する立て替えを選んでください" },
        { status: 400 }
      );
    }
    if (!raw.every((id) => typeof id === "string" && UUID_PATTERN.test(id))) {
      return NextResponse.json(
        { error: "入力内容が不正です" },
        { status: 400 }
      );
    }
    ids = [...new Set(raw as string[])];
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return splitServerConfigError();

  if (ids) {
    const { data: targets, error: checkError } = await supabase
      .from("split_expenses")
      .select("id")
      .in("id", ids)
      .is("settled_at", null);
    if (checkError) {
      if (isSplitTableMissing(checkError)) return splitTableMissingError();
      console.error("failed to check split expenses", checkError.message);
      return NextResponse.json(
        { error: "精算に失敗しました" },
        { status: 500 }
      );
    }
    if (!targets || targets.length !== ids.length) {
      return NextResponse.json(
        {
          error:
            "選択した中に既に精算済み（または削除済み）のものがあります。一覧を更新してください",
        },
        { status: 400 }
      );
    }
  }

  const settledAt = new Date().toISOString();
  let query = supabase
    .from("split_expenses")
    .update({ settled_at: settledAt, updated_at: settledAt })
    .is("settled_at", null);
  if (ids) query = query.in("id", ids);
  const { data, error } = await query.select("id");

  if (error) {
    if (isSplitTableMissing(error)) return splitTableMissingError();
    console.error("failed to settle split expenses", error.message);
    return NextResponse.json(
      { error: "精算に失敗しました" },
      { status: 500 }
    );
  }
  if (!data || data.length === 0) {
    return NextResponse.json(
      { error: "未精算の立て替えはありません" },
      { status: 400 }
    );
  }
  if (ids && data.length !== ids.length) {
    return NextResponse.json(
      {
        error: `${data.length}件だけ精算されました。一覧を更新してください`,
        settledCount: data.length,
        settledAt,
      },
      { status: 409 }
    );
  }
  return NextResponse.json({ ok: true, settledCount: data.length, settledAt });
}
