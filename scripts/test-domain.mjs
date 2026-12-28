import assert from "node:assert/strict";
import {
  getDayStatus,
  paidBreakdownByMember,
  settlementRecordText,
  settlementSummary,
  settlementTransfers,
  sharePerTarget,
  splitBalances,
} from "../lib/domain.ts";

/* ---- 割り勘: 端数は払った人負担 ---- */
assert.equal(sharePerTarget(10000, 3), 3333);
assert.equal(sharePerTarget(7000, 2), 3500);

// たいしゅうが10,000円を3人分立て替え → 他2人は3,333円ずつ
let balances = splitBalances([
  { payer: "たいしゅう", amount: 10000, targets: ["けいた", "たいしゅう", "とうや"] },
]);
assert.deepEqual(balances, { けいた: -3333, たいしゅう: 6666, とうや: -3333 });
assert.deepEqual(settlementTransfers(balances), [
  { from: "けいた", to: "たいしゅう", amount: 3333 },
  { from: "とうや", to: "たいしゅう", amount: 3333 },
]);

// 対象2人だけ（払った人は対象外、端数あり）: けいたが1,001円を他2人分
balances = splitBalances([
  { payer: "けいた", amount: 1001, targets: ["たいしゅう", "とうや"] },
]);
assert.deepEqual(balances, { けいた: 1000, たいしゅう: -500, とうや: -500 });

// 複数件・対象が混在しても収支の合計は0で、送金は最大2件
balances = splitBalances([
  { payer: "けいた", amount: 18000, targets: ["けいた", "たいしゅう", "とうや"] },
  { payer: "たいしゅう", amount: 7000, targets: ["たいしゅう", "とうや"] },
  { payer: "とうや", amount: 999, targets: ["けいた", "とうや"] },
]);
assert.equal(balances.けいた + balances.たいしゅう + balances.とうや, 0);
const transfers = settlementTransfers(balances);
assert.ok(transfers.length <= 2);
for (const t of transfers) {
  balances[t.from] += t.amount;
  balances[t.to] -= t.amount;
}
assert.deepEqual(balances, { けいた: 0, たいしゅう: 0, とうや: 0 });

// 精算不要なケース
assert.deepEqual(
  settlementTransfers({ けいた: 0, たいしゅう: 0, とうや: 0 }),
  []
);

/* ---- 丸グラフの集計 ---- */
// 実データ相当: 車180,000（とうや・3人）、他180,000（たいしゅう・3人）、
// ドライバー6,000（とうや・たいしゅうととうや）
const chartExpenses = [
  { payer: "とうや", amount: 180000, targets: ["けいた", "たいしゅう", "とうや"] },
  { payer: "たいしゅう", amount: 180000, targets: ["けいた", "たいしゅう", "とうや"] },
  { payer: "とうや", amount: 6000, targets: ["たいしゅう", "とうや"] },
];
assert.deepEqual(paidBreakdownByMember(chartExpenses), {
  けいた: { threeWay: 0, personal: 0, total: 0 },
  たいしゅう: { threeWay: 180000, personal: 0, total: 180000 },
  // とうやは車180,000（3人対象）＋ドライバー6,000（個人向け）
  とうや: { threeWay: 180000, personal: 6000, total: 186000 },
});

/* ---- 精算サマリー（実データ3件で検算） ---- */
// 車180,000（とうや・3人対象）、ドライバー6,000（とうや・たいしゅう/とうや）、
// アイアン180,000（たいしゅう・けいた/たいしゅう）
const realExpenses = [
  { memo: "車", payer: "とうや", amount: 180000, targets: ["けいた", "たいしゅう", "とうや"] },
  { memo: "ドライバー", payer: "とうや", amount: 6000, targets: ["たいしゅう", "とうや"] },
  { memo: "アイアン", payer: "たいしゅう", amount: 180000, targets: ["けいた", "たいしゅう"] },
];
const summary = settlementSummary(realExpenses);
assert.equal(summary.count, 3);
assert.equal(summary.total, 366000);
assert.equal(summary.threeWayTotal, 180000);
assert.equal(summary.threeWayPerPerson, 60000);
assert.equal(summary.personalTotal, 186000);
assert.deepEqual(summary.members, [
  { member: "けいた", paid: 0, owed: 150000, balance: -150000 },
  { member: "たいしゅう", paid: 180000, owed: 153000, balance: 27000 },
  { member: "とうや", paid: 186000, owed: 63000, balance: 123000 },
]);
assert.deepEqual(summary.balances, splitBalances(realExpenses));
assert.deepEqual(summary.transfers, [
  { from: "けいた", to: "たいしゅう", amount: 27000 },
  { from: "けいた", to: "とうや", amount: 123000 },
]);

// 端数: 3人対象10,000円 → 1人3,333円、負担は払った人が端数込み
const remainderSummary = settlementSummary([
  { payer: "たいしゅう", amount: 10000, targets: ["けいた", "たいしゅう", "とうや"] },
]);
assert.equal(remainderSummary.threeWayPerPerson, 3333);
assert.deepEqual(
  remainderSummary.members.map((m) => m.owed),
  [3333, 3334, 3333]
);

// 空でも壊れない
assert.deepEqual(settlementSummary([]).transfers, []);
assert.equal(settlementSummary([]).total, 0);

/* ---- 精算記録テキスト ---- */
assert.equal(
  settlementRecordText(realExpenses, "2026/12/28 20:10"),
  [
    "【長谷川Times 精算記録】2026/12/28 20:10",
    "合計 366,000円（3件）",
    "3人対象 180,000円 → 1人 60,000円",
    "個人向け 186,000円",
    "・けいた 払った0円／負担150,000円／−150,000円",
    "・たいしゅう 払った180,000円／負担153,000円／+27,000円",
    "・とうや 払った186,000円／負担63,000円／+123,000円",
    "送金: けいた→たいしゅう 27,000円、けいた→とうや 123,000円",
    "明細: 車180,000円（とうや）／ドライバー6,000円（とうや）／アイアン180,000円（たいしゅう）",
  ].join("\n")
);

/* ---- 満車判定 ---- */
const day = new Date(2026, 11, 30);
const at = (h, m = 0, dayOffset = 0) =>
  new Date(2026, 11, 30 + dayOffset, h, m);

assert.equal(getDayStatus(day, []), "free");
assert.equal(
  getDayStatus(day, [{ start: at(9), end: at(17) }]),
  "partial"
);
// 1件で終日
assert.equal(
  getDayStatus(day, [{ start: at(0, 0, -1), end: at(0, 0, 1) }]),
  "full"
);
// 複数予約の合計で終日（隙間なし）
assert.equal(
  getDayStatus(day, [
    { start: at(0), end: at(9) },
    { start: at(9), end: at(18) },
    { start: at(18), end: at(0, 0, 1) },
  ]),
  "full"
);
// 複数予約でも隙間があれば一部空き
assert.equal(
  getDayStatus(day, [
    { start: at(0), end: at(9) },
    { start: at(10), end: at(0, 0, 1) },
  ]),
  "partial"
);
// 重なりがあっても二重に数えない
assert.equal(
  getDayStatus(day, [
    { start: at(0), end: at(12) },
    { start: at(6), end: at(18) },
  ]),
  "partial"
);
// 前日で終わる予約・翌日から始まる予約はその日にかからない
assert.equal(
  getDayStatus(day, [
    { start: at(10, 0, -1), end: at(0) },
    { start: at(0, 0, 1), end: at(10, 0, 1) },
  ]),
  "free"
);

console.log("domain tests passed");
