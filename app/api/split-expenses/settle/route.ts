import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/server/auth";
import { getSupabaseAdmin } from "@/lib/server/supabase-admin";
import {
  isSplitTableMissing,
  splitServerConfigError,
  splitTableMissingError,
} from "@/lib/server/split-expenses";

export const dynamic = "force-dynamic";

/** 精算: 未精算の立て替えを全て精算済みにする（履歴は残る）。 */
export async function POST(request: NextRequest) {
  const user = getSessionUser(request);
  if (!user) {
    return NextResponse.json({ error: "ログインしてください" }, { status: 401 });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return splitServerConfigError();

  const settledAt = new Date().toISOString();
  const { data, error } = await supabase
    .from("split_expenses")
    .update({ settled_at: settledAt, updated_at: settledAt })
    .is("settled_at", null)
    .select("id");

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
  return NextResponse.json({ ok: true, settledCount: data.length, settledAt });
}
