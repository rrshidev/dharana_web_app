"use client";

import { useEffect, useRef, useState } from "react";

function StepImage({ src, alt }: { src: string | null; alt: string }) {
  const [stage, setStage] = useState<0 | 1 | 2>(0);
  const resolved = (() => {
    if (!src || stage === 2) return null;
    if (stage === 1) {
      if (/\.(jpg|jpeg)(\?|$)/i.test(src)) return src.replace(/\.(jpg|jpeg)(\?|$)/i, ".png$2");
      return null;
    }
    return src;
  })();
  if (!resolved) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-night-soft/30 text-muted">
        <span className="text-6xl">🧘</span>
      </div>
    );
  }
  return (
    <img
      src={resolved}
      alt={alt}
      className="h-full w-full object-contain"
      onError={() => {
        if (stage === 0 && src && /\.(jpg|jpeg)(\?|$)/i.test(src)) setStage(1);
        else setStage(2);
      }}
    />
  );
}
import type { PracticeAsanaStep } from "@/lib/api/timer";
import type { Locale } from "@/lib/i18n/settings";
import {
  isTabHidden,
  notify,
  playGong,
  playNudge,
  requestNotificationPermission,
  unlockAudio,
  vibrate,
} from "./timer-alerts";

export type TimerMode = "idle" | "asana" | "rest" | "compensation" | "paused";

export interface TimerScreenLabels {
  title: string;
  ready: string;
  modeAsana: string;
  modeRest: string;
  modeCompensation: string;
  modePaused: string;
  start: string;
  reset: string;
  pause: string;
  resume: string;
  next: string;
  stop: string;
  completeTitle: string;
  completeCount: string;
  completeDuration: string;
  again: string;
  close: string;
  indexOf: string;
  soundToggle: string;
  notifyAsana: string;
  notifyRest: string;
  notifyComplete: string;
  secShort: string;
  minShort: string;
}

interface Summary {
  count: number;
  durationSeconds: number;
}

interface Props {
  asanas: PracticeAsanaStep[];
  startSessionId: number | null;
  locale: Locale;
  labels: TimerScreenLabels;
  guestMode?: boolean;
  onCompleted?: (summary: Summary) => void;
  onExit: () => void;
  onRestart: () => void;
}

