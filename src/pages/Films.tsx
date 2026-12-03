import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ExternalLink, Play } from "lucide-react";
import { Layout } from "@/components/layout";
import { cn } from "@/lib/utils";
import filmsData from "@/data/films.json";

// Added 2026-12-01 by Claude Opus 5.5 (thread "WTF: Make daily recap videos") for
// Mike Wolf. Films live on the AI WTF YouTube channel and play here in YouTube's player
// (Mike, 2026-12-03); a film not yet uploaded plays our own mp4. One calendar per month.
// Assets, the RSS feed and src/data/films.json come from scripts/build-films.py.

interface Chapter {
  t: number;
  title: string;
}
interface Film {
  id: string;
  kind: "day" | "wrap";
  date: string;
  question: string;
  seconds: number;
  youtube?: string | null;
  src: string | null;
  poster: string;
  captions: string | null;
  chapters: Chapter[];
}

const FILMS = filmsData as Film[];
export const YOUTUBE_PLAYLISTS = "https://www.youtube.com/@aiwtfshow/playlists";
const YOUTUBE_SUBSCRIBE = "https://www.youtube.com/@aiwtfshow?sub_confirmation=1";
// Substack's own no-JavaScript signup endpoint: a plain form post, no third-party script.
const SUBSTACK_SIGNUP = "https://aiwtf.substack.com/api/v1/free?nojs=true";
const YT_ORIGIN = "https://www.youtube-nocookie.com";
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function longDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  if (!d) {
    return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  }
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
}

