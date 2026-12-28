"use client";
import React from "react";

const yen = (amount: number) => `${amount.toLocaleString("ja-JP")}円`;

export type DonutSegment = {
  label: string;
  color: string;
  amount: number;
};

/**
 * ドーナツグラフ。中心に名前と合計。
 * データが無いときはグレーの輪＋0円を表示する。
 */
export function Donut({
  segments,
  size,
  centerName,
}: {
  segments: DonutSegment[];
  size: number;
  centerName: string;
}) {
  const total = segments.reduce((sum, s) => sum + s.amount, 0);
  const stroke = Math.max(10, Math.round(size * 0.16));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const active = segments.filter((s) => s.amount > 0);
  const arcs = active.map((segment, index) => {
    const fraction = total > 0 ? segment.amount / total : 0;
    const before = active
      .slice(0, index)
      .reduce((sum, s) => sum + (total > 0 ? s.amount / total : 0), 0);
    return {
      ...segment,
      dash: fraction * circumference,
      offset: -before * circumference,
    };
  });

  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={
        total > 0
          ? `${centerName} 合計${yen(total)}（${active
              .map((s) => `${s.label} ${yen(s.amount)}`)
              .join("、")}）`
          : `${centerName} 0円`
      }
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#e5e7eb"
          strokeWidth={stroke}
        />
        {arcs.map((arc) => (
          <circle
            key={arc.label}
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={arc.color}
            strokeWidth={stroke}
            strokeDasharray={`${Math.max(
              arc.dash - (arcs.length > 1 ? 2 : 0),
              0
            )} ${circumference}`}
            strokeDashoffset={arc.offset}
          />
        ))}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="whitespace-nowrap text-[10px] font-bold leading-tight text-gray-500">
          {centerName}
        </span>
        <span className="whitespace-nowrap text-[11px] font-black leading-tight text-black">
          {yen(total)}
        </span>
      </div>
    </div>
  );
}
