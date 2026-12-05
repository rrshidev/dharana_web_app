"use client";

import { useRef, useState } from "react";

function CardImage({ src, alt, className }: { src: string | null; alt: string; className?: string }) {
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
      <div className="flex h-full w-full items-center justify-center text-muted">
        <span className="text-5xl">🧘</span>
      </div>
    );
  }
  return (
    <img
      src={resolved}
      alt={alt}
      className={className ?? "h-full w-full object-contain"}
      onError={() => {
        if (stage === 0 && src && /\.(jpg|jpeg)(\?|$)/i.test(src)) setStage(1);
        else setStage(2);
      }}
    />
  );
}
import Link from "next/link";
import { mediaUrl } from "@/lib/api/media";
import type { PracticeAsanaStep } from "@/lib/api/timer";
import type { Locale } from "@/lib/i18n/settings";
import { TimerScreen, type TimerScreenLabels } from "@/components/timer/timer-screen";
import { PracticeGate } from "@/components/timer/practice-gate";

export interface GeneratorLabels {
  title: string;
  subtitle: string;
  difficulty: string;
  duration: string;
  focus: string;
  noFocus: string;
  difficulties: Record<string, string>;
  durations: Record<string, string>;
  focuses: Record<string, string>;
  generate: string;
  generating: string;
  error: string;
  resultTitle: string;
  total: string;
  calories: string;
  kcal: string;
  sec: string;
  asanas: string;
  startPractice: string;
  starting: string;
  startError: string;
  regenerate: string;
  limitTitle: string;
  limitText: string;
  limitCta: string;
  guestGateTitle: string;
  guestGateText: string;
  guestGateLogin: string;
  guestGateRegister: string;
  screen: TimerScreenLabels;
}

export interface GeneratedAsana extends PracticeAsanaStep {
  description?: string | null;
  category_id?: string | null;
  category_name?: string | null;
  difficulty?: number | null;
}

interface GenerateResult {
  params: { difficulty: string; duration_minutes: number; focus: string | null };
  items: GeneratedAsana[];
  total_duration_seconds: number;
  estimated_calories: number;
  is_premium: boolean;
  can_generate: boolean;
  daily_generations_used: number;
  daily_generation_limit: number;
}

const DURATIONS = ["15", "30", "60"] as const;
const FOCUS_KEYS = ["back", "legs", "balance", "flexibility", "energy"] as const;
const DIFFICULTIES = ["beginner", "intermediate", "advanced"] as const;

function fmtMinutes(total: number): string {
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m > 0 && s > 0) return `${m}:${String(s).padStart(2, "0")} мин`;
  if (m > 0) return `${m} мин`;
  return `${s} с`;
}

