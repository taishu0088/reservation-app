"use client";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Calendar } from "@/components/ui/calendar";
import { getDayStatus, MEMBERS } from "@/lib/domain";
import SplitExpenses from "@/app/components/SplitExpenses";
import ConfirmSheet, {
  type ConfirmRequest,
} from "@/app/components/ConfirmSheet";

/**
 * 長谷川Times
 * ・予約／割り勘をタブで切り替える。ログインは名前選択＋パスワード（サーバー検証）
 * ・車は選択（select）で切り替え、カレンダーは範囲選択
 * ・予約重複は「同一車種」内のみ不可。過去日時は予約不可
 */

type Reservation = {
  id: string;
  user: string;
  car: string;
  start: Date;
  end: Date;
  createdAt: Date;
};

type ApiReservation = {
  id: string;
  user: string;
  car: string;
  start_time: string;
  end_time: string;
  created_at: string;
};

const CARS = ["HONDA オデッセイ RC1", "BMW 320i ツーリング (E91)"];

const toReservation = (r: ApiReservation): Reservation => ({
  id: r.id,
  user: r.user,
  car: r.car,
  start: new Date(r.start_time),
  end: new Date(r.end_time),
  createdAt: new Date(r.created_at),
});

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

const overlaps = (aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) =>
  aStart < bEnd && aEnd > bStart;

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
const formatDate = (date: Date) =>
  `${date.getMonth() + 1}/${date.getDate()}（${WEEKDAYS[date.getDay()]}）`;
const formatTime = (date: Date) =>
  `${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes()
  ).padStart(2, "0")}`;
const formatDateTime = (date: Date) =>
  `${formatDate(date)} ${formatTime(date)}`;
const formatRange = (start: Date, end: Date) =>
  start.toDateString() === end.toDateString()
    ? `${formatDate(start)} ${formatTime(start)}〜${formatTime(end)}`
    : `${formatDateTime(start)} 〜 ${formatDateTime(end)}`;
