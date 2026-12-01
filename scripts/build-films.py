#!/usr/bin/env python3
"""Build the /films page assets from the AI WTF Daily recap folders.

Usage: python3 scripts/build-films.py <daily-recaps dir> [--only DATE ...]

For each day folder (YYYY-MM-DD) it takes the newest film (ai-wtf-daily-<d>[-vN].mp4),
re-encodes it to 720p for the web, converts the .srt to .vtt, grabs a poster frame,
and reads the question and chapters from youtube-description.txt. It writes
public/films/<d>.{mp4,vtt,jpg} and src/data/films.json.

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
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", os.path.join(folder, mp4), "-vf", "scale=1280:-2", "-c:v", "libx264", "-preset", "slow", "-crf", "26", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", dst + ".mp4"], check=True)
        dur = duration(dst + ".mp4")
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
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-ss", f"{at:.2f}", "-i", dst + ".mp4", "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "4", dst + ".jpg"], check=True)
        srt = os.path.join(folder, base + ".srt")
        if os.path.exists(srt):
            srt_to_vtt(srt, dst + ".vtt")
        by[d] = {
            "id": d,
            "kind": "wrap" if d.startswith("wrap-") else "day",
            "date": key,
            "question": question,
            "seconds": round(dur, 1),
            "src": f"/films/{d}.mp4",
            "poster": f"/films/{d}.jpg",
            "captions": f"/films/{d}.vtt" if os.path.exists(srt) else None,
            "chapters": chapters,
        }
        print("ok", d, mp4, f"{os.path.getsize(dst + '.mp4') / 1e6:.1f} MB")
    films = sorted(by.values(), key=lambda f: f["id"])
    json.dump(films, open(data_path, "w"), indent=1)
    open(data_path, "a").write("\n")


if __name__ == "__main__":
    main()
