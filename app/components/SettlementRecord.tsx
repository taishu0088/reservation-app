"use client";
import React, { useMemo, useState } from "react";
import {
  settlementRecordText,
  settlementSummary,
  type SettlementRecordExpense,
} from "@/lib/domain";

const yen = (amount: number) => `${amount.toLocaleString("ja-JP")}円`;
const signedYen = (amount: number) =>
  amount > 0 ? `+${yen(amount)}` : amount < 0 ? `−${yen(-amount)}` : yen(0);

export type RecordExpense = SettlementRecordExpense;

/** 精算サマリー表示（合計・1人あたり・メンバー別・送金案） */
export function SettlementSummaryView({
  expenses,
}: {
  expenses: RecordExpense[];
}) {
  const summary = useMemo(() => settlementSummary(expenses), [expenses]);
  return (
    <div className="grid gap-2.5">
      <div className="grid gap-1 text-sm text-black">
        <p className="flex items-baseline justify-between">
          <span className="text-gray-500">合計（{summary.count}件）</span>
          <b className="text-lg font-black">{yen(summary.total)}</b>
        </p>
        <p className="flex items-baseline justify-between">
          <span className="text-gray-500">3人対象 {yen(summary.threeWayTotal)}</span>
          <span>
            1人 <b className="font-black">{yen(summary.threeWayPerPerson)}</b>
          </span>
        </p>
        <p className="flex items-baseline justify-between">
          <span className="text-gray-500">個人向け</span>
          <b className="font-black">{yen(summary.personalTotal)}</b>
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border border-gray-200">
        <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-3 bg-gray-100 px-3 py-1.5 text-[11px] font-bold text-gray-500">
          <span>名前</span>
          <span className="text-right">払った</span>
          <span className="text-right">負担</span>
          <span className="text-right">収支</span>
        </div>
        {summary.members.map((m) => (
          <div
            key={m.member}
            className="grid grid-cols-[1fr_auto_auto_auto] gap-x-3 border-t border-gray-100 px-3 py-2 text-[13px] text-black"
          >
            <span className="whitespace-nowrap font-bold">{m.member}</span>
            <span className="whitespace-nowrap text-right">{yen(m.paid)}</span>
            <span className="whitespace-nowrap text-right">{yen(m.owed)}</span>
            <span className="whitespace-nowrap text-right font-black">
              {signedYen(m.balance)}
            </span>
          </div>
        ))}
      </div>
      <p className="-mt-1 text-[11px] text-gray-500">
        収支はプラスが受け取る分、マイナスが払う分です
      </p>

      <div className="grid gap-1 text-sm text-black">
        <p className="text-xs font-bold text-gray-500">送金</p>
        {summary.transfers.length === 0 ? (
          <p className="font-bold">送金は不要です</p>
        ) : (
          summary.transfers.map((t) => (
            <p
              key={`${t.from}-${t.to}`}
              className="flex items-baseline justify-between"
            >
              <span>
                {t.from} → {t.to}
              </span>
              <b className="font-black">{yen(t.amount)}</b>
            </p>
          ))
        )}
      </div>
    </div>
  );
}

/* ================= 記録の共有 ================= */

const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // clipboard API が使えない環境向けフォールバック
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
};