function fmtTime(total: number): string {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function fmtDuration(total: number, labels: TimerScreenLabels): string {
  const m = Math.floor(total / 60);
  return m > 0 ? `${m} ${labels.minShort}` : `${total} ${labels.secShort}`;
}

export function TimerScreen({
  asanas,
  startSessionId,
  locale,
  labels,
  guestMode = false,
  onCompleted,
  onExit,
  onRestart,
}: Props) {
  const stepName = (step: PracticeAsanaStep): string =>
    locale === "en" ? step.name_en || step.name : step.name_ru || step.name;
  const [mode, setMode] = useState<TimerMode>("idle");
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [total, setTotal] = useState(0);
  const [completed, setCompleted] = useState<string[]>([]);
  const [durations, setDurations] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState(false);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastTickRef = useRef<number>(0);
  const stateRef = useRef({ mode, running, paused, currentIndex, remaining, total, completed, durations });
  stateRef.current = { mode, running, paused, currentIndex, remaining, total, completed, durations };

  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(false);
  useEffect(() => {
    const stored = localStorage.getItem("dharana_timer_muted");
    const next = stored === "1";
    setMuted(next);
    mutedRef.current = next;
  }, []);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    localStorage.setItem("dharana_timer_muted", next ? "1" : "0");
  };

  const lastNudgeRef = useRef(0);

  const stopTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const beginPhase = (nextMode: TimerMode, seconds: number) => {
    stopTimer();
    setMode(nextMode);
    setRemaining(seconds);
    setTotal(seconds);
    setRunning(true);
    setPaused(false);
    lastTickRef.current = Date.now();
    timerRef.current = setInterval(tick, 250);
  };

  const tick = () => {
    const st = stateRef.current;
    if (!st.running || st.paused) return;
    const now = Date.now();
    const elapsed = Math.floor((now - lastTickRef.current) / 1000);
    if (elapsed < 1) return;
    lastTickRef.current = now;

    let nextRemaining = st.remaining - elapsed;
    if (nextRemaining < 0) nextRemaining = 0;
    setRemaining(nextRemaining);

    if (!mutedRef.current && st.mode === "asana" && nextRemaining <= 3 && nextRemaining > 0) {
      if (nextRemaining !== lastNudgeRef.current) {
        lastNudgeRef.current = nextRemaining;
        playNudge();
      }
    }

    if (nextRemaining <= 0) {
      stopTimer();
      handlePhaseComplete();
    }
  };

  const handlePhaseComplete = () => {
    const st = stateRef.current;
    const hidden = isTabHidden();
    if (st.mode === "asana") {
      const idx = st.currentIndex;
      const step = asanas[idx];
      if (!step) return;
      const newCompleted = [...st.completed, step.name];
      const newDurations = {
        ...st.durations,
        [step.name]: (st.durations[step.name] ?? 0) + step.duration_seconds,
      };
      setCompleted(newCompleted);
      setDurations(newDurations);

      if (idx < asanas.length - 1) {
        if (!mutedRef.current) playGong();
        if (hidden) notify(labels.notifyRest, stepName(step));
        if (hidden) vibrate([120, 60, 120]);
        beginPhase("rest", step.rest_seconds);
      } else {
        if (!mutedRef.current) playGong();
        if (hidden) notify(labels.notifyComplete);
        if (hidden) vibrate(300);
        beginPhase("compensation", 10);
      }
    } else if (st.mode === "rest") {
      const nextIndex = st.currentIndex + 1;
      const next = asanas[nextIndex];
      if (next) {
        if (!mutedRef.current) playGong();
        if (hidden) notify(labels.notifyAsana, stepName(next));
        if (hidden) vibrate([120, 60, 120]);
        setCurrentIndex(nextIndex);
        beginPhase("asana", next.duration_seconds);
      } else {
        if (!mutedRef.current) playGong();
        if (hidden) notify(labels.notifyComplete);
        if (hidden) vibrate(300);
        beginPhase("compensation", 10);
      }
    } else if (st.mode === "compensation") {
      stopTimer();
      setRunning(false);
      setMode("idle");
      if (!mutedRef.current) playGong();
      if (hidden) notify(labels.notifyComplete);
      if (hidden) vibrate(300);
      void saveAndSummarize(st.completed, st.durations);
    }
  };

  const saveAndSummarize = async (
    asanasPracticed: string[],
    asanaDurations: Record<string, number>,
  ) => {
    const restSeconds = asanas[0]?.rest_seconds ?? 15;
    const totalSeconds = Object.values(asanaDurations).reduce((a, b) => a + b, 0);
    const summaryRes: Summary = {
      count: asanasPracticed.length,
      durationSeconds: totalSeconds,
    };
    if (guestMode) {
      setSummary(summaryRes);
      onCompleted?.(summaryRes);
      return;
    }
    setSaving(true);
    setError(false);
    try {
      const res = await fetch(`/api/practice/${startSessionId}/complete`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          asanas_practiced: asanasPracticed,
          asana_durations: asanaDurations,
          rest_seconds: restSeconds,
        }),
      });
      if (!res.ok) setError(true);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
      setSummary(summaryRes);
    }
  };

  const handleStart = () => {
    if (asanas.length === 0) return;
    if (!mutedRef.current) {
      unlockAudio();
      playGong();
    }
    requestNotificationPermission();
    lastNudgeRef.current = -1;
    setCurrentIndex(0);
    setCompleted([]);
    setDurations({});
    setSummary(null);
    beginPhase("asana", asanas[0].duration_seconds);
  };

  const handlePause = () => {
    stopTimer();
    setPaused(true);
    setMode("paused");
  };

  const handleResume = () => {
    beginPhase(stateRef.current.mode === "rest" ? "rest" : "asana", stateRef.current.remaining);
  };

  const handleReset = () => {
    stopTimer();
    setMode("idle");
    setRunning(false);
    setPaused(false);
    setCurrentIndex(0);
    setRemaining(0);
    setTotal(0);
    setCompleted([]);
    setDurations({});
  };

  const handleSkip = () => {
    const st = stateRef.current;
    if (!st.running || st.paused) return;
    stopTimer();
    handlePhaseComplete();
  };

  const handleStop = () => {
    stopTimer();
    setMode("idle");
    setRunning(false);
    setPaused(false);
    const st = stateRef.current;
    if (st.completed.length > 0) {
      void saveAndSummarize(st.completed, st.durations);
    }
  };

  useEffect(() => stopTimer, []);

  const modeLabel =
    mode === "asana"
      ? labels.modeAsana
      : mode === "rest"
        ? labels.modeRest
        : mode === "compensation"
          ? labels.modeCompensation
          : mode === "paused"
            ? labels.modePaused
            : labels.ready;

  const strokeClass =
    mode === "asana" ? "text-accent-ink" : mode === "rest" ? "text-emerald-400" : mode === "compensation" ? "text-indigo-400" : "text-muted";

  const progress = total > 0 ? (total - remaining) / total : 0;
  const circumference = 2 * Math.PI * 90;

  const currentStep = asanas[currentIndex] ?? null;
  const nextStep = asanas[currentIndex + 1] ?? null;
  // During rest show upcoming asana; during compensation keep neutral/restorative placeholder.
  const displayStep = mode === "rest" ? (nextStep ?? currentStep) : currentStep;
  const currentName = displayStep ? stepName(displayStep) : (mode === "compensation" ? (locale === "en" ? "Compensation / Rest" : "Компенсация / отдых") : "");
  const currentImage = displayStep?.image_url ?? null;
  const displayDuration = displayStep?.duration_seconds ?? null;

  return (
    <div className="mx-auto flex max-w-md flex-col px-6 py-8">
      <h1 className="text-center text-lg font-semibold">{labels.title}</h1>

      {summary ? (
        <div className="mt-12 flex flex-col items-center text-center">
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-400">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-10 w-10" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="m5 13 4 4L19 7" />
            </svg>
          </span>
          <h2 className="mt-6 text-2xl font-semibold tracking-tight">{labels.completeTitle}</h2>
          <p className="mt-2 text-sm text-muted">
            {labels.completeCount.replace("{count}", String(summary.count))} ·{" "}
            {labels.completeDuration.replace("{duration}", fmtDuration(summary.durationSeconds, labels))}
          </p>
          {error && <p className="mt-3 text-sm text-rose-400">Saving failed</p>}
          <div className="mt-8 flex w-full flex-col gap-3">
            <button
              type="button"
              onClick={() => {
                onRestart();
              }}
              className="h-12 w-full rounded-full bg-accent text-sm font-semibold text-accent-on transition-opacity hover:opacity-90"
            >
              {labels.again}
            </button>
            <button
              type="button"
              onClick={onExit}
              className="h-12 w-full rounded-full border border-night-line text-sm font-medium text-muted transition-colors hover:text-ink"
            >
              {labels.close}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="mt-6 overflow-hidden rounded-2xl border border-night-line bg-night/60">
            <div className="relative aspect-[4/5] w-full bg-night-soft/30 sm:aspect-[4/3]">
              <StepImage
                key={`${mode}-${currentIndex}-${currentImage ?? "none"}`}
                src={currentImage}
                alt={currentName}
              />
              <div className="absolute left-3 top-3 rounded-full bg-black/45 px-3 py-1 text-xs font-medium text-white backdrop-blur">
                {labels.indexOf.replace("{current}", String(Math.min(currentIndex + 1 + (mode === "rest" ? 1 : 0), asanas.length))).replace("{total}", String(asanas.length))}
              </div>
              <div className={`absolute right-3 top-3 rounded-full px-3 py-1 text-xs font-medium backdrop-blur ${mode === "rest" ? "bg-emerald-500/20 text-emerald-200" : mode === "compensation" ? "bg-indigo-500/20 text-indigo-200" : "bg-black/45 text-white"}`}>
                {modeLabel}
              </div>
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent px-4 pb-4 pt-16">
                <p className="text-xs uppercase tracking-wide text-white/70">
                  {mode === "rest" ? (locale === "en" ? "Next" : "Далее") : mode === "compensation" ? (locale === "en" ? "Recovery" : "Восстановление") : (locale === "en" ? "Current pose" : "Текущая асана")}
                </p>
                <p className="mt-1 text-xl font-semibold tracking-tight text-white">{currentName || "—"}</p>
                {displayDuration ? (
                  <p className="mt-1 text-sm text-white/80 tabular-nums">{displayDuration} {labels.secShort}</p>
                ) : null}
              </div>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-center gap-5">
            <div className="relative h-28 w-28 shrink-0">
              <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90">
                <circle cx="100" cy="100" r="90" fill="none" stroke="currentColor" strokeWidth="10" className="text-night-line" />
                <circle
                  cx="100"
                  cy="100"
                  r="90"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={circumference * (1 - progress)}
                  className={strokeClass}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <p className={`text-3xl font-light tabular-nums ${strokeClass}`}>{fmtTime(remaining)}</p>
              </div>
            </div>
            <div className="min-w-0 text-left">
              <p className={`text-sm font-medium ${strokeClass}`}>{modeLabel}</p>
              <p className="mt-1 text-sm text-muted">
                {labels.indexOf.replace("{current}", String(currentIndex + 1)).replace("{total}", String(asanas.length))}
              </p>
              <p className="mt-1 text-xs text-muted">{mode === "rest" ? (locale === "en" ? "Rest, then next pose starts automatically" : "Отдых, затем следующая асана начнётся автоматически") : mode === "compensation" ? (locale === "en" ? "Finish gently" : "Мягкое завершение практики") : (locale === "en" ? "Follow the pace and breathe calmly" : "Следуйте темпу и дышите спокойно")}</p>
            </div>
          </div>

          <div className="mt-8 flex justify-center gap-6">
            <button
              type="button"
              onClick={toggleMute}
              title={labels.soundToggle}
              className="flex flex-col items-center gap-1.5 text-muted transition-colors hover:text-ink"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-full border border-night-line bg-night-soft/40">
                {muted ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
                    <path d="M11 5 6 9H2v6h4l5 4z" />
                    <line x1="16" y1="9" x2="22" y2="15" />
                    <line x1="22" y1="9" x2="16" y2="15" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden>
                    <path d="M11 5 6 9H2v6h4l5 4z" />
                    <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                    <path d="M18 6a8.5 8.5 0 0 1 0 12" />
                  </svg>
                )}
              </span>
              <span className="text-[11px]">{labels.soundToggle}</span>
            </button>
            {running && !paused && (
              <button
                type="button"
                onClick={handleStop}
                className="flex flex-col items-center gap-1.5 text-muted transition-colors hover:text-ink"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-night-line bg-night-soft/40">
                  <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5" aria-hidden>
                    <rect x="7" y="7" width="10" height="10" rx="1.5" />
                  </svg>
                </span>
                <span className="text-[11px]">{labels.stop}</span>
              </button>
            )}
            <button
              type="button"
              onClick={running ? (paused ? handleResume : handlePause) : handleStart}
              className="flex flex-col items-center gap-1.5 text-muted transition-colors hover:text-ink"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent text-accent-on">
                {running ? (
                  paused ? (
                    <svg viewBox="0 0 24 24" fill="currentColor" className="h-8 w-8" aria-hidden>
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" fill="currentColor" className="h-8 w-8" aria-hidden>
                      <rect x="6" y="5" width="4" height="14" rx="1" />
                      <rect x="14" y="5" width="4" height="14" rx="1" />
                    </svg>
                  )
                ) : (
                  <svg viewBox="0 0 24 24" fill="currentColor" className="h-8 w-8" aria-hidden>
                    <path d="M8 5v14l11-7z" />
                  </svg>
                )}
              </span>
              <span className="text-[11px]">{running ? (paused ? labels.resume : labels.pause) : labels.start}</span>
            </button>
            {running && !paused && (
              <button
                type="button"
                onClick={handleSkip}
                className="flex flex-col items-center gap-1.5 text-muted transition-colors hover:text-ink"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-night-line bg-night-soft/40">
                  <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5" aria-hidden>
                    <path d="M6 5v14l9-7zM16 5h2v14h-2z" />
                  </svg>
                </span>
                <span className="text-[11px]">{labels.next}</span>
              </button>
            )}
          </div>

          <div className="mt-8 flex max-h-64 flex-col gap-1.5 overflow-y-auto">
            {asanas.map((step, index) => {
              const isCompleted = completed.includes(step.name);
              const isCurrent =
                index === currentIndex && (mode === "asana" || mode === "paused");
              return (
                <div
                  key={`${index}-${step.name}`}
                  className={`flex items-center gap-3 rounded-xl border px-3.5 py-2.5 ${
                    isCurrent
                      ? "border-accent/50 bg-accent/10"
                      : isCompleted
                        ? "border-emerald-400/30 bg-emerald-400/5"
                        : "border-night-line bg-night/60"
                  }`}
                >
                  <span
                    className={`text-lg ${
                      isCompleted
                        ? "text-emerald-400"
                        : isCurrent
                          ? "text-accent-ink"
                          : "text-muted/50"
                    }`}
                  >
                    {isCompleted ? "✓" : isCurrent ? "▶" : "○"}
                  </span>
                  <span
                    className={`flex-1 text-sm ${
                      isCompleted
                        ? "text-emerald-400"
                        : isCurrent
                          ? "font-semibold text-ink"
                          : "text-muted"
                    }`}
                  >
                    {stepName(step)}
                  </span>
                  <span className="text-[11px] tabular-nums text-muted">
                    {step.duration_seconds} {labels.secShort}
                  </span>
                </div>
              );
            })}
          </div>
          {saving && <p className="mt-4 text-center text-xs text-muted">…</p>}
        </>
      )}
    </div>
  );
}