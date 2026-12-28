/**
 * クライアント／サーバー共通の純粋な計算ロジック。
 * 割り勘の負担額・送金案と、カレンダーの満車判定をここに集約する。
 */

export const MEMBERS = ["けいた", "たいしゅう", "とうや"] as const;
export type Member = (typeof MEMBERS)[number];

export const isMember = (value: unknown): value is Member =>
  typeof value === "string" && (MEMBERS as readonly string[]).includes(value);

/* ================= 割り勘 ================= */

export type SplitExpenseLike = {
  payer: string;
  amount: number;
  targets: string[];
};

/**
 * 対象者1人あたりの負担額（切り捨て）。
 * 端数は払った人が負担するので、払った人以外の対象者はこの額だけ払う。
 */
export const sharePerTarget = (amount: number, targetCount: number): number =>
  targetCount > 0 ? Math.floor(amount / targetCount) : 0;

/**
 * 各自の収支（プラス＝受け取る側、マイナス＝払う側）。
 * 払った人の負担額は「金額 − 他の対象者の負担合計」で、端数も含む。
 * 払った人が対象に含まれない場合も、端数は払った人の負担になる。
 */
export const splitBalances = (
  expenses: SplitExpenseLike[]
): Record<Member, number> => {
  const balances: Record<Member, number> = {
    けいた: 0,
    たいしゅう: 0,
    とうや: 0,
  };
  for (const expense of expenses) {
    if (!isMember(expense.payer)) continue;
    const targets = expense.targets.filter(isMember);
    if (targets.length === 0) continue;
    const share = sharePerTarget(expense.amount, targets.length);
    balances[expense.payer] += expense.amount;
    let owedByOthers = 0;
    for (const target of targets) {
      if (target === expense.payer) continue;
      balances[target] -= share;
      owedByOthers += share;
    }
    // 払った人自身の負担（端数込み）
    balances[expense.payer] -= expense.amount - owedByOthers;
  }
  return balances;
};

export type Transfer = { from: Member; to: Member; amount: number };

/** 収支から、最小手数の送金案を作る（3人なら最大2件）。 */
export const settlementTransfers = (
  balances: Record<Member, number>
): Transfer[] => {
  const debtors = MEMBERS.filter((m) => balances[m] < 0).map((m) => ({
    member: m,
    remaining: -balances[m],
  }));
  const creditors = MEMBERS.filter((m) => balances[m] > 0).map((m) => ({
    member: m,
    remaining: balances[m],
  }));
  const transfers: Transfer[] = [];
  let d = 0;
  let c = 0;
  while (d < debtors.length && c < creditors.length) {
    const amount = Math.min(debtors[d].remaining, creditors[c].remaining);
    if (amount > 0) {
      transfers.push({
        from: debtors[d].member,
        to: creditors[c].member,
        amount,
      });
    }
    debtors[d].remaining -= amount;
    creditors[c].remaining -= amount;
    if (debtors[d].remaining === 0) d += 1;
    if (creditors[c].remaining === 0) c += 1;
  }
  return transfers;
};

/* ================= カレンダーの空き判定 ================= */

export type TimeInterval = { start: Date; end: Date };
export type DayStatus = "free" | "partial" | "full";

/**
 * 対象日の空き状況。複数予約の合計で終日埋まっている場合も full になるよう、
 * その日にかかる区間をマージしてカバレッジを測る。
 */
export const getDayStatus = (
  date: Date,
  intervals: TimeInterval[]
): DayStatus => {
  const dayStart = new Date(date);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);

  const clipped = intervals
    .filter((r) => r.start < dayEnd && r.end > dayStart)
    .map((r) => ({
      start: Math.max(r.start.getTime(), dayStart.getTime()),
      end: Math.min(r.end.getTime(), dayEnd.getTime()),
    }))
    .sort((a, b) => a.start - b.start);

  if (clipped.length === 0) return "free";

  let coveredUntil = clipped[0].start;
  let coveredMs = 0;
  for (const interval of clipped) {
    const from = Math.max(interval.start, coveredUntil);
    if (interval.end > from) {
      coveredMs += interval.end - from;
      coveredUntil = interval.end;
    }
  }
  const dayMs = dayEnd.getTime() - dayStart.getTime();
  return coveredMs >= dayMs ? "full" : "partial";
};