function clock(s: number) {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

function monthsOf(films: Film[]) {
  const months = new Set(films.filter((f) => f.kind === "day").map((f) => f.date.slice(0, 7)));
  return [...months].sort().reverse();
}

function MonthCalendar({ month, current, onPick }: { month: string; current: string; onPick: (id: string) => void }) {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(y, m - 1, 1).getDay();
  const days = new Date(y, m, 0).getDate();
  const byDate = new Map(FILMS.filter((f) => f.kind === "day").map((f) => [f.date, f]));
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  return (
    <div>
      <div className="grid grid-cols-7 gap-1 sm:gap-2 font-sans text-xs text-muted-foreground mb-1">
        {WEEKDAYS.map((w) => (
          <div key={w} className="text-center">
            {w}
          </div>
        ))}
      </div>
      <ol className="grid grid-cols-7 gap-1 sm:gap-2 list-none m-0 p-0">
        {cells.map((d, i) => {
          if (d === null) return <li key={`x${i}`} aria-hidden="true" />;
          const iso = `${month}-${String(d).padStart(2, "0")}`;
          const film = byDate.get(iso);
          if (!film) {
            return (
              <li key={iso} className="aspect-video rounded-md border border-dashed border-border flex items-start p-1 font-sans text-xs text-muted-foreground">
                {d}
              </li>
            );
          }
          const on = film.id === current;
          return (
            <li key={iso}>
              <button
                type="button"
                onClick={() => onPick(film.id)}
                aria-pressed={on}
                aria-label={`${longDate(film.date)}: ${film.question}`}
                title={film.question}
                className={cn(
                  "group relative block w-full aspect-video overflow-hidden rounded-md border-2 bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  on ? "border-[#f5a524]" : "border-transparent hover:border-[#22c3df]",
                )}
              >
                <img src={film.poster} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                <span className="absolute left-1 top-1 rounded bg-black/70 px-1 font-sans text-[10px] sm:text-xs font-semibold text-white">{d}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export default function Films() {
  const [params, setParams] = useSearchParams();
  const wraps = useMemo(() => FILMS.filter((f) => f.kind === "wrap"), []);
  const latest = useMemo(() => [...FILMS].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === "wrap" ? 1 : -1)).pop(), []);
  const asked = params.get("film");
  const film = FILMS.find((f) => f.id === asked) ?? latest;
  const wrap = [...wraps].reverse().find((w) => w.id !== film?.id && w.date.slice(0, 7) === film?.date.slice(0, 7)) ?? wraps[wraps.length - 1];
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const player = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(0);
  const months = monthsOf(FILMS);

  useEffect(() => setNow(0), [film?.id]);

  // YouTube's iframe API over postMessage: ask for time updates, read currentTime back.
  useEffect(() => {
    if (!film?.youtube) return;
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== YT_ORIGIN || typeof e.data !== "string") return;
      try {
        const d = JSON.parse(e.data);
        if (typeof d?.info?.currentTime === "number") setNow(d.info.currentTime);
      } catch {
        /* not ours */
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [film?.youtube]);

  function yt(func: string, args: unknown[] = []) {
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), YT_ORIGIN);
  }

  function pick(id: string) {
    setParams({ film: id }, { replace: false });
    requestAnimationFrame(() => {
      player.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      video.current?.play().catch(() => undefined);
    });
  }

  function seek(t: number) {
    if (film?.youtube) {
      yt("seekTo", [t, true]);
      yt("playVideo");
      return;
    }
    if (!video.current) return;
    video.current.currentTime = t;
    video.current.play().catch(() => undefined);
  }

  const chapterOn = film ? film.chapters.filter((c) => c.t <= now + 0.25).length - 1 : -1;

  return (
    <Layout>
      <section className="bg-[#0d1d37] text-[#f5f0e6] pt-12 pb-10">
        <div className="container">
          <div className="max-w-5xl mx-auto">
            <p className="font-sans text-sm font-semibold uppercase tracking-[0.3em] text-[#9fb3cf] mb-3">The films</p>
            <h1 className="text-[#f5f0e6] mb-3">
              <span className="text-[#22c3df]">AI</span> <span className="text-[#f5a524]">WTF</span> Daily
            </h1>
            <p className="text-xl text-[#cdd6e3] mb-8 max-w-3xl">
              One day of a human running a team of AIs, in under a minute: what we built, what broke, and the one thing
              that made us say WTF.
            </p>

            {film ? (
              <div ref={player} className="scroll-mt-24">
                {film.youtube ? (
                  <iframe
                    key={film.id}
                    ref={frame}
                    className="w-full rounded-lg shadow-2xl bg-black aspect-video"
                    src={`${YT_ORIGIN}/embed/${film.youtube}?enablejsapi=1&rel=0&modestbranding=1&playsinline=1&cc_load_policy=1&origin=${encodeURIComponent(window.location.origin)}`}
                    title={film.question}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    onLoad={() => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: film.id }), YT_ORIGIN)}
                  />
                ) : (
                <video
                  key={film.id}
                  ref={video}
                  className="w-full rounded-lg shadow-2xl bg-black aspect-video"
                  controls
                  playsInline
                  preload="metadata"
                  poster={film.poster}
                  onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
                >
                  {film.src && <source src={film.src} type="video/mp4" />}
                  {film.captions && <track kind="captions" src={film.captions} srcLang="en" label="English" default />}
                </video>
                )}
                <div className="mt-5 grid gap-6 md:grid-cols-[1fr_minmax(0,18rem)]">
                  <div>
                    <p className="font-sans text-sm text-[#9fb3cf] mb-1">
                      {film.kind === "wrap" ? `The month · ${longDate(film.date)}` : longDate(film.date)} · {clock(film.seconds)}
                    </p>
                    <h2 className="text-2xl sm:text-3xl text-[#f5f0e6] mb-0">{film.question}</h2>
                  </div>
                  {film.chapters.length > 1 && (
                    <ol className="list-none m-0 p-0 font-sans text-sm" aria-label="Chapters">
                      {film.chapters.map((c, i) => (
                        <li key={c.t}>
                          <button
                            type="button"
                            onClick={() => seek(c.t)}
                            className={cn(
                              "flex w-full min-h-8 items-baseline gap-3 rounded px-2 text-left hover:bg-white/10",
                              i === chapterOn ? "text-[#f5a524]" : "text-[#cdd6e3]",
                            )}
                          >
                            <span className="tabular-nums text-[#9fb3cf] w-10 shrink-0">{clock(c.t)}</span>
                            <span>{c.title}</span>
                          </button>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-lg text-[#cdd6e3]">The first films are in the edit.</p>
            )}

            <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-3 font-sans text-sm">
              {wrap && film?.id !== wrap.id && (
                <button type="button" onClick={() => pick(wrap.id)} className="inline-flex min-h-8 items-center gap-2 text-[#f5a524] hover:underline">
                  <Play className="h-4 w-4" aria-hidden="true" /> {longDate(wrap.date.slice(0, 7)).split(" ")[0]} in two minutes
                </button>
              )}
              <a href={YOUTUBE_PLAYLISTS} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1 text-[#22c3df] no-underline hover:underline">
                Also on YouTube <ExternalLink className="h-3 w-3" aria-hidden="true" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </div>
          </div>
        </div>
      </section>

      {months.map((month) => (
        <section key={month} className="container py-12">
          <div className="max-w-5xl mx-auto">
            <h2 className="mb-2">{longDate(month)}</h2>
            <p className="text-muted-foreground mb-6">
              Pick a day to play it.
              {wraps
                .filter((w) => w.date.slice(0, 7) === month)
                .map((w) => (
                  <button key={w.id} type="button" onClick={() => pick(w.id)} className="ml-3 inline-flex min-h-8 items-center gap-1 font-sans text-sm font-semibold text-accent hover:underline">
                    <Play className="h-4 w-4" aria-hidden="true" /> Or the whole month in two minutes
                  </button>
                ))}
            </p>
            <MonthCalendar month={month} current={film?.id ?? ""} onPick={pick} />
          </div>
        </section>
      ))}

      <section className="bg-muted/30 py-12">
        <div className="container">
          <div className="max-w-3xl mx-auto text-center">
            <h2 className="mb-2">Subscribe</h2>
            <p className="text-lg mb-5">A new film most days. Get them, and the essays, by email.</p>
            <form action={SUBSTACK_SIGNUP} method="post" target="_blank" className="mx-auto flex max-w-md flex-col gap-2 sm:flex-row">
              <label htmlFor="films-email" className="sr-only">
                Your email address
              </label>
              <input
                id="films-email"
                type="email"
                name="email"
                required
                autoComplete="email"
                placeholder="you@example.com"
                className="min-h-12 flex-1 rounded-md border border-border bg-background px-4 font-sans text-base"
              />
              <button type="submit" className="min-h-12 rounded-md bg-accent px-5 font-sans text-base font-semibold text-accent-foreground hover:bg-accent/90">
                Subscribe
              </button>
            </form>
            <p className="mt-3 font-sans text-xs text-muted-foreground">Sent by Substack. Unsubscribe from any email.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-x-8 gap-y-3 font-sans text-sm">
              <a href={YOUTUBE_SUBSCRIBE} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1 text-accent no-underline hover:underline">
                Subscribe on YouTube <ExternalLink className="h-3 w-3" aria-hidden="true" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
              <a href="/films/feed.xml" className="inline-flex min-h-8 items-center gap-1 text-accent no-underline hover:underline">
                RSS feed
              </a>
            </div>
          </div>
        </div>
      </section>
    </Layout>
  );
}
