import { NextResponse } from "next/server";
import { isMember, MEMBERS, type Member } from "@/lib/domain";

/**
 * サーバー専用: 割り勘（split_expenses）の検証とエラー整形。
 * テーブルはSupabase側で作成する前提。未作成の場合は分かりやすいエラーを返す。
 */

export const SPLIT_EXPENSE_COLUMNS =
  "id, payer, amount, memo, expense_date, targets, created_by, settled_at, created_at, updated_at";

export const splitTableMissingError = () =>
  NextResponse.json(
    {
      error:
        "割り勘テーブルが未作成です（Supabaseで split_expenses テーブルの作成が必要です）",
    },
    { status: 503 }
  );

export const splitServerConfigError = () =>
  NextResponse.json(
    { error: "サーバー設定が未完了です（Supabase接続）" },
    { status: 500 }
  );

type SupabaseErrorLike = { code?: string; message?: string } | null;

/** テーブル未作成（Postgres 42P01 / PostgRESTのスキーマキャッシュ）かどうか */
export const isSplitTableMissing = (error: SupabaseErrorLike): boolean => {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const message = error.message ?? "";
  return (
    message.includes("split_expenses") &&
    (message.includes("does not exist") ||
      message.includes("schema cache") ||
      message.includes("Could not find"))
  );
};

export type SplitExpenseValues = {
  payer: Member;
  amount: number;
  memo: string;
  expense_date: string;
  targets: Member[];
};

const MAX_AMOUNT = 10_000_000;

/** リクエストボディを検証する。不正ならエラーメッセージを返す。 */
export const parseSplitExpenseBody = (
  body: unknown
): { ok: true; values: SplitExpenseValues } | { ok: false; error: string } => {
  if (!body || typeof body !== "object") {
    return { ok: false, error: "入力内容が不正です" };
  }
  const input = body as Record<string, unknown>;

  if (!isMember(input.payer)) {
    return { ok: false, error: "払った人を選んでください" };
  }
  const amount = input.amount;
  if (
    typeof amount !== "number" ||
    !Number.isInteger(amount) ||
    amount < 1 ||
    amount > MAX_AMOUNT
  ) {
    return { ok: false, error: "金額は1円以上の整数で入力してください" };
  }
  const memo = typeof input.memo === "string" ? input.memo.trim() : "";
  if (memo.length > 100) {
    return { ok: false, error: "備考は100文字以内にしてください" };
  }
  const expenseDate =
    typeof input.expense_date === "string" ? input.expense_date : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
    return { ok: false, error: "日付が不正です" };
  }
  const parsedDate = new Date(`${expenseDate}T00:00:00Z`);
  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== expenseDate
  ) {
    return { ok: false, error: "日付が不正です" };
  }
  if (!Array.isArray(input.targets) || input.targets.length === 0) {
    return { ok: false, error: "割り勘の対象を1人以上選んでください" };
  }
  const targets: Member[] = [];
  for (const target of input.targets) {
    if (!isMember(target)) {
      return { ok: false, error: "割り勘の対象が不正です" };
    }
    if (!targets.includes(target)) targets.push(target);
  }
  // 表示順をメンバー順にそろえる
  targets.sort((a, b) => MEMBERS.indexOf(a) - MEMBERS.indexOf(b));

  return {
    ok: true,
    values: {
      payer: input.payer,
      amount,
      memo,
      expense_date: expenseDate,
      targets,
    },
  };
};