const formatDuration = (start: Date, end: Date) => {
  const minutes = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}分`;
  return rest === 0 ? `${hours}時間` : `${hours}時間${rest}分`;
};
const clockString = (date: Date) => formatTime(date);

const inputClass =
  "block w-full min-w-0 max-w-full min-h-12 rounded-xl border border-gray-300 bg-white px-3 text-base text-black focus:outline-none focus:ring-2 focus:ring-black";
const labelClass = "mb-1 block text-xs font-bold text-gray-500";
const cardClass = "rounded-2xl border border-gray-200 bg-white p-4";

export default function ReservationSystem() {
  const [tab, setTab] = useState<"reservation" | "split">("reservation");

  /* ================= ログイン ================= */
  const [currentUser, setCurrentUser] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState("");

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loginBusy) return;
    if (!currentUser || !password) {
      setLoginError("ユーザーとパスワードを入力してください");
      return;
    }
    setLoginBusy(true);
    setLoginError("");
    try {
      const data = await apiFetch("/api/login", {
        method: "POST",
        body: JSON.stringify({ name: currentUser, password }),
      });
      setCurrentUser(data.user);
      setIsLoggedIn(true);
      setPassword("");
      setShowPassword(false);
    } catch (e) {
      setIsLoggedIn(false);
      setLoginError(e instanceof Error ? e.message : "ログインに失敗しました");
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch("/api/session", { method: "DELETE" });
    } catch {
      // セッション削除に失敗しても画面上は未ログインにする
    }
    setIsLoggedIn(false);
    setCurrentUser("");
    setPassword("");
    setShowPassword(false);
    setHistoryOpen(false);
  };

  /* ================= 予約 ================= */
  const [selectedCar, setSelectedCar] = useState(CARS[0]);
  const [dateRange, setDateRange] = useState<{
    from: Date | undefined;
    to?: Date;
  }>({ from: undefined });
  const [borrowTime, setBorrowTime] = useState("10:00");
  const [returnTime, setReturnTime] = useState("12:00");
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [now, setNow] = useState(new Date());
  const [notice, setNotice] = useState("");
  const [reserving, setReserving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [lastBooked, setLastBooked] = useState<Reservation | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmRequest, setConfirmRequest] =
    useState<ConfirmRequest | null>(null);
  const [historyFilter, setHistoryFilter] = useState<"mine" | "all">("mine");
  const noticeRef = useRef<HTMLParagraphElement>(null);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
  }, []);

  useEffect(() => {
    if (notice) {
      noticeRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [notice]);

  const fetchReservations = useCallback(async (silent = false) => {
    try {
      const data = await apiFetch("/api/reservations");
      setReservations(
        (data.reservations as ApiReservation[]).map(toReservation)
      );
    } catch (e) {
      if (!silent) {
        showNotice(
          e instanceof Error ? e.message : "予約一覧の取得に失敗しました"
        );
      }
    }
  }, [showNotice]);

  useEffect(() => {
    try {
      localStorage.removeItem("hasegawa-times-reservations-v1");
    } catch {
      // 無視
    }
    void fetchReservations();
    // ログイン状態は端末ごとに保存され、リロードしても保持される。
    // 他の端末ではCookieがないのでログイン画面から始まる。
    apiFetch("/api/session")
      .then((data) => {
        if (data.user) {
          setCurrentUser(data.user);
          setIsLoggedIn(true);
        }
      })
      .catch(() => {
        // 未ログインのまま
      });

    const tick = setInterval(() => setNow(new Date()), 30_000);
    const refresh = setInterval(() => void fetchReservations(true), 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        setNow(new Date());
        void fetchReservations(true);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(tick);
      clearInterval(refresh);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [fetchReservations]);

  const filteredReservations = useMemo(
    () => reservations.filter((r) => r.car === selectedCar),
    [reservations, selectedCar]
  );

  const sortedReservations = useMemo(
    () =>
      [...filteredReservations]
        .filter((r) => {
          const endOfDay = new Date(r.end);
          endOfDay.setHours(23, 59, 59, 999);
          return now <= endOfDay;
        })
        .sort((a, b) => {
          const aActive = now >= a.start && now <= a.end;
          const bActive = now >= b.start && now <= b.end;
          if (aActive && !bActive) return -1;
          if (!aActive && bActive) return 1;
          return a.start.getTime() - b.start.getTime();
        }),
    [filteredReservations, now]
  );

  /* 自分の利用中／次の予約 */
  const myReservation = useMemo(() => {
    if (!isLoggedIn) return null;
    const mine = reservations
      .filter((r) => r.user === currentUser && r.end >= now)
      .sort((a, b) => a.start.getTime() - b.start.getTime());
    return mine.find((r) => now >= r.start && now <= r.end) ?? mine[0] ?? null;
  }, [reservations, isLoggedIn, currentUser, now]);
  const myIsActive =
    !!myReservation && now >= myReservation.start && now <= myReservation.end;

  /* 選択中の車の今の状態（1行） */
  const carStatusLine = useMemo(() => {
    const active = filteredReservations.find(
      (r) => now >= r.start && now <= r.end
    );
    const next = [...filteredReservations]
      .filter((r) => r.start > now)
      .sort((a, b) => a.start.getTime() - b.start.getTime())[0];
    if (active) {
      return `${active.user}が${formatTime(active.end)}まで利用中です`;
    }
    if (next) {
      return `今空いてます・次は${next.user} ${formatDateTime(next.start)}〜`;
    }
    return "今空いてます";
  }, [filteredReservations, now]);

  const dayStatus = useCallback(
    (date: Date) => {
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const target = new Date(date);
      target.setHours(0, 0, 0, 0);
      if (target < todayStart) return "free" as const;
      return getDayStatus(date, filteredReservations);
    },
    [filteredReservations]
  );

  const selectedStartEnd = useMemo(() => {
    if (!dateRange.from || !dateRange.to) return null;
    const start = new Date(dateRange.from);
    const [bh, bm] = borrowTime.split(":").map(Number);
    start.setHours(bh || 0, bm || 0, 0, 0);
    const end = new Date(dateRange.to);
    const [rh, rm] = returnTime.split(":").map(Number);
    end.setHours(rh || 0, rm || 0, 0, 0);
    return { start, end };
  }, [dateRange, borrowTime, returnTime]);

  const handleReserve = async () => {
    if (reserving) return;
    if (!isLoggedIn) {
      showNotice("予約するにはログインしてください");
      return;
    }
    if (!dateRange.from) {
      showNotice("カレンダーで借りる日を選んでください");
      return;
    }
    if (!dateRange.to || !selectedStartEnd) {
      showNotice("返す日もカレンダーで選んでください（同日なら同じ日をもう一度タップ）");
      return;
    }
    const { start, end } = selectedStartEnd;
    if (start < new Date()) {
      showNotice("過去の日時は予約できません。時刻を確認してください");
      return;
    }
    if (end <= start) {
      showNotice("返す日時は借りる日時より後にしてください");
      return;
    }
    if (filteredReservations.some((r) => overlaps(start, end, r.start, r.end))) {
      showNotice("その車はその時間すでに予約があります");
      return;
    }
    setReserving(true);
    setNotice("");
    try {
      const data = await apiFetch("/api/reservations", {
        method: "POST",
        body: JSON.stringify({
          car: selectedCar,
          start_time: start.toISOString(),
          end_time: end.toISOString(),
        }),
      });
      const booked = toReservation(data.reservation as ApiReservation);
      setLastBooked(booked);
      setDateRange({ from: undefined });
      await fetchReservations(true);
      showNotice(
        `予約しました：${booked.car} ${formatRange(booked.start, booked.end)}`
      );
    } catch (e) {
      showNotice(e instanceof Error ? e.message : "予約の保存に失敗しました");
    } finally {
      setReserving(false);
    }
  };

  const handleCancel = (reservation: Reservation) => {
    if (busyId) return;
    setConfirmRequest({
      title: "この予約をキャンセルしますか？",
      message: `${reservation.car}\n${formatRange(reservation.start, reservation.end)}`,
      confirmLabel: "キャンセルする",
      danger: true,
      onConfirm: () => doCancel(reservation),
    });
  };

  const doCancel = async (reservation: Reservation) => {
    if (busyId) return;
    setBusyId(reservation.id);
    try {
      await apiFetch(`/api/reservations/${reservation.id}`, {
        method: "DELETE",
      });
      setReservations((prev) => prev.filter((x) => x.id !== reservation.id));
      if (lastBooked?.id === reservation.id) setLastBooked(null);
      showNotice("予約をキャンセルしました");
    } catch (e) {
      showNotice(e instanceof Error ? e.message : "キャンセルに失敗しました");
      void fetchReservations(true);
    } finally {
      setBusyId(null);
    }
  };

  const handleReturn = (reservation: Reservation) => {
    if (busyId) return;
    setConfirmRequest({
      title: "車内を綺麗にしましたか？",
      message: "車内を綺麗にして返却してください。",
      confirmLabel: "返却する",
      onConfirm: () => doReturn(reservation),
    });
  };

  const doReturn = async (reservation: Reservation) => {
    if (busyId) return;
    setBusyId(reservation.id);
    try {
      const data = await apiFetch(`/api/reservations/${reservation.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "return" }),
      });
      const updated = toReservation(data.reservation as ApiReservation);
      setNow(new Date());
      setReservations((prev) =>
        prev.map((x) => (x.id === reservation.id ? updated : x))
      );
      showNotice("返却しました。ありがとうございました");
    } catch (e) {
      showNotice(e instanceof Error ? e.message : "返却処理に失敗しました");
      void fetchReservations(true);
    } finally {
      setBusyId(null);
    }
  };

  const handleExtend = async (reservation: Reservation, minutes: number) => {
    if (busyId) return;
    setBusyId(reservation.id);
    try {
      const data = await apiFetch(`/api/reservations/${reservation.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "extend", minutes }),
      });
      const updated = toReservation(data.reservation as ApiReservation);
      setReservations((prev) =>
        prev.map((x) => (x.id === reservation.id ? updated : x))
      );
      showNotice(
        `${minutes === 60 ? "1時間" : "30分"}延長しました（${formatTime(updated.end)}まで）`
      );
    } catch (e) {
      showNotice(e instanceof Error ? e.message : "延長処理に失敗しました");
      void fetchReservations(true);
    } finally {
      setBusyId(null);
    }
  };

  /* 予約完了後のカレンダー追加・共有 */
  const downloadIcs = (reservation: Reservation) => {
    const stamp = (date: Date) =>
      date.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Hasegawa Times//Reservation//JA",
      "BEGIN:VEVENT",
      `UID:${reservation.id}@hasegawa-times`,
      `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${stamp(reservation.start)}`,
      `DTEND:${stamp(reservation.end)}`,
      `SUMMARY:長谷川Times ${reservation.car}`,
      `DESCRIPTION:${reservation.user}の予約`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const url = URL.createObjectURL(
      new Blob([ics], { type: "text/calendar;charset=utf-8" })
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "hasegawa-times.ics";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const copyShareText = async (reservation: Reservation) => {
    const text = `【長谷川Times】${reservation.user}が${reservation.car}を予約しました\n${formatRange(reservation.start, reservation.end)}`;
    try {
      await navigator.clipboard.writeText(text);
      showNotice("共有文をコピーしました");
    } catch {
      showNotice(text);
    }
  };

  /* ================= 履歴 ================= */
  const historyReservations = useMemo(() => {
    const finished = reservations.filter((r) => r.end < now);
    const scoped =
      historyFilter === "mine"
        ? finished.filter((r) => r.user === currentUser)
        : finished;
    return [...scoped].sort((a, b) => b.start.getTime() - a.start.getTime());
  }, [reservations, now, historyFilter, currentUser]);

  const historyThisMonth = useMemo(() => {
    const inMonth = historyReservations.filter(
      (r) =>
        r.start.getFullYear() === now.getFullYear() &&
        r.start.getMonth() === now.getMonth()
    );
    const totalMinutes = inMonth.reduce(
      (sum, r) => sum + (r.end.getTime() - r.start.getTime()) / 60000,
      0
    );
    const hours = Math.floor(totalMinutes / 60);
    const minutes = Math.round(totalMinutes % 60);
    return {
      count: inMonth.length,
      label:
        hours === 0
          ? `${minutes}分`
          : minutes === 0
            ? `${hours}時間`
            : `${hours}時間${minutes}分`,
    };
  }, [historyReservations, now]);

  const historyGroups = useMemo(() => {
    const groups = new Map<string, Reservation[]>();
    for (const r of historyReservations) {
      const key = `${r.start.getFullYear()}年${r.start.getMonth() + 1}月`;
      const list = groups.get(key) ?? [];
      list.push(r);
      groups.set(key, list);
    }
    return [...groups.entries()];
  }, [historyReservations]);

  const reuseHistory = (reservation: Reservation) => {
    setSelectedCar(reservation.car);
    setBorrowTime(clockString(reservation.start));
    setReturnTime(clockString(reservation.end));
    setDateRange({ from: undefined });
    setHistoryOpen(false);
    setTab("reservation");
    showNotice(
      `${reservation.car} ${clockString(reservation.start)}〜${clockString(reservation.end)}を入れました。日付を選んでください`
    );
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /* ================= UI ================= */
  return (
    <div className="min-h-screen bg-gray-50 text-black">
      <div className="mx-auto grid w-full max-w-[560px] gap-3 px-4 pb-10 pt-5">
        {/* ヘッダー */}
        <header className="flex items-center justify-between gap-1.5">
          <h1 className="shrink-0 whitespace-nowrap text-[22px] font-black italic leading-none">
            長谷川{" "}
            <span className="rounded-md bg-yellow-400 px-1.5 py-0.5">Times</span>
          </h1>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="min-h-10 shrink-0 whitespace-nowrap rounded-full border border-black bg-white px-2.5 text-[13px] font-bold"
            >
              履歴
            </button>
            {isLoggedIn && (
              <>
                <span className="flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-full border border-gray-300 bg-white px-2 text-[13px] font-bold">
                  {currentUser}
                </span>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="min-h-10 shrink-0 whitespace-nowrap px-0.5 text-xs font-bold text-gray-500"
                >
                  ログアウト
                </button>
              </>
            )}
          </div>
        </header>

        {/* タブ */}
        <nav
          aria-label="画面切り替え"
          className="grid grid-cols-2 rounded-xl bg-gray-200 p-1 text-center text-[15px] font-black"
        >
          <button
            type="button"
            aria-pressed={tab === "reservation"}
            onClick={() => setTab("reservation")}
            className={`min-h-11 rounded-lg ${
              tab === "reservation" ? "bg-black text-white" : "text-gray-600"
            }`}
          >
            予約
          </button>
          <button
            type="button"
            aria-pressed={tab === "split"}
            onClick={() => setTab("split")}
            className={`min-h-11 rounded-lg ${
              tab === "split" ? "bg-black text-white" : "text-gray-600"
            }`}
          >
            割り勘
          </button>
        </nav>

        {/* ログイン（未ログイン時のみ） */}
        {!isLoggedIn && (
          <form onSubmit={handleLogin} className={cardClass}>
            <h2 className="font-black">ログイン</h2>
            <div className="mt-3 grid gap-3">
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-2">
              <div className="min-w-0">
                <label htmlFor="login-user" className={labelClass}>
                  ユーザー
                </label>
                <select
                  id="login-user"
                  value={currentUser}
                  onChange={(e) => setCurrentUser(e.target.value)}
                  className={inputClass}
                >
                  <option value="">ユーザー選択</option>
                  {MEMBERS.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label htmlFor="login-password" className={labelClass}>
                  パスワード
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    placeholder="パスワード"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`${inputClass} pr-16`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={
                      showPassword ? "パスワードを非表示" : "パスワードを表示"
                    }
                    className="absolute right-2 top-1/2 min-h-9 -translate-y-1/2 rounded-md border border-gray-300 bg-white px-2.5 text-xs font-bold"
                  >
                    {showPassword ? "非表示" : "表示"}
                  </button>
                </div>
              </div>
              </div>
              {loginError && (
                <p className="text-sm font-bold text-red-700">{loginError}</p>
              )}
              <button
                type="submit"
                disabled={loginBusy}
                className="min-h-[52px] rounded-xl bg-black text-base font-black text-white disabled:opacity-50"
              >
                {loginBusy ? "ログイン中…" : "ログイン"}
              </button>
            </div>
          </form>
        )}

        {tab === "split" ? (
          <SplitExpenses currentUser={currentUser} isLoggedIn={isLoggedIn} />
        ) : (
          <>
            {notice && (
              <p
                ref={noticeRef}
                className="whitespace-pre-wrap rounded-xl border border-yellow-300 bg-yellow-50 px-3 py-2.5 text-sm font-bold"
              >
                {notice}
              </p>
            )}

            {/* 自分の予約 */}
            {myReservation && (
              <section className="rounded-2xl border border-gray-200 border-l-[6px] border-l-yellow-400 bg-white p-4">
                <p className="text-xs font-black">
                  ▶ 自分の予約・{myIsActive ? "利用中" : "次の予約"}
                </p>
                <p className="mt-1.5 font-black">{myReservation.car}</p>
                <p className="mt-0.5 text-sm text-gray-600">
                  {formatRange(myReservation.start, myReservation.end)}
                  {myIsActive
                    ? `（あと${formatDuration(now, myReservation.end)}）`
                    : ""}
                </p>
                {myIsActive ? (
                  <>
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        disabled={busyId === myReservation.id}
                        onClick={() => void handleExtend(myReservation, 30)}
                        className="min-h-12 rounded-xl border border-gray-300 bg-white text-sm font-bold disabled:opacity-50"
                      >
                        ＋30分延長
                      </button>
                      <button
                        type="button"
                        disabled={busyId === myReservation.id}
                        onClick={() => void handleExtend(myReservation, 60)}
                        className="min-h-12 rounded-xl border border-gray-300 bg-white text-sm font-bold disabled:opacity-50"
                      >
                        ＋1時間延長
                      </button>
                      <button
                        type="button"
                        disabled={busyId === myReservation.id}
                        onClick={() => void handleReturn(myReservation)}
                        className="min-h-12 rounded-xl bg-black text-sm font-black text-white disabled:opacity-50"
                      >
                        返却する
                      </button>
                    </div>
                    <p className="mt-2.5 text-xs text-gray-500">
                      車内を綺麗にして返却してください
                    </p>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={busyId === myReservation.id}
                    onClick={() => void handleCancel(myReservation)}
                    className="mt-3 min-h-11 rounded-xl border border-gray-300 bg-white px-4 text-sm font-bold text-red-700 disabled:opacity-50"
                  >
                    キャンセル
                  </button>
                )}
              </section>
            )}

            {/* 予約フォーム */}
            <section className={cardClass}>
              <h2 className="font-black">予約</h2>
              <div className="mt-3">
                <label htmlFor="car-select" className={labelClass}>
                  車を選択
                </label>
                <select
                  id="car-select"
                  value={selectedCar}
                  onChange={(e) => setSelectedCar(e.target.value)}
                  className={inputClass}
                >
                  {CARS.map((car) => (
                    <option key={car} value={car}>
                      {car}
                    </option>
                  ))}
                </select>
                <p className="mt-2 whitespace-nowrap text-[13px] font-bold">
                  {carStatusLine}
                </p>
              </div>

              <p className="mt-4 text-center text-sm text-gray-600">
                △ 一部空き　× 満車
              </p>
              <div className="flex justify-center">
                <Calendar
                  mode="range"
                  selected={dateRange}
                  onSelect={(range) => {
                    setDateRange(range ?? { from: undefined });
                    setNotice("");
                  }}
                  disabled={(date) => {
                    const todayStart = new Date();
                    todayStart.setHours(0, 0, 0, 0);
                    return date < todayStart;
                  }}
                  modifiers={{
                    past: (date) => {
                      const todayStart = new Date();
                      todayStart.setHours(0, 0, 0, 0);
                      return date < todayStart;
                    },
                    start: (d) =>
                      !!dateRange.from &&
                      d.toDateString() === dateRange.from.toDateString(),
                    end: (d) =>
                      !!dateRange.to &&
                      d.toDateString() === dateRange.to.toDateString(),
                    range: (d) => {
                      if (!dateRange.from || !dateRange.to) return false;
                      const ds = new Date(d);
                      ds.setHours(0, 0, 0, 0);
                      const fs = new Date(dateRange.from);
                      fs.setHours(0, 0, 0, 0);
                      const ts = new Date(dateRange.to);
                      ts.setHours(0, 0, 0, 0);
                      return ds > fs && ds < ts;
                    },
                    full: (d) => dayStatus(d) === "full",
                    partial: (d) => dayStatus(d) === "partial",
                    todayMark: (d) =>
                      d.toDateString() === new Date().toDateString(),
                  }}
                  modifiersClassNames={{
                    start: "day-selected",
                    end: "day-selected",
                    range: "day-range",
                    full: "day-full",
                    partial: "day-partial",
                    past: "day-past",
                    todayMark: "day-today",
                  }}
                />
              </div>

              <div className="mt-2 grid grid-cols-2 gap-2 [&>*]:min-w-0">
                <div>
                  <label htmlFor="borrow-time" className={labelClass}>
                    借りる時刻
                  </label>
                  <input
                    id="borrow-time"
                    type="time"
                    step={900}
                    value={borrowTime}
                    onChange={(e) => setBorrowTime(e.target.value)}
                    className={`${inputClass} appearance-none`}
                  />
                </div>
                <div>
                  <label htmlFor="return-time" className={labelClass}>
                    返す時刻
                  </label>
                  <input
                    id="return-time"
                    type="time"
                    step={900}
                    value={returnTime}
                    onChange={(e) => setReturnTime(e.target.value)}
                    className={`${inputClass} appearance-none`}
                  />
                </div>
              </div>

              <p className="mt-3 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-center text-sm">
                {selectedStartEnd ? (
                  <>
                    <b>{formatRange(selectedStartEnd.start, selectedStartEnd.end)}</b>
                    ・{selectedCar}（
                    {formatDuration(selectedStartEnd.start, selectedStartEnd.end)}）
                  </>
                ) : dateRange.from ? (
                  "返す日もカレンダーで選んでください"
                ) : (
                  "カレンダーで日付を選んでください"
                )}
              </p>

              <button
                type="button"
                disabled={reserving}
                onClick={() => void handleReserve()}
                className="mt-3 min-h-[52px] w-full rounded-xl bg-yellow-400 text-base font-black text-black disabled:opacity-50"
              >
                {reserving ? "予約中…" : "予約する"}
              </button>

              {lastBooked && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => downloadIcs(lastBooked)}
                    className="min-h-11 rounded-xl border border-gray-300 bg-white text-sm font-bold"
                  >
                    カレンダーに追加
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyShareText(lastBooked)}
                    className="min-h-11 rounded-xl border border-gray-300 bg-white text-sm font-bold"
                  >
                    共有文をコピー
                  </button>
                </div>
              )}
            </section>

            {/* 予約一覧 */}
            <section className={cardClass}>
              <h2 className="font-black">予約一覧（{selectedCar}）</h2>
              {sortedReservations.length === 0 ? (
                <p className="mt-2 text-sm text-gray-500">予約はありません</p>
              ) : (
                <div className="mt-2 grid gap-2">
                  {sortedReservations.map((r) => {
                    const isBefore = now < r.start;
                    const isActive = now >= r.start && now <= r.end;
                    const isFinished = now > r.end;
                    return (
                      <div
                        key={r.id}
                        className={`flex items-center justify-between gap-3 rounded-xl border border-gray-200 p-3 ${
                          isActive ? "border-l-[6px] border-l-yellow-400" : ""
                        } ${isFinished ? "bg-gray-50 text-gray-400" : "bg-white"}`}
                      >
                        <div className="min-w-0 text-sm leading-relaxed">
                          <p>
                            利用者：<b>{r.user}</b>
                            {isActive && (
                              <span className="ml-2 font-black">▶ 利用中</span>
                            )}
                            {isFinished && (
                              <span className="ml-2">✓ 利用終了</span>
                            )}
                          </p>
                          <p>{formatRange(r.start, r.end)}</p>
                          {isActive && r.user === currentUser && (
                            <p className="text-xs text-gray-500">
                              車内を綺麗にして返却してください
                            </p>
                          )}
                        </div>
                        {isLoggedIn &&
                          r.user === currentUser &&
                          isBefore && (
                            <button
                              type="button"
                              disabled={busyId === r.id}
                              onClick={() => void handleCancel(r)}
                              className="min-h-11 shrink-0 rounded-xl border border-gray-300 bg-white px-3.5 text-sm font-bold text-red-700 disabled:opacity-50"
                            >
                              キャンセル
                            </button>
                          )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* 履歴シート */}
      {historyOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="借りた履歴"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40"
          onClick={() => setHistoryOpen(false)}
        >
          <div
            className="max-h-[86dvh] w-full max-w-[560px] overflow-y-auto rounded-t-3xl bg-white p-4 pb-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-gray-300" />
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black">借りた履歴</h2>
              <button
                type="button"
                aria-label="閉じる"
                onClick={() => setHistoryOpen(false)}
                className="min-h-10 min-w-10 rounded-full text-lg text-gray-500"
              >
                ×
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 rounded-xl bg-gray-100 p-1 text-center text-sm font-bold">
              <button
                type="button"
                disabled={!isLoggedIn}
                onClick={() => setHistoryFilter("mine")}
                className={`min-h-10 rounded-lg disabled:opacity-40 ${
                  historyFilter === "mine"
                    ? "bg-black text-white"
                    : "text-gray-600"
                }`}
              >
                自分
              </button>
              <button
                type="button"
                onClick={() => setHistoryFilter("all")}
                className={`min-h-10 rounded-lg ${
                  historyFilter === "all"
                    ? "bg-black text-white"
                    : "text-gray-600"
                }`}
              >
                全員
              </button>
            </div>
            {!isLoggedIn && (
              <p className="mt-2 text-xs text-gray-500">
                ログインすると自分の履歴だけでも見られます
              </p>
            )}

            <div className="mt-3 flex items-center justify-between rounded-xl border border-yellow-300 bg-yellow-50 px-3.5 py-3 text-sm">
              <span>今月</span>
              <b>
                {historyThisMonth.count}回・合計{historyThisMonth.label}
              </b>
            </div>

            {historyGroups.length === 0 ? (
              <p className="py-6 text-center text-sm text-gray-500">
                履歴はまだありません
              </p>
            ) : (
              historyGroups.map(([month, list]) => (
                <div key={month} className="mt-4">
                  <p className="text-xs font-black text-gray-500">{month}</p>
                  <div>
                    {list.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-3 border-b border-gray-200 py-3"
                      >
                        <div className="min-w-0 text-sm leading-relaxed">
                          <p className="[word-break:keep-all]">
                            <b className="whitespace-nowrap">
                              {formatDate(r.start)}
                            </b>{" "}
                            {r.car}
                            {historyFilter === "all" && (
                              <span className="whitespace-nowrap text-gray-500">
                                ・{r.user}
                              </span>
                            )}
                          </p>
                          <p className="text-gray-500">
                            {formatRange(r.start, r.end)}・
                            {formatDuration(r.start, r.end)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => reuseHistory(r)}
                          className="min-h-10 shrink-0 rounded-full border border-gray-300 bg-white px-3 text-xs font-bold"
                        >
                          もう一度
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
      <ConfirmSheet
        request={confirmRequest}
        onClose={() => setConfirmRequest(null)}
      />
    </div>
  );
}