export function GeneratorApp({
  labels,
  locale,
  isAuthed,
}: {
  labels: GeneratorLabels;
  locale: Locale;
  isAuthed: boolean;
}) {
  const [difficulty, setDifficulty] = useState<string>("intermediate");
  const [duration, setDuration] = useState<string>("30");
  const [focus, setFocus] = useState<string>("");
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<GenerateResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [limitHit, setLimitHit] = useState(false);
  const [gate, setGate] = useState(false);

  const [view, setView] = useState<"setup" | "run">("setup");
  const [starting, setStarting] = useState(false);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewMode, setPreviewMode] = useState<"cards" | "list">("cards");
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const generate = async () => {
    if (!isAuthed) {
      setGate(true);
      return;
    }
    setGenerating(true);
    setError(null);
    setLimitHit(false);
    setResult(null);
    setPreviewIndex(0);
    try {
      const res = await fetch("/api/practice/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          difficulty,
          duration_minutes: Number(duration),
          focus: focus || null,
          lang: locale,
        }),
      });
      if (res.status === 403) {
        setLimitHit(true);
        return;
      }
      if (!res.ok) {
        setError(labels.error);
        return;
      }
      const data: GenerateResult = await res.json();
      setResult(data);
      setPreviewIndex(0);
    } catch {
      setError(labels.error);
    } finally {
      setGenerating(false);
    }
  };

  const start = async () => {
    if (!result) return;
    setStarting(true);
    setError(null);
    try {
      const res = await fetch("/api/practice/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        setError(labels.startError);
        return;
      }
      const data: { id: number } = await res.json();
      setSessionId(data.id);
      setView("run");
    } catch {
      setError(labels.startError);
    } finally {
      setStarting(false);
    }
  };

  const backToSetup = () => {
    setView("setup");
    setSessionId(null);
  };

  const gateOverlay = gate && (
    <PracticeGate
      onClose={() => setGate(false)}
      goal="generator_gate"
      labels={{
        title: labels.guestGateTitle,
        text: labels.guestGateText,
        primary: labels.guestGateLogin,
        primaryHref: `/${locale}/login?next=${encodeURIComponent(`/${locale}/generator`)}`,
        secondary: labels.guestGateRegister,
        secondaryHref: `/${locale}/register`,
      }}
    />
  );

  if (view === "run" && result) {
    const asanas = result.items.map(
      (item): PracticeAsanaStep => ({
        ...item,
        image_url: mediaUrl(item.image_url),
      }),
    );
    return (
      <TimerScreen
        asanas={asanas}
        startSessionId={sessionId}
        locale={locale}
        labels={labels.screen}
        onExit={backToSetup}
        onRestart={backToSetup}
      />
    );
  }

  const chip = (
    value: string,
    active: boolean,
    label: string,
    onClick: () => void,
  ) => (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
        active
          ? "border-accent bg-accent/10 text-accent-ink"
          : "border-night-line text-muted hover:text-ink"
      }`}
    >
      {label}
    </button>
  );

  return (
    <section className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">{labels.title}</h1>
      {labels.subtitle && <p className="mt-2 text-sm text-muted">{labels.subtitle}</p>}

      {limitHit ? (
        <div className="mt-8 flex flex-col items-center rounded-2xl border border-night-line bg-night/60 px-6 py-14 text-center">
          <p className="text-3xl">тП│</p>
          <p className="mt-3 text-base font-semibold">{labels.limitTitle}</p>
          <p className="mt-1 text-sm text-muted">{labels.limitText}</p>
          <Link
            href={`/${locale}/profile/subscription`}
            className="mt-4 rounded-full bg-accent px-5 py-2 text-sm font-semibold text-accent-on transition-opacity hover:opacity-90"
          >
            {labels.limitCta}
          </Link>
        </div>
      ) : (
        <>
          <div className="mt-8 flex flex-col gap-6">
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
                {labels.difficulty}
              </h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {DIFFICULTIES.map((d) =>
                  chip(
                    d,
                    difficulty === d,
                    labels.difficulties[d] ?? d,
                    () => {
                      setDifficulty(d);
                      setResult(null);
                    },
                  ),
                )}
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
                {labels.duration}
              </h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {DURATIONS.map((d) =>
                  chip(
                    d,
                    duration === d,
                    labels.durations[d] ?? d,
                    () => {
                      setDuration(d);
                      setResult(null);
                    },
                  ),
                )}
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">
                {labels.focus}
              </h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {chip("", focus === "", labels.noFocus, () => setFocus(""))}
                {FOCUS_KEYS.map((f) =>
                  chip(
                    f,
                    focus === f,
                    labels.focuses[f] ?? f,
                    () => setFocus(f),
                  ),
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={generating}
            onClick={generate}
            className="mt-8 w-full rounded-full bg-accent px-5 py-3 text-sm font-semibold text-accent-on transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {generating ? labels.generating : labels.generate}
          </button>

          {error && (
            <p className="mt-4 rounded-2xl border border-night-line p-4 text-center text-sm text-muted">
              {error}
            </p>
          )}

          {result && (
            <div className="mt-8">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-lg font-semibold tracking-tight">{labels.resultTitle}</h2>
                <div className="flex items-center gap-3">
                  <div className="flex rounded-full border border-night-line p-0.5 text-xs">
                    <button type="button" onClick={() => setPreviewMode("cards")} className={`rounded-full px-3 py-1 transition-colors ${previewMode === "cards" ? "bg-accent/15 text-accent-ink" : "text-muted hover:text-ink"}`}>
                      {locale === "en" ? "Cards" : "Карточки"}
                    </button>
                    <button type="button" onClick={() => setPreviewMode("list")} className={`rounded-full px-3 py-1 transition-colors ${previewMode === "list" ? "bg-accent/15 text-accent-ink" : "text-muted hover:text-ink"}`}>
                      {locale === "en" ? "List" : "Список"}
                    </button>
                  </div>
                  <button type="button" onClick={() => { setResult(null); setPreviewIndex(0); }} className="text-sm text-muted transition-colors hover:text-ink">
                    {labels.regenerate}
                  </button>
                </div>
              </div>

              {previewMode === "cards" ? (
                <div className="mt-4">
                  <div
                    className="overflow-hidden rounded-2xl border border-night-line bg-night/60"
                    onTouchStart={(e) => {
                      const t0 = e.touches[0];
                      touchStartRef.current = { x: t0.clientX, y: t0.clientY };
                    }}
                    onTouchEnd={(e) => {
                      const s = touchStartRef.current;
                      touchStartRef.current = null;
                      if (!s) return;
                      const t0 = e.changedTouches[0];
                      const dx = t0.clientX - s.x;
                      const dy = t0.clientY - s.y;
                      if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return;
                      if (dx < 0) setPreviewIndex((i) => Math.min(result.items.length - 1, i + 1));
                      else setPreviewIndex((i) => Math.max(0, i - 1));
                    }}
                  >
                    <div className="relative aspect-[4/5] w-full bg-night-soft/30 sm:aspect-[4/3]">
                      <CardImage
                        key={result.items[previewIndex]?.image_url ?? `p-${previewIndex}`}
                        src={mediaUrl(result.items[previewIndex]?.image_url) ?? null}
                        alt={(locale === "en" ? result.items[previewIndex]?.name_en || result.items[previewIndex]?.name : result.items[previewIndex]?.name_ru || result.items[previewIndex]?.name) ?? ""}
                        className="h-full w-full object-contain"
                      />
                      <div className="absolute left-3 top-3 rounded-full bg-black/45 px-3 py-1 text-xs font-medium text-white backdrop-blur">
                        {previewIndex + 1} / {result.items.length}
                      </div>
                      {typeof result.items[previewIndex]?.difficulty === "number" && (
                        <div className="absolute right-3 top-3 rounded-full bg-black/45 px-3 py-1 text-xs font-medium text-white backdrop-blur">
                          {"★".repeat(Math.max(1, Math.min(5, result.items[previewIndex]?.difficulty || 1)))}
                        </div>
                      )}
                    </div>
                    <div className="p-5">
                      <p className="text-xs uppercase tracking-wide text-muted">
                        {result.items[previewIndex]?.category_name || result.items[previewIndex]?.category_id || ""}
                      </p>
                      <h3 className="mt-1 text-xl font-semibold tracking-tight">
                        {locale === "en"
                          ? result.items[previewIndex]?.name_en || result.items[previewIndex]?.name
                          : result.items[previewIndex]?.name_ru || result.items[previewIndex]?.name}
                      </h3>
                      <p className="mt-2 text-sm text-muted tabular-nums">
                        {result.items[previewIndex]?.duration_seconds} {labels.sec}
                        {(result.items[previewIndex]?.rest_seconds ?? 0) > 0 ? ` · ${locale === "en" ? "rest" : "отдых"} ${result.items[previewIndex]?.rest_seconds} ${labels.sec}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-3">
                    <button type="button" onClick={() => setPreviewIndex((i) => Math.max(0, i - 1))} disabled={previewIndex === 0} className="rounded-full border border-night-line px-4 py-2 text-sm text-muted transition-colors hover:text-ink disabled:opacity-40">
                      {locale === "en" ? "← Prev" : "← Назад"}
                    </button>
                    <div className="flex max-w-[60%] gap-1.5 overflow-x-auto px-1">
                      {result.items.map((_, i) => (
                        <button key={i} type="button" aria-label={`${i + 1}`} onClick={() => setPreviewIndex(i)} className={`h-2.5 w-2.5 shrink-0 rounded-full transition-colors ${i === previewIndex ? "bg-accent" : "bg-night-line hover:bg-muted"}`} />
                      ))}
                    </div>
                    <button type="button" onClick={() => setPreviewIndex((i) => Math.min(result.items.length - 1, i + 1))} disabled={previewIndex >= result.items.length - 1} className="rounded-full border border-night-line px-4 py-2 text-sm text-muted transition-colors hover:text-ink disabled:opacity-40">
                      {locale === "en" ? "Next →" : "Далее →"}
                    </button>
                  </div>

                  <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
                    {result.items.map((item, i) => {
                      const thumb = mediaUrl(item.image_url);
                      const name = locale === "en" ? item.name_en || item.name : item.name_ru || item.name;
                      return (
                        <button key={`${item.name}-thumb-${i}`} type="button" onClick={() => setPreviewIndex(i)} className={`relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border transition-colors ${i === previewIndex ? "border-accent" : "border-night-line opacity-70 hover:opacity-100"}`} title={name}>
                          {thumb ? (
                            <img src={thumb} alt="" className="h-full w-full object-cover" onError={(e) => { const el = e.currentTarget; if (/\.(jpg|jpeg)(\?|$)/i.test(el.src) && !el.dataset.fallback) { el.dataset.fallback = "1"; el.src = el.src.replace(/\.(jpg|jpeg)(\?|$)/i, ".png$2"); } else { el.style.display = "none"; } }} />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-night-soft/40 text-xs text-muted">{i + 1}</div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="mt-4 rounded-2xl border border-night-line bg-night/60 p-5">
                  <ul className="space-y-2.5">
                    {result.items.map((item, idx) => (
                      <li key={`${item.name}-${idx}`} className="flex items-center justify-between gap-4 text-sm">
                        <span className="flex items-center gap-2">
                          <span className="w-6 text-right text-xs text-muted tabular-nums">{idx + 1}.</span>
                          <span className="font-medium">{locale === "en" ? item.name_en || item.name : item.name_ru || item.name}</span>
                        </span>
                        <span className="shrink-0 text-xs text-muted tabular-nums">
                          {item.duration_seconds} {labels.sec}
                          {item.rest_seconds > 0 ? ` + ${item.rest_seconds} ${labels.sec}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-2xl border border-night-line bg-night/60 px-5 py-4 text-sm text-muted">
                <span>{result.items.length} {labels.asanas.toLowerCase()}</span>
                <span aria-hidden className="text-night-line">·</span>
                <span className="tabular-nums">{fmtMinutes(result.total_duration_seconds)}</span>
                {typeof result.estimated_calories === "number" && result.estimated_calories > 0 && (
                  <>
                    <span aria-hidden className="text-night-line">·</span>
                    <span className="tabular-nums">~{result.estimated_calories} {labels.kcal}</span>
                  </>
                )}
              </div>

              <button type="button" disabled={starting} onClick={start} className="mt-4 w-full rounded-full bg-accent px-5 py-3 text-sm font-semibold text-accent-on transition-opacity hover:opacity-90 disabled:opacity-60">
                {starting ? labels.starting : labels.startPractice}
              </button>
            </div>
          )}
        </>
      )}
      {gateOverlay}
    </section>
  );
}
