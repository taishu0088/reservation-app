"use client";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  MEMBERS,
  settlementTransfers,
  sharePerTarget,
  splitBalances,
  type Member,
} from "@/lib/domain";

type SplitExpense = {
  id: string;
  payer: string;
  amount: number;
  memo: string;
  expense_date: string;
  targets: string[];
  created_by: string;
  settled_at: string | null;
  created_at: string;
  updated_at: string;
};

const apiFetch = async (input: string, init?: RequestInit) => {
  const res = await fetch(input, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data?.error === "string" ? data.error : "通信に失敗しました"
    );
  }
  return data;
};

const yen = (amount: number) => `${amount.toLocaleString("ja-JP")}円`;

const todayString = () => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
};

const formatDate = (value: string) => {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  const weekday = ["日", "月", "火", "水", "木", "金", "土"][
    new Date(year, month - 1, day).getDay()
  ];
  return `${month}/${day}（${weekday}）`;
};

const formatSettledAt = (value: string) =>
  new Intl.DateTimeFormat("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));

type FormState = {
  payer: Member;
  amount: string;
  memo: string;
  expenseDate: string;
  targets: Member[];
};

const inputClass =
  "block w-full min-w-0 max-w-full min-h-12 rounded-xl border border-gray-300 bg-white px-3 text-base text-black focus:outline-none focus:ring-2 focus:ring-black";
const labelClass = "mb-1 block text-xs font-bold text-gray-500";

export default function SplitExpenses({
  currentUser,
  isLoggedIn,
}: {
  currentUser: string;
  isLoggedIn: boolean;
}) {
  const [expenses, setExpenses] = useState<SplitExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<"unsettled" | "settled">("unsettled");
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<FormState>({
    payer: (MEMBERS as readonly string[]).includes(currentUser)
      ? (currentUser as Member)
      : MEMBERS[0],
    amount: "",
    memo: "",
    expenseDate: todayString(),
    targets: [...MEMBERS],
  });

  const fetchExpenses = useCallback(async (silent = false) => {
    try {
      const data = await apiFetch("/api/split-expenses");
      setExpenses(data.expenses as SplitExpense[]);
      setError("");
    } catch (e) {
      if (!silent) {
        setError(e instanceof Error ? e.message : "割り勘一覧の取得に失敗しました");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchExpenses();
    const timer = setInterval(() => void fetchExpenses(true), 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void fetchExpenses(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [fetchExpenses]);

  const unsettled = useMemo(
    () => expenses.filter((e) => !e.settled_at),
    [expenses]
  );
  const settled = useMemo(
    () => expenses.filter((e) => e.settled_at),
    [expenses]
  );
  const unsettledTotal = unsettled.reduce((sum, e) => sum + e.amount, 0);
  const paidByMember = useMemo(() => {
    const paid: Record<Member, number> = { けいた: 0, たいしゅう: 0, とうや: 0 };
    for (const e of unsettled) {
      if ((MEMBERS as readonly string[]).includes(e.payer)) {
        paid[e.payer as Member] += e.amount;
      }
    }
    return paid;
  }, [unsettled]);
  const transfers = useMemo(
    () => settlementTransfers(splitBalances(unsettled)),
    [unsettled]
  );

  const amountNumber = Number(form.amount.replace(/[^0-9]/g, ""));
  const perPerson =
    amountNumber > 0 && form.targets.length > 0
      ? sharePerTarget(amountNumber, form.targets.length)
      : 0;
  const remainder =
    amountNumber > 0 && form.targets.length > 0
      ? amountNumber - perPerson * form.targets.length
      : 0;

  const openAddForm = () => {
    setEditingId(null);
    setForm({
      payer: (MEMBERS as readonly string[]).includes(currentUser)
        ? (currentUser as Member)
        : MEMBERS[0],
      amount: "",
      memo: "",
      expenseDate: todayString(),
      targets: [...MEMBERS],
    });
    setNotice("");
    setFormOpen(true);
  };

  const openEditForm = (expense: SplitExpense) => {
    setEditingId(expense.id);
    setForm({
      payer: expense.payer as Member,
      amount: String(expense.amount),
      memo: expense.memo,
      expenseDate: expense.expense_date,
      targets: expense.targets.filter((t): t is Member =>
        (MEMBERS as readonly string[]).includes(t)
      ),
    });
    setNotice("");
    setFormOpen(true);
  };

  const toggleTarget = (member: Member) => {
    setForm((prev) => ({
      ...prev,
      targets: prev.targets.includes(member)
        ? prev.targets.filter((t) => t !== member)
        : MEMBERS.filter((m) => m === member || prev.targets.includes(m)),
    }));
  };

  const handleSave = async () => {
    if (busy) return;
    if (!amountNumber || amountNumber < 1) {
      setNotice("金額を入力してください");
      return;
    }
    if (form.targets.length === 0) {
      setNotice("割り勘の対象を1人以上選んでください");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const body = JSON.stringify({
        payer: form.payer,
        amount: amountNumber,
        memo: form.memo.trim(),
        expense_date: form.expenseDate,
        targets: form.targets,
      });
      if (editingId) {
        await apiFetch(`/api/split-expenses/${editingId}`, {
          method: "PATCH",
          body,
        });
        setNotice("立て替えを更新しました");
      } else {
        await apiFetch("/api/split-expenses", { method: "POST", body });
        setNotice("立て替えを追加しました");
      }
      setFormOpen(false);
      setEditingId(null);
      await fetchExpenses(true);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "保存に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (expense: SplitExpense) => {
    if (busy) return;
    const label = expense.memo || "この立て替え";
    if (!window.confirm(`「${label}」${yen(expense.amount)}を削除しますか？`)) {
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/api/split-expenses/${expense.id}`, {
        method: "DELETE",
      });
      setNotice("立て替えを削除しました");
      await fetchExpenses(true);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "削除に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  const handleSettle = async () => {
    if (busy || unsettled.length === 0 || !isLoggedIn) return;
    const transferText =
      transfers.length > 0
        ? transfers
            .map((t) => `${t.from} → ${t.to} ${yen(t.amount)}`)
            .join("\n")
        : "送金は不要です";
    if (
      !window.confirm(
        `未精算 ${unsettled.length}件・合計${yen(unsettledTotal)}を精算済みにしますか？\n\n${transferText}`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await apiFetch("/api/split-expenses/settle", { method: "POST" });
      setNotice("精算済みにしました。次はゼロから始まります");
      await fetchExpenses(true);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "精算に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  const renderExpense = (expense: SplitExpense) => {
    const share = sharePerTarget(expense.amount, expense.targets.length);
    const canEdit =
      isLoggedIn && !expense.settled_at && expense.payer === currentUser;
    return (
      <div
        key={expense.id}
        className="border-t border-gray-200 py-3 first:border-t-0 first:pt-0"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-bold text-black">
              {expense.memo || "（備考なし）"}
            </p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-gray-500">
              {formatDate(expense.expense_date)}・{expense.payer}が支払い
              <br />
              対象：{expense.targets.join("・")}（1人{yen(share)}）
              {expense.settled_at
                ? `・${formatSettledAt(expense.settled_at)} 精算済み`
                : ""}
            </p>
          </div>
          <p className="shrink-0 font-black text-black">{yen(expense.amount)}</p>
        </div>
        {canEdit && (
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => openEditForm(expense)}
              className="min-h-10 rounded-lg border border-gray-300 bg-white px-4 text-sm font-bold text-black disabled:opacity-50"
            >
              編集
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDelete(expense)}
              className="min-h-10 rounded-lg border border-gray-300 bg-white px-4 text-sm font-bold text-red-700 disabled:opacity-50"
            >
              削除
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="grid gap-3">
      {notice && !formOpen && (
        <p className="rounded-xl border border-yellow-300 bg-yellow-50 px-3 py-2.5 text-sm font-bold text-black">
          {notice}
        </p>
      )}
      {error && (
        <p className="rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm font-bold text-black">
          {error}
        </p>
      )}

      {/* 未精算サマリー */}
      <section className="rounded-2xl border border-gray-200 border-l-[6px] border-l-yellow-400 bg-white p-4">
        <p className="text-xs font-bold text-gray-500">未精算の合計</p>
        <p className="mt-1 text-[28px] font-black leading-none text-black">
          {yen(unsettledTotal)}
        </p>
        <div className="mt-3 border-t border-gray-200 pt-3">
          {loading ? (
            <p className="text-sm text-gray-500">読み込み中…</p>
          ) : unsettled.length === 0 ? (
            <p className="text-sm text-gray-500">
              未精算の立て替えはありません
            </p>
          ) : transfers.length === 0 ? (
            <p className="text-sm font-bold text-black">送金は不要です</p>
          ) : (
            <div className="grid gap-1.5">
              {transfers.map((t) => (
                <div
                  key={`${t.from}-${t.to}`}
                  className="flex items-center justify-between text-[15px] text-black"
                >
                  <span>
                    {t.from} → {t.to}
                  </span>
                  <b>{yen(t.amount)}</b>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <div className="grid grid-cols-3 gap-2 text-center">
        {MEMBERS.map((member) => (
          <div
            key={member}
            className="rounded-xl border border-gray-200 bg-white px-1 py-2.5"
          >
            <p className="text-[11px] text-gray-500">{member}が払った</p>
            <p className="mt-0.5 text-sm font-black text-black">
              {yen(paidByMember[member])}
            </p>
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={openAddForm}
        className="min-h-[52px] rounded-xl bg-yellow-400 text-base font-black text-black active:scale-[0.99]"
      >
        ＋ 立て替えを追加
      </button>

      {formOpen && (
        <section className="rounded-2xl border border-gray-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <h2 className="font-black text-black">
              {editingId ? "立て替えを編集" : "立て替えを追加"}
            </h2>
            <button
              type="button"
              aria-label="閉じる"
              onClick={() => setFormOpen(false)}
              className="min-h-10 min-w-10 rounded-full text-lg text-gray-500"
            >
              ×
            </button>
          </div>

          <div className="mt-3 grid min-w-0 gap-3 [&>*]:min-w-0">
            <div>
              <label htmlFor="split-payer" className={labelClass}>
                払った人
              </label>
              {editingId ? (
                <p className="flex min-h-12 items-center rounded-xl border border-gray-200 bg-gray-50 px-3 text-base font-bold text-black">
                  {form.payer}
                </p>
              ) : (
                <select
                  id="split-payer"
                  value={form.payer}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      payer: e.target.value as Member,
                    }))
                  }
                  className={inputClass}
                >
                  {MEMBERS.map((member) => (
                    <option key={member} value={member}>
                      {member}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label htmlFor="split-amount" className={labelClass}>
                金額（税込）
              </label>
              <input
                id="split-amount"
                inputMode="numeric"
                placeholder="例：18000"
                value={form.amount}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, amount: e.target.value }))
                }
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="split-memo" className={labelClass}>
                備考
              </label>
              <input
                id="split-memo"
                placeholder="例：ブレーキパッド"
                value={form.memo}
                maxLength={100}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, memo: e.target.value }))
                }
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="split-date" className={labelClass}>
                日付
              </label>
              <input
                id="split-date"
                type="date"
                value={form.expenseDate}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, expenseDate: e.target.value }))
                }
                className={`${inputClass} appearance-none`}
              />
            </div>
            <div>
              <p className={labelClass}>割り勘の対象</p>
              <div>
                {MEMBERS.map((member) => {
                  const checked = form.targets.includes(member);
                  return (
                    <button
                      key={member}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => toggleTarget(member)}
                      className="flex min-h-12 w-full items-center justify-between border-b border-gray-200 text-left text-base text-black"
                    >
                      <span>{member}</span>
                      <span
                        className={
                          checked
                            ? "font-black text-black"
                            : "font-bold text-gray-300"
                        }
                      >
                        ✓
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-center text-sm text-black">
              {form.targets.length}人で割り勘・1人 <b>{yen(perPerson)}</b>
              {remainder > 0 && (
                <span className="text-gray-500">
                  （端数{yen(remainder)}は払った人負担）
                </span>
              )}
            </p>
            {notice && (
              <p className="rounded-xl border border-yellow-300 bg-yellow-50 px-3 py-2.5 text-sm font-bold text-black">
                {notice}
              </p>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSave()}
              className="min-h-[52px] rounded-xl bg-yellow-400 text-base font-black text-black disabled:opacity-50"
            >
              {busy ? "保存中…" : "保存する"}
            </button>
          </div>
        </section>
      )}

      {/* 一覧 */}
      <section className="rounded-2xl border border-gray-200 bg-white p-4">
        <div className="mb-3 grid grid-cols-2 rounded-xl bg-gray-100 p-1 text-center text-sm font-bold">
          <button
            type="button"
            onClick={() => setView("unsettled")}
            className={`min-h-10 rounded-lg ${
              view === "unsettled" ? "bg-black text-white" : "text-gray-600"
            }`}
          >
            未精算（{unsettled.length}件）
          </button>
          <button
            type="button"
            onClick={() => setView("settled")}
            className={`min-h-10 rounded-lg ${
              view === "settled" ? "bg-black text-white" : "text-gray-600"
            }`}
          >
            精算済み（{settled.length}件）
          </button>
        </div>
        {loading ? (
          <p className="py-2 text-sm text-gray-500">読み込み中…</p>
        ) : view === "unsettled" ? (
          unsettled.length === 0 ? (
            <p className="py-2 text-sm text-gray-500">立て替えはありません</p>
          ) : (
            unsettled.map(renderExpense)
          )
        ) : settled.length === 0 ? (
          <p className="py-2 text-sm text-gray-500">
            精算済みの履歴はありません
          </p>
        ) : (
          settled.map(renderExpense)
        )}
      </section>

      <button
        type="button"
        disabled={busy || unsettled.length === 0 || !isLoggedIn}
        onClick={() => void handleSettle()}
        className="min-h-[52px] rounded-xl bg-black text-base font-black text-white disabled:opacity-40"
      >
        精算する
      </button>
      {!isLoggedIn && (
        <p className="text-center text-xs text-gray-500">
          追加と閲覧はログインなしでできます。編集・削除・精算はログインが必要です
        </p>
      )}
    </div>
  );
}
