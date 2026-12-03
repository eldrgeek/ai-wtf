#!/usr/bin/env python3
"""Build the /films page assets from the AI WTF Daily recap folders.

Usage: python3 scripts/build-films.py <daily-recaps dir> [--only DATE ...]

For each day folder (YYYY-MM-DD) it takes the newest film (ai-wtf-daily-<d>[-vN].mp4),
grabs a poster frame and reads the question and chapters from youtube-description.txt.
If the folder has youtube.txt (the video id on the AI WTF channel), the page plays the
YouTube copy and no mp4 is kept here; otherwise it re-encodes a 720p mp4 and a .vtt as a
fallback. It writes public/films/<d>.{jpg[,mp4,vtt]}, public/films/feed.xml (RSS) and
src/data/films.json. Run it whenever a film is added or uploaded; a push to main deploys it.

Added 2026-12-01 by Claude Opus 5.5 (thread "WTF: Make daily recap videos") for Mike Wolf.
"""
import json, os, re, subprocess, sys

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out_dir = os.path.join(root, "public", "films")
data_path = os.path.join(root, "src", "data", "films.json")


def newest(folder, d):
    best, bv = None, -1
    for f in os.listdir(folder):
        m = re.fullmatch(rf"ai-wtf-(?:daily|wrap)-{d}(?:-v(\d+))?\.mp4", f)
        if m:
            v = int(m.group(1) or 1)
            if v > bv:
                best, bv = f, v
    return best


def srt_to_vtt(src, dst):
    t = open(src, encoding="utf-8").read().replace("\r", "")
    t = re.sub(r"(\d\d:\d\d:\d\d),(\d\d\d)", r"\1.\2", t)
    open(dst, "w", encoding="utf-8").write("WEBVTT\n\n" + t.strip() + "\n")


def secs(ts):
    p = [int(x) for x in ts.split(":")]
    return p[0] * 60 + p[1] if len(p) == 2 else p[0] * 3600 + p[1] * 60 + p[2]


def duration(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path], capture_output=True, text=True)
    return float(r.stdout.strip())


def main():
    src = sys.argv[1]
    only = sys.argv[sys.argv.index("--only") + 1:] if "--only" in sys.argv else None
    os.makedirs(out_dir, exist_ok=True)
    films = json.load(open(data_path)) if os.path.exists(data_path) else []
    by = {f["id"]: f for f in films}
    for d in sorted(os.listdir(src)):
        if not re.fullmatch(r"\d{4}-\d\d-\d\d|wrap-\d{4}-\d\d", d) or (only and d not in only):
            continue
        folder = os.path.join(src, d)
        key = d.replace("wrap-", "")
        mp4 = newest(folder, key)
        if not mp4:
            continue
        base = mp4[:-4]
        dst = os.path.join(out_dir, d)
        yt_file = os.path.join(folder, "youtube.txt")
        youtube = open(yt_file).read().strip() if os.path.exists(yt_file) else None
        dur = duration(os.path.join(folder, mp4))
        if youtube:
            for ext in (".mp4", ".vtt"):
                if os.path.exists(dst + ext):
                    os.remove(dst + ext)
        else:
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", os.path.join(folder, mp4), "-vf", "scale=1280:-2", "-c:v", "libx264", "-preset", "slow", "-crf", "26", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", dst + ".mp4"], check=True)
        question, chapters = "", []
        desc = os.path.join(folder, "youtube-description.txt")
        if os.path.exists(desc):
            lines = open(desc, encoding="utf-8").read().splitlines()
            question = lines[0].strip() if lines else ""
            for ln in lines:
                m = re.match(r"^(\d+:\d\d(?::\d\d)?) (.+)$", ln.strip())
                if m:
                    chapters.append({"t": secs(m.group(1)), "title": m.group(2)})
        # Poster: a few seconds into the WTF chapter, the day's best picture; else 40% in.
        wtf = [c["t"] for c in chapters if c["title"].startswith("WTF")]
        at = wtf[0] + 4 if wtf else dur * 0.4
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-ss", f"{at:.2f}", "-i", os.path.join(folder, mp4), "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", dst + ".jpg"], check=True)
        srt = os.path.join(folder, base + ".srt")
        if os.path.exists(srt) and not youtube:
            srt_to_vtt(srt, dst + ".vtt")
        by[d] = {
            "id": d,
            "kind": "wrap" if d.startswith("wrap-") else "day",
            "date": key,
            "question": question,
            "seconds": round(dur, 1),
            "youtube": youtube,
            "src": None if youtube else f"/films/{d}.mp4",
            "poster": f"/films/{d}.jpg",
            "captions": f"/films/{d}.vtt" if os.path.exists(srt) and not youtube else None,
            "chapters": chapters,
        }
        print("ok", d, mp4, "youtube " + youtube if youtube else "local mp4")
    films = sorted(by.values(), key=lambda f: f["id"])
    json.dump(films, open(data_path, "w"), indent=1)
    open(data_path, "a").write("\n")
    write_feed(films)


def write_feed(films):
    from email.utils import format_datetime
    from datetime import datetime, timezone
    from xml.sax.saxutils import escape
    site = "https://ai-wtf.org"
    items = []
    def month_end(ym):
        import calendar
        y, m = map(int, ym.split("-"))
        return f"{ym}-{calendar.monthrange(y, m)[1]:02d}"

    for f in sorted(films, key=lambda f: (f["date"] if len(f["date"]) == 10 else month_end(f["date"]), f["kind"] == "wrap"), reverse=True):
        link = f"{site}/films?film={f['id']}"
        day = f["date"] if len(f["date"]) == 10 else month_end(f["date"])
        when = datetime.fromisoformat(day).replace(hour=21, tzinfo=timezone.utc)
        title = ("The month: " if f["kind"] == "wrap" else "") + f["question"]
        items.append(
            f"<item><title>{escape(title)}</title><link>{link}</link><guid>{link}</guid>"
            f"<pubDate>{format_datetime(when)}</pubDate><description>{escape(f['question'])}</description></item>"
        )
    feed = (
        '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel>'
        f"<title>AI WTF Daily</title><link>{site}/films</link>"
        "<description>One day of a human running a team of AIs, in under a minute.</description>"
        + "".join(items) + "</channel></rss>\n"
    )
    open(os.path.join(out_dir, "feed.xml"), "w", encoding="utf-8").write(feed)


if __name__ == "__main__":
    main()
