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

export type PaidBreakdown = {
  /** 対象が3人全員の立て替えで払った分 */
  threeWay: number;
  /** 対象が2人以下の立て替えで払った分 */
  personal: number;
  total: number;
};

/**
 * 丸グラフ用: メンバーごとに、未精算で払った合計を
 * 「3人対象」と「個人向け（対象2人以下）」に分けて集計する。
 */
export const paidBreakdownByMember = (
  expenses: SplitExpenseLike[]
): Record<Member, PaidBreakdown> => {
  const breakdown = Object.fromEntries(
    MEMBERS.map((member) => [member, { threeWay: 0, personal: 0, total: 0 }])
  ) as Record<Member, PaidBreakdown>;
  for (const expense of expenses) {
    if (!isMember(expense.payer)) continue;
    const targets = expense.targets.filter(isMember);
    if (targets.length === 0) continue;
    const entry = breakdown[expense.payer];
    if (targets.length === MEMBERS.length) {
      entry.threeWay += expense.amount;
    } else {
      entry.personal += expense.amount;
    }
    entry.total += expense.amount;
  }
  return breakdown;
};

export type MemberSettlement = {
  member: Member;
  /** 払った合計 */
  paid: number;
  /** 負担額（端数は払った人負担、splitBalances と一致） */
  owed: number;
  /** 収支（払った − 負担。プラス＝受け取る、マイナス＝払う） */
  balance: number;
};

export type SettlementSummary = {
  count: number;
  total: number;
  /** 対象が3人全員の立て替えの合計 */
  threeWayTotal: number;
  /** 3人対象分の1人あたり（切り捨て） */
  threeWayPerPerson: number;
  /** 対象が2人以下の立て替えの合計 */
  personalTotal: number;
  members: MemberSettlement[];
  balances: Record<Member, number>;
  transfers: Transfer[];
};

/**
 * 精算サマリー。対象の立て替え集合について、合計・3人対象の1人あたり・
 * メンバーごとの払った／負担／収支・送金案をまとめて計算する。
 * 負担額の端数ルールは splitBalances と同じ（端数は払った人負担）。
 */
export const settlementSummary = (
  expenses: SplitExpenseLike[]
): SettlementSummary => {
  const paid: Record<Member, number> = { けいた: 0, たいしゅう: 0, とうや: 0 };
  const owed: Record<Member, number> = { けいた: 0, たいしゅう: 0, とうや: 0 };
  let count = 0;
  let total = 0;
  let threeWayTotal = 0;
  let personalTotal = 0;
  for (const expense of expenses) {
    if (!isMember(expense.payer)) continue;
    const targets = expense.targets.filter(isMember);
    if (targets.length === 0) continue;
    count += 1;
    total += expense.amount;
    if (targets.length === MEMBERS.length) {
      threeWayTotal += expense.amount;
    } else {
      personalTotal += expense.amount;
    }
    paid[expense.payer] += expense.amount;
    const share = sharePerTarget(expense.amount, targets.length);
    let owedByOthers = 0;
    for (const target of targets) {
      if (target === expense.payer) continue;
      owed[target] += share;
      owedByOthers += share;
    }
    // 払った人自身の負担（端数込み）
    owed[expense.payer] += expense.amount - owedByOthers;
  }
  const balances = Object.fromEntries(
    MEMBERS.map((member) => [member, paid[member] - owed[member]])
  ) as Record<Member, number>;
  return {
    count,
    total,
    threeWayTotal,
    threeWayPerPerson: sharePerTarget(threeWayTotal, MEMBERS.length),
    personalTotal,
    members: MEMBERS.map((member) => ({
      member,
      paid: paid[member],
      owed: owed[member],
      balance: balances[member],
    })),
    balances,
    transfers: settlementTransfers(balances),
  };
};

const yenText = (amount: number) => `${amount.toLocaleString("ja-JP")}円`;
const signedYenText = (amount: number) =>
  amount > 0 ? `+${yenText(amount)}` : amount < 0 ? `−${yenText(-amount)}` : yenText(0);

export type SettlementRecordExpense = SplitExpenseLike & { memo?: string };

/**
 * 精算記録のテキスト（コピー／LINE共有用）。
 * dateLabel は「2026/12/28 20:10」のような表示用文字列を渡す。
 */
export const settlementRecordText = (
  expenses: SettlementRecordExpense[],
  dateLabel: string,
  title = "精算記録"
): string => {
  const summary = settlementSummary(expenses);
  const lines = [
    `【長谷川Times ${title}】${dateLabel}`,
    `合計 ${yenText(summary.total)}（${summary.count}件）`,
    `3人対象 ${yenText(summary.threeWayTotal)} → 1人 ${yenText(summary.threeWayPerPerson)}`,
    `個人向け ${yenText(summary.personalTotal)}`,
    ...summary.members.map(
      (m) =>
        `・${m.member} 払った${yenText(m.paid)}／負担${yenText(m.owed)}／${signedYenText(m.balance)}`
    ),
    summary.transfers.length > 0
      ? `送金: ${summary.transfers
          .map((t) => `${t.from}→${t.to} ${yenText(t.amount)}`)
          .join("、")}`
      : "送金: 不要",
    `明細: ${expenses
      .map((e) => `${e.memo || "（備考なし）"}${yenText(e.amount)}（${e.payer}）`)
      .join("／")}`,
  ];
  return lines.join("\n");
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
