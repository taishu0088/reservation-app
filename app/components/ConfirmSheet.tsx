"use client";
import React from "react";

/**
 * アプリ内の確認シート。
 * window.confirm はアプリ内ブラウザで表示されないことがあるため使わない。
 */
export type ConfirmRequest = {
  title: string;
  message?: string;
  /** メッセージとボタンの間に差し込む追加UI（精算時のシェアボタン等） */
  extra?: React.ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
};

export default function ConfirmSheet({
  request,
  onClose,
}: {
  request: ConfirmRequest | null;
  onClose: () => void;
}) {
  if (!request) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40"
      role="dialog"
      aria-modal="true"
      aria-label={request.title}
      onClick={onClose}
    >
      <div
        className="max-h-[88dvh] w-full max-w-[560px] overflow-y-auto rounded-t-3xl bg-white px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-gray-300" />
        <h2 className="text-lg font-black text-black">{request.title}</h2>
        {request.message && (
          <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-gray-600">
            {request.message}
          </p>
        )}
        {request.extra && <div className="mt-4">{request.extra}</div>}
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[52px] rounded-xl bg-gray-100 text-base font-black text-black active:scale-[0.99]"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              void request.onConfirm();
            }}
            className={`min-h-[52px] rounded-xl text-base font-black text-white active:scale-[0.99] ${
              request.danger ? "bg-red-700" : "bg-black"
            }`}
          >
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