/** 精算記録カードを Canvas に描いて PNG Blob にする */
const drawRecordCard = async (
  expenses: RecordExpense[],
  dateLabel: string,
  title: string
): Promise<Blob | null> => {
  const summary = settlementSummary(expenses);
  const width = 1080;
  const pad = 72;
  const detailText = expenses
    .map((e) => `${e.memo || "（備考なし）"}${yen(e.amount)}（${e.payer}）`)
    .join("／");

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // 明細の折り返し行数を先に測る
  const detailFont = "40px sans-serif";
  ctx.font = detailFont;
  const maxDetailWidth = width - pad * 2;
  const detailLines: string[] = [];
  let line = "";
  for (const ch of detailText) {
    if (ctx.measureText(line + ch).width > maxDetailWidth && line) {
      detailLines.push(line);
      line = ch;
    } else {
      line += ch;
    }
  }
  if (line) detailLines.push(line);

  const transferLines =
    summary.transfers.length > 0
      ? summary.transfers.map((t) => `${t.from} → ${t.to}`)
      : ["送金は不要です"];
  const height =
    150 + // タイトル帯
    110 + // 合計
    64 * 2 + // 3人対象・個人向け
    56 + // 表見出し
    72 * summary.members.length +
    48 +
    64 * transferLines.length +
    56 +
    56 * detailLines.length +
    pad;
  canvas.width = width;
  canvas.height = height;

  // 背景と黄色アクセント
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#f5c400";
  ctx.fillRect(0, 0, width, 24);
  ctx.fillRect(pad, 64, 14, 64);

  ctx.fillStyle = "#000000";
  ctx.textBaseline = "alphabetic";
  ctx.font = "900 52px sans-serif";
  ctx.fillText(`長谷川Times ${title}`, pad + 36, 118);
  ctx.font = "40px sans-serif";
  ctx.fillStyle = "#6b7280";
  ctx.textAlign = "right";
  ctx.fillText(dateLabel, width - pad, 118);
  ctx.textAlign = "left";

  let y = 150;
  const row = (
    label: string,
    value: string,
    opts: { bold?: boolean; size?: number; labelColor?: string } = {}
  ) => {
    const size = opts.size ?? 44;
    y += size + 20;
    ctx.font = `${opts.bold ? "900" : "400"} ${size}px sans-serif`;
    ctx.fillStyle = opts.labelColor ?? "#6b7280";
    ctx.fillText(label, pad, y);
    ctx.fillStyle = "#000000";
    ctx.font = `900 ${size}px sans-serif`;
    ctx.textAlign = "right";
    ctx.fillText(value, width - pad, y);
    ctx.textAlign = "left";
  };

  row(`合計（${summary.count}件）`, yen(summary.total), { size: 56 });
  row(
    `3人対象 ${yen(summary.threeWayTotal)}`,
    `1人 ${yen(summary.threeWayPerPerson)}`
  );
  row("個人向け", yen(summary.personalTotal));

  // メンバー別テーブル
  y += 36;
  ctx.fillStyle = "#f3f4f6";
  ctx.fillRect(pad, y, width - pad * 2, 56);
  ctx.fillStyle = "#6b7280";
  ctx.font = "700 32px sans-serif";
  const colPaid = width - pad - 470;
  const colOwed = width - pad - 240;
  const colBalance = width - pad;
  ctx.fillText("名前", pad + 20, y + 40);
  ctx.textAlign = "right";
  ctx.fillText("払った", colPaid, y + 40);
  ctx.fillText("負担", colOwed, y + 40);
  ctx.fillText("収支", colBalance - 20, y + 40);
  ctx.textAlign = "left";
  y += 56;
  for (const m of summary.members) {
    y += 72;
    ctx.fillStyle = "#000000";
    ctx.font = "700 42px sans-serif";
    ctx.fillText(m.member, pad + 20, y - 16);
    ctx.font = "400 42px sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(yen(m.paid), colPaid, y - 16);
    ctx.fillText(yen(m.owed), colOwed, y - 16);
    ctx.font = "900 42px sans-serif";
    ctx.fillText(signedYen(m.balance), colBalance - 20, y - 16);
    ctx.textAlign = "left";
    ctx.strokeStyle = "#e5e7eb";
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(width - pad, y);
    ctx.stroke();
  }

  y += 48;
  ctx.fillStyle = "#6b7280";
  ctx.font = "700 34px sans-serif";
  ctx.fillText("送金", pad, y);
  if (summary.transfers.length === 0) {
    y += 64;
    ctx.fillStyle = "#000000";
    ctx.font = "700 44px sans-serif";
    ctx.fillText("送金は不要です", pad, y);
  } else {
    for (const t of summary.transfers) {
      row(`${t.from} → ${t.to}`, yen(t.amount), { labelColor: "#000000" });
    }
  }

  y += 56;
  ctx.fillStyle = "#6b7280";
  ctx.font = "700 34px sans-serif";
  ctx.fillText("明細", pad, y);
  ctx.fillStyle = "#000000";
  ctx.font = detailFont;
  for (const detailLine of detailLines) {
    y += 56;
    ctx.fillText(detailLine, pad, y);
  }

  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
};

const shareOrDownloadImage = async (
  blob: Blob,
  fileName: string
): Promise<"shared" | "downloaded" | "cancelled"> => {
  const file = new File([blob], fileName, { type: "image/png" });
  const nav = navigator as Navigator & {
    canShare?: (data: { files: File[] }) => boolean;
    share?: (data: { files: File[]; title?: string }) => Promise<void>;
  };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    try {
      await nav.share({ files: [file], title: "長谷川Times 精算記録" });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        return "cancelled";
      }
      // 共有に失敗したらダウンロードに落とす
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "downloaded";
};

/** コピー／画像を保存／LINEに送る の3ボタン */
export function SettlementShareButtons({
  expenses,
  dateLabel,
  title = "精算記録",
  onNotice,
}: {
  expenses: RecordExpense[];
  dateLabel: string;
  title?: string;
  onNotice: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const text = useMemo(
    () => settlementRecordText(expenses, dateLabel, title),
    [expenses, dateLabel, title]
  );

  const handleCopy = async () => {
    const ok = await copyText(text);
    onNotice(
      ok
        ? "精算記録をコピーしました"
        : "コピーできませんでした。長押しで選択してコピーしてください"
    );
  };

  const handleImage = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const blob = await drawRecordCard(expenses, dateLabel, title);
      if (!blob) {
        onNotice("画像を作れませんでした");
        return;
      }
      const result = await shareOrDownloadImage(
        blob,
        `hasegawa-times-settlement.png`
      );
      if (result === "downloaded") {
        onNotice("精算記録の画像を保存しました");
      } else if (result === "shared") {
        onNotice("精算記録の画像を共有しました");
      }
    } catch {
      onNotice("画像の保存に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  const buttonClass =
    "flex min-h-11 items-center justify-center whitespace-nowrap rounded-xl border border-gray-300 bg-white px-2 text-[13px] font-bold text-black active:scale-[0.99] disabled:opacity-50";

  return (
    <div className="grid grid-cols-3 gap-2">
      <button type="button" onClick={() => void handleCopy()} className={buttonClass}>
        コピー
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleImage()}
        className={buttonClass}
      >
        {busy ? "作成中…" : "画像を保存"}
      </button>
      <a
        href={`https://line.me/R/share?text=${encodeURIComponent(text)}`}
        target="_blank"
        rel="noreferrer"
        className={buttonClass}
      >
        LINEに送る
      </a>
    </div>
  );
}
