"use client";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  MEMBERS,
  paidBreakdownByMember,
  settlementSummary,
  settlementTransfers,
  sharePerTarget,
  splitBalances,
  type Member,
} from "@/lib/domain";
import ConfirmSheet, {
  type ConfirmRequest,
} from "@/app/components/ConfirmSheet";
import { Donut } from "@/app/components/DonutChart";
import {
  SettlementShareButtons,
  SettlementSummaryView,
} from "@/app/components/SettlementRecord";

/** 丸グラフの色（全グラフ共通） */
const THREE_WAY_COLOR = "#f5c400";
const PERSONAL_COLOR = "#7d8aa0";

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
    year: "numeric",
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

/** 精算確認シート内のシェアボタン（コピー成功表示もシート内に出す） */
function SettleShareInSheet({ expenses }: { expenses: SplitExpense[] }) {
  const [sheetNotice, setSheetNotice] = useState("");
  return (
    <div>
      <p className="mb-2 text-xs font-bold text-gray-500">
        この精算記録をシェア
      </p>
      <SettlementShareButtons
        expenses={expenses}
        dateLabel={formatSettledAt(new Date().toISOString())}
        title="精算案"
        onNotice={setSheetNotice}
      />
      {sheetNotice && (
        <p className="mt-2 rounded-xl border border-yellow-300 bg-yellow-50 px-3 py-2 text-sm font-bold text-black">
          {sheetNotice}
        </p>
      )}
    </div>
  );
}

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
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmRequest, setConfirmRequest] =
    useState<ConfirmRequest | null>(null);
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
  const transfers = useMemo(
    () => settlementTransfers(splitBalances(unsettled)),
    [unsettled]
  );

  /* 丸グラフ: 名前ごとに1つ、3人対象／個人向けの2分割 */
  const paidBreakdown = useMemo(
    () => paidBreakdownByMember(unsettled),
    [unsettled]
  );

  /* 選択して精算（未精算の行だけ選択できる） */
  const selectedExpenses = useMemo(
    () => unsettled.filter((e) => selectedIds.includes(e.id)),
    [unsettled, selectedIds]
  );
  const selectedTotal = selectedExpenses.reduce(
    (sum, e) => sum + e.amount,
    0
  );
  const toggleSelected = (id: string) =>
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );

  /* 精算履歴: 精算した日時ごとにグループ化（新しい順） */
  const settledGroups = useMemo(() => {
    const groups = new Map<string, SplitExpense[]>();
    for (const expense of settled) {
      if (!expense.settled_at) continue;
      const list = groups.get(expense.settled_at) ?? [];
      list.push(expense);
      groups.set(expense.settled_at, list);
    }
    return [...groups.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [settled]);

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

  const handleDelete = (expense: SplitExpense) => {
    if (busy) return;
    const label = expense.memo || "この立て替え";
    setConfirmRequest({
      title: "この立て替えを削除しますか？",
      message: `「${label}」${yen(expense.amount)}（${expense.payer}が支払い）`,
      confirmLabel: "削除する",
      danger: true,
      onConfirm: () => doDelete(expense),
    });
  };

  const doDelete = async (expense: SplitExpense) => {
    if (busy) return;
    setBusy(true);
    try {
      await apiFetch(`/api/split-expenses/${expense.id}`, {
        method: "DELETE",
      });
      setNotice("立て替えを削除しました");
      setSelectedIds((prev) => prev.filter((id) => id !== expense.id));
      await fetchExpenses(true);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "削除に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  const signedYen = (amount: number) =>
    amount > 0 ? `+${yen(amount)}` : amount < 0 ? `−${yen(-amount)}` : yen(0);

  /** 精算確認シート用のサマリー文（件数・合計・1人あたり・メンバー別・送金案） */
  const settleSummaryText = (list: SplitExpense[]) => {
    const summary = settlementSummary(list);
    return [
      `${summary.count}件・合計${yen(summary.total)}`,
      `3人対象 ${yen(summary.threeWayTotal)} → 1人 ${yen(summary.threeWayPerPerson)}`,
      `個人向け ${yen(summary.personalTotal)}`,
      "",
      ...summary.members.map(
        (m) =>
          `${m.member} 払った${yen(m.paid)}／負担${yen(m.owed)}／${signedYen(m.balance)}`
      ),
      "",
      summary.transfers.length > 0
        ? summary.transfers
            .map((t) => `${t.from} → ${t.to} ${yen(t.amount)}`)
            .join("\n")
        : "送金は不要です",
    ].join("\n");
  };

  /** ids が空なら全部精算、あれば選択した分だけ精算 */
  const requestSettle = (list: SplitExpense[]) => {
    if (busy || list.length === 0 || !isLoggedIn) return;
    const isAll = list.length === unsettled.length;
    setConfirmRequest({
      title: isAll
        ? "全部精算済みにしますか？"
        : "選択した分を精算済みにしますか？",
      message: settleSummaryText(list),
      extra: <SettleShareInSheet expenses={list} />,
      confirmLabel: "精算済みにする",
      onConfirm: () => doSettle(isAll ? [] : list.map((e) => e.id)),
    });
  };

  const doSettle = async (ids: string[]) => {
    if (busy || !isLoggedIn) return;
    setBusy(true);
    try {
      const data = await apiFetch("/api/split-expenses/settle", {
        method: "POST",
        body: JSON.stringify(ids.length > 0 ? { ids } : {}),
      });
      setNotice(
        `${data.settledCount}件を精算済みにしました。精算済みタブで履歴が見られます`
      );
      setSelectedIds([]);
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
    const selectable = !expense.settled_at;
    const selected = selectedIds.includes(expense.id);
    return (
      <div
        key={expense.id}
        className="border-t border-gray-200 py-3 first:border-t-0 first:pt-0"
      >
        <div className="flex items-start gap-2.5">
          {selectable && (
            <button
              type="button"
              role="checkbox"
              aria-checked={selected}
              aria-label={`${expense.memo || "立て替え"}を精算対象に選択`}
              onClick={() => toggleSelected(expense.id)}
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 text-sm font-black ${
                selected
                  ? "border-black bg-black text-white"
                  : "border-gray-300 bg-white text-transparent"
              }`}
            >
              ✓
            </button>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold text-black">
              {expense.memo || "（備考なし）"}
            </p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-gray-500">
              {formatDate(expense.expense_date)}・{expense.payer}が支払い
              <br />
              対象：{expense.targets.join("・")}（1人{yen(share)}）
            </p>
          </div>
          <p className="shrink-0 whitespace-nowrap font-black text-black">
            {yen(expense.amount)}
          </p>
        </div>
        {canEdit && (
          <div className="mt-2 flex gap-2 pl-[38px]">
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

      {/* 丸グラフ: 名前ごとに1つ（3人対象=黄色／個人向け=青グレー） */}
      <section className="rounded-2xl border border-gray-200 bg-white p-4">
        <h2 className="text-sm font-black text-black">誰がいくら払ってるか</h2>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {MEMBERS.map((member) => {
            const breakdown = paidBreakdown[member];
            return (
              <div
                key={member}
                className="flex min-w-0 flex-col items-center rounded-xl border border-gray-200 bg-white px-1.5 py-3"
              >
                <Donut
                  size={92}
                  centerName={member}
                  segments={[
                    {
                      label: "3人対象",
                      color: THREE_WAY_COLOR,
                      amount: breakdown.threeWay,
                    },
                    {
                      label: "個人向け",
                      color: PERSONAL_COLOR,
                      amount: breakdown.personal,
                    },
                  ]}
                />
                <div className="mt-2.5 grid w-full gap-1.5 text-[11px]">
                  <div className="whitespace-nowrap">
                    <span
                      className="mr-1 inline-block h-2.5 w-2.5 rounded-full align-[-1px]"
                      style={{ backgroundColor: THREE_WAY_COLOR }}
                    />
                    <span className="font-bold text-black">3人対象</span>
                    <br />
                    <span className="pl-3.5 font-black text-black">
                      {yen(breakdown.threeWay)}
                    </span>
                  </div>
                  <div className="whitespace-nowrap">
                    <span
                      className="mr-1 inline-block h-2.5 w-2.5 rounded-full align-[-1px]"
                      style={{ backgroundColor: PERSONAL_COLOR }}
                    />
                    <span className="font-bold text-black">個人向け</span>
                    <br />
                    <span className="pl-3.5 font-black text-black">
                      {yen(breakdown.personal)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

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
            <>
              <div className="mb-1 flex items-center justify-between">
                <p className="text-xs text-gray-500">
                  チェックした分だけ精算できます
                </p>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(unsettled.map((e) => e.id))
                    }
                    className="min-h-9 whitespace-nowrap rounded-full border border-gray-300 bg-white px-2.5 text-xs font-bold text-black"
                  >
                    全て選択
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="min-h-9 whitespace-nowrap rounded-full border border-gray-300 bg-white px-2.5 text-xs font-bold text-black"
                  >
                    選択解除
                  </button>
                </div>
              </div>
              {unsettled.map(renderExpense)}
            </>
          )
        ) : settled.length === 0 ? (
          <p className="py-2 text-sm text-gray-500">
            精算済みの履歴はありません
          </p>
        ) : (
          settledGroups.map(([settledAt, list]) => (
            <div
              key={settledAt}
              className="mt-4 rounded-xl border border-gray-200 p-3 first:mt-0"
            >
              <p className="rounded-lg bg-gray-100 px-3 py-2 text-[13px] font-black text-black">
                {formatSettledAt(settledAt)} 精算・{list.length}件・合計
                {yen(list.reduce((sum, e) => sum + e.amount, 0))}
              </p>
              <div className="mt-3">
                <SettlementSummaryView expenses={list} />
              </div>
              <div className="mt-3">
                <SettlementShareButtons
                  expenses={list}
                  dateLabel={formatSettledAt(settledAt)}
                  title="精算記録"
                  onNotice={setNotice}
                />
              </div>
              <p className="mt-3 text-xs font-bold text-gray-500">明細</p>
              <div>{list.map(renderExpense)}</div>
            </div>
          ))
        )}
      </section>

      {view === "unsettled" && unsettled.length > 0 && (
        <section className="rounded-2xl border border-gray-200 bg-white p-4">
          <h2 className="text-sm font-black text-black">
            今の精算案を共有
            <span className="ml-2 text-xs font-bold text-gray-500">
              {selectedExpenses.length > 0
                ? `選択した${selectedExpenses.length}件`
                : `未精算全部${unsettled.length}件`}
            </span>
          </h2>
          <div className="mt-3">
            <SettlementSummaryView
              expenses={
                selectedExpenses.length > 0 ? selectedExpenses : unsettled
              }
            />
          </div>
          <div className="mt-3">
            <SettlementShareButtons
              expenses={
                selectedExpenses.length > 0 ? selectedExpenses : unsettled
              }
              dateLabel={formatSettledAt(new Date().toISOString())}
              title="精算案"
              onNotice={setNotice}
            />
          </div>
        </section>
      )}

      {view === "unsettled" && (
        <>
          <button
            type="button"
            disabled={busy || selectedExpenses.length === 0 || !isLoggedIn}
            onClick={() => requestSettle(selectedExpenses)}
            className="min-h-[52px] whitespace-nowrap rounded-xl bg-yellow-400 px-3 text-[15px] font-black text-black disabled:opacity-40"
          >
            選択した{selectedExpenses.length}件・{yen(selectedTotal)}を精算
          </button>
          <button
            type="button"
            disabled={busy || unsettled.length === 0 || !isLoggedIn}
            onClick={() => requestSettle(unsettled)}
            className="min-h-[52px] whitespace-nowrap rounded-xl bg-black px-3 text-[15px] font-black text-white disabled:opacity-40"
          >
            全部精算する（{unsettled.length}件・{yen(unsettledTotal)}）
          </button>
        </>
      )}
      {!isLoggedIn && view === "unsettled" && (
        <p className="text-center text-xs text-gray-500">
          追加と閲覧はログインなしでできます。編集・削除・精算はログインが必要です
        </p>
      )}
      <ConfirmSheet
        request={confirmRequest}
        onClose={() => setConfirmRequest(null)}
      />
    </div>
  );
}
