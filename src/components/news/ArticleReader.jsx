"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

const subscribeNoop = () => () => {};
const getTtsSnapshot = () =>
  typeof window !== "undefined" && "speechSynthesis" in window;
const getServerTtsSnapshot = () => false;
import {
  Headphones,
  Play,
  Pause,
  Sparkles,
  ChevronDown,
  Check,
  Volume2,
  RotateCcw,
} from "lucide-react";
import { inferReferrerType, plainParagraphs, safeUrl } from "@/lib/news-format";
import { toBanglaDigits } from "@/lib/brand";

export function formatTime(value) {
  if (!Number.isFinite(value) || value < 0) return "00:00";
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(
    Math.floor(value % 60)
  ).padStart(2, "0")}`;
}

function splitSentences(text = "") {
  const normalized = String(text).replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  // Prefer Bangla sentence terminator `।`, `!`, `?`.
  // Only split on ASCII `.` if the text contains no `।` (e.g. English articles),
  // so Bangla abbreviations like "মো." / "ড." / "নং." never break sentences.
  const hasDari = normalized.includes("।");
  const splitter = hasDari ? /(?<=[।!?])\s+/ : /(?<=[.!?])\s+/;
  return normalized
    .split(splitter)
    .map((s) => s.replace(/^[•\-–—\d০-৯.)\s]+/, "").trim())
    .filter((s) => s.length >= 18);
}

/**
 * Extracts crisp, verbatim Bangla bullet points from backend AI summary when
 * provided, or directly from the article's real paragraphs when the backend
 * does not supply an ai_summary field (never fabricates facts).
 */
function buildSummaryPoints(aiSummary = "", content = []) {
  const fromAi = plainParagraphs(aiSummary)
    .flatMap((line) => splitSentences(line).length > 0 ? splitSentences(line) : [line])
    .map((p) => p.replace(/^[•\-–—\s]+/, "").trim())
    .filter(Boolean);
  if (fromAi.length > 0) return fromAi.slice(0, 5);

  const paragraphs = Array.isArray(content) ? content : plainParagraphs(content);
  if (!paragraphs.length) return [];

  const cleanedSentences = paragraphs
    .flatMap((para) =>
      splitSentences(String(para).replace(/^[^:।]{2,36}:\s*/, "").trim())
    )
    .filter((s) => s.length >= 24);

  const seen = new Set();
  const picks = [];
  for (const sentence of cleanedSentences) {
    const key = sentence.slice(0, 40);
    if (seen.has(key)) continue;
    seen.add(key);
    picks.push(sentence);
    if (picks.length >= 4) break;
  }

  if (picks.length === 0 && paragraphs[0]) {
    return [paragraphs[0].slice(0, 220)];
  }
  return picks;
}

function pickBanglaVoice(voices = []) {
  return (
    voices.find((v) => /^bn[-_]?bd/i.test(v.lang)) ||
    voices.find((v) => /^bn/i.test(v.lang)) ||
    voices.find((v) => /bengali|bangla/i.test(v.name)) ||
    null
  );
}

/**
 * Hybrid Bangla Audio Reader + Key-Points Summary Box ("সংবাদটি এক নজরে"):
 * - Tracks article view via POST /api/news/articles/{slug}/view
 * - Uses backend MP3 audio_file_url when available, or falls back seamlessly
 *   to live browser Bangla Speech Synthesis (bn-BD) reading the real article
 * - Displays backend AI summary bullets or verbatim key-sentence bullets from
 *   the real article paragraphs
 */
export default function ArticleReader({
  id,
  title = "",
  content = [],
  audioUrl,
  audioStatus,
  audioDelayed,
  summary,
}) {
  const [media, setMedia] = useState({
    url: audioUrl,
    status: audioStatus,
    delayed: audioDelayed,
  });
  const [aiSummary, setAiSummary] = useState(summary || "");
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(true);
  const [ttsIndex, setTtsIndex] = useState(0);
  const ttsSupported = useSyncExternalStore(
    subscribeNoop,
    getTtsSnapshot,
    getServerTtsSnapshot
  );

  const audio = useRef(null);
  const ttsActiveRef = useRef(false);
  const speedRef = useRef(1);

  const url = safeUrl(media.url);
  const pending = ["PENDING", "RUNNING"].includes(media.status);

  const points = useMemo(
    () => buildSummaryPoints(aiSummary, content),
    [aiSummary, content]
  );

  const speechChunks = useMemo(() => {
    const paragraphs = Array.isArray(content) ? content : plainParagraphs(content);
    const list = [];
    if (title && String(title).trim()) list.push(String(title).trim());
    for (const para of paragraphs) {
      const sents = splitSentences(para);
      if (sents.length > 0) {
        list.push(...sents);
      } else if (para && String(para).trim()) {
        list.push(String(para).trim());
      }
    }
    return list;
  }, [title, content]);

  const useTts = !url && ttsSupported && speechChunks.length > 0;
  const canPlay = Boolean(url) || useTts;

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => {
    if (ttsSupported) {
      window.speechSynthesis.getVoices();
    }
    return () => {
      ttsActiveRef.current = false;
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [ttsSupported]);

  useEffect(() => {
    const controller = new AbortController();
    const referrerUrl = document.referrer || "";
    const referrer = inferReferrerType(referrerUrl);
    fetch(`/api/news/articles/${encodeURIComponent(id)}/view`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        referrer,
        ...(referrerUrl ? { referrer_url: referrerUrl } : {}),
      }),
      signal: controller.signal,
    }).catch(() => {});
    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    if (!pending || url) return;
    let attempts = 0;
    const controller = new AbortController();
    const timer = setInterval(async () => {
      if (++attempts >= 12) clearInterval(timer);
      try {
        const response = await fetch(`/api/news/articles/${encodeURIComponent(id)}`, {
          signal: controller.signal,
        });
        if (!response.ok) return;
        const raw = await response.json();
        const data =
          raw?.data && typeof raw.data === "object" && !Array.isArray(raw.data)
            ? raw.data
            : raw;
        setMedia({
          url: safeUrl(data.audio_file_url || data.audio_url),
          status: data.audio_status,
          delayed: data.audio_is_delayed,
        });
        if (data.ai_summary || data.summary) {
          setAiSummary(data.ai_summary || data.summary);
        }
      } catch {
        /* Keep readable article unaffected while polling */
      }
    }, 15000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [id, pending, url]);

  function speakFrom(index) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (index >= speechChunks.length) {
      ttsActiveRef.current = false;
      setPlaying(false);
      setTtsIndex(0);
      return;
    }

    window.speechSynthesis.cancel();
    ttsActiveRef.current = true;
    setTtsIndex(index);
    setPlaying(true);
    setError("");

    const utter = new SpeechSynthesisUtterance(speechChunks[index]);
    utter.lang = "bn-BD";
    utter.rate = speedRef.current;
    const bnVoice = pickBanglaVoice(window.speechSynthesis.getVoices());
    if (bnVoice) utter.voice = bnVoice;

    utter.onend = () => {
      if (ttsActiveRef.current) {
        speakFrom(index + 1);
      }
    };
    utter.onerror = (ev) => {
      if (ev?.error === "interrupted" || ev?.error === "canceled") return;
      ttsActiveRef.current = false;
      setPlaying(false);
      setError("অডিও প্লেয়ার চালু করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।");
    };

    window.speechSynthesis.speak(utter);
  }

  function stopTts() {
    ttsActiveRef.current = false;
    setPlaying(false);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  async function toggle() {
    if (url && audio.current) {
      if (playing) {
        audio.current.pause();
      } else {
        setError("");
        try {
          await audio.current.play();
        } catch {
          setError("অডিও চালু করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।");
        }
      }
      return;
    }

    if (useTts) {
      if (playing) {
        stopTts();
      } else {
        speakFrom(ttsIndex < speechChunks.length ? ttsIndex : 0);
      }
    }
  }

  function seek(value) {
    if (url && audio.current && duration) {
      const next = Math.min(duration, Math.max(0, Number(value)));
      audio.current.currentTime = next;
      setCurrent(next);
      return;
    }
    if (useTts) {
      const nextIdx = Math.min(
        speechChunks.length - 1,
        Math.max(0, Math.floor(Number(value)))
      );
      setTtsIndex(nextIdx);
      if (playing) speakFrom(nextIdx);
    }
  }

  function cycleSpeed() {
    const speeds = [1, 1.25, 1.5, 2];
    const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
    setSpeed(next);
    speedRef.current = next;
    if (audio.current) audio.current.playbackRate = next;
    if (useTts && playing) {
      speakFrom(ttsIndex);
    }
  }

  const audioStatusText =
    error ||
    (playing
      ? "অডিও সংবাদ চলছে…"
      : url
      ? "সম্পূর্ণ সংবাদ শুনতে প্লে বাটনে ক্লিক করুন"
      : useTts
      ? "সম্পূর্ণ বাংলা সংবাদ শুনতে প্লে বাটনে ক্লিক করুন"
      : pending
      ? media.delayed
        ? "অডিও তৈরি হতে স্বাভাবিকের চেয়ে কিছুটা বেশি সময় লাগছে।"
        : "এই সংবাদের অডিও তৈরি হচ্ছে…"
      : "সম্পূর্ণ সংবাদ শুনতে প্লে বাটনে ক্লিক করুন");

  return (
    <div className="my-7 space-y-4 no-print">
      {/* Audio News Studio Bar */}
      <section
        aria-label="অডিও সংবাদ"
        className="rounded-xl border border-[#167A37] bg-gradient-to-r from-[#022C22] via-[#0F5C28] to-[#022C22] text-white p-4 sm:p-5 shadow-sm"
      >
        {url && (
          <audio
            ref={audio}
            src={url}
            preload="metadata"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={() => setCurrent(audio.current?.currentTime || 0)}
            onLoadedMetadata={() =>
              setDuration(
                Number.isFinite(audio.current?.duration) ? audio.current.duration : 0
              )
            }
            onEnded={() => setPlaying(false)}
            onError={() => {
              setPlaying(false);
              setError("অডিও লোড করা যায়নি। অনুগ্রহ করে পরে আবার চেষ্টা করুন।");
            }}
          />
        )}

        <div className="flex items-center justify-between text-xs text-[#A7F3D0] pb-3 border-b border-white/15">
          <span className="inline-flex items-center gap-1.5 font-extrabold tracking-wide">
            <Headphones className="h-4 w-4 text-[#FFE500]" />
            অডিও সংস্করণ
          </span>
          <span className="text-white/75">পড়ার পাশাপাশি শুনুন</span>
        </div>

        <div className="mt-3.5 flex items-center gap-3.5">
          <button
            type="button"
            onClick={toggle}
            disabled={!canPlay}
            aria-label={playing ? "অডিও বিরতি" : "অডিও শুনুন"}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#DC2626] text-white shadow-md transition hover:scale-105 hover:bg-[#b91c1c] disabled:opacity-40"
          >
            {playing ? (
              <Pause className="h-5 w-5 fill-current" />
            ) : (
              <Play className="h-5 w-5 fill-current ml-0.5" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <h2 className="text-base font-extrabold text-white">সংবাদটি শুনুন</h2>
            <p role="status" className="text-xs sm:text-sm text-white/80 mt-0.5">
              {audioStatusText}
            </p>
          </div>

          <button
            type="button"
            onClick={cycleSpeed}
            disabled={!canPlay}
            aria-label={`অডিও গতি পরিবর্তন করুন, বর্তমান ${speed}x`}
            className="rounded-lg border border-white/25 bg-white/10 px-2.5 py-1.5 text-xs font-extrabold text-[#FFE500] hover:bg-white/20 disabled:opacity-40"
          >
            {toBanglaDigits(speed)}×
          </button>
        </div>

        {url ? (
          <div className="mt-4 flex items-center gap-3 text-xs text-white/85">
            <button
              type="button"
              aria-label="১০ সেকেন্ড পেছনে যান"
              onClick={() => seek(current - 10)}
              disabled={!duration}
              className="p-1 text-white/80 hover:text-[#FFE500] disabled:opacity-40"
              title="১০ সেকেন্ড পেছনে"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <span className="font-mono tabular-nums">{formatTime(current)}</span>
            <input
              type="range"
              aria-label="অডিও অগ্রগতি"
              min="0"
              max={duration || 1}
              step="0.1"
              value={Math.min(current, duration || 1)}
              disabled={!duration}
              onChange={(e) => seek(e.target.value)}
              className="polymath-range flex-1"
            />
            <span className="font-mono tabular-nums">{formatTime(duration)}</span>
            <Volume2 className="h-4 w-4 text-[#A7F3D0]" aria-hidden="true" />
          </div>
        ) : useTts ? (
          <div className="mt-4 flex items-center gap-3 text-xs text-white/85">
            <button
              type="button"
              aria-label="শুরু থেকে শুনুন"
              onClick={() => {
                setTtsIndex(0);
                if (playing) speakFrom(0);
              }}
              className="p-1 text-white/80 hover:text-[#FFE500]"
              title="শুরু থেকে শুনুন"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <span className="font-mono tabular-nums">
              {toBanglaDigits(Math.min(ttsIndex + 1, speechChunks.length))}/
              {toBanglaDigits(speechChunks.length)}
            </span>
            <input
              type="range"
              aria-label="সংবাদ পাঠ অগ্রগতি"
              min="0"
              max={Math.max(1, speechChunks.length - 1)}
              step="1"
              value={Math.min(ttsIndex, Math.max(0, speechChunks.length - 1))}
              onChange={(e) => seek(e.target.value)}
              className="polymath-range flex-1"
            />
            <Volume2 className="h-4 w-4 text-[#A7F3D0]" aria-hidden="true" />
          </div>
        ) : null}
      </section>

      {/* Collapsible Key-Points Summary Card — সংবাদটি এক নজরে */}
      {points.length > 0 && (
        <section
          aria-label="সংবাদটি এক নজরে"
          className="rounded-xl border border-[#e2e0d8] dark:border-[#24303e] border-l-4 border-l-[#167A37] bg-[#ECFDF5]/60 dark:bg-[#121a23] overflow-hidden"
        >
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls="article-ai-points"
            onClick={() => setExpanded(!expanded)}
            className="flex w-full items-center justify-between gap-3 px-4 sm:px-5 py-3.5 text-left hover:bg-[#ECFDF5] dark:hover:bg-[#17212c] transition-colors"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#167A37] text-[#FFE500]">
                <Sparkles className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-[11px] font-extrabold uppercase tracking-wider text-[#167A37] dark:text-[#34D399]">
                  মূল পয়েন্ট ও সারসংক্ষেপ
                </span>
                <span className="block font-display-bn text-base sm:text-lg font-extrabold text-[#111827] dark:text-white">
                  সংবাদটি এক নজরে
                </span>
              </span>
            </span>
            <ChevronDown
              className={`h-5 w-5 text-[#167A37] dark:text-[#34D399] transition-transform ${
                expanded ? "rotate-180" : ""
              }`}
            />
          </button>

          {expanded && (
            <div
              id="article-ai-points"
              className="px-4 sm:px-5 pb-4 pt-1 border-t border-[#d1fae5] dark:border-[#24303e]"
            >
              <ul className="space-y-2.5 pt-2">
                {points.map((point, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2.5 text-[15px] leading-relaxed text-[#1f2937] dark:text-gray-200"
                  >
                    <span className="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#167A37] text-white">
                      <Check className="h-3 w-3" />
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
