#!/usr/bin/env python3
"""Export only a public preview from an owner-supplied local sample."""
import argparse
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

LIMIT = 60.0


def run(*args):
    return subprocess.run(args, check=True, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE).stdout


def probe(path):
    info = json.loads(run("ffprobe", "-v", "error", "-select_streams", "a:0",
                          "-show_entries", "stream=codec_name,duration:format=duration",
                          "-of", "json", str(path)))
    streams = info.get("streams", [])
    if not streams:
        raise ValueError("The sample has no audio stream.")
    stream = streams[0]
    duration = float(stream.get("duration") or info.get("format", {}).get("duration") or 0)
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError("Could not measure the sample duration.")
    return stream["codec_name"], duration


def decoded_seconds(path):
    pcm = run("ffmpeg", "-v", "error", "-nostdin", "-i", str(path), "-map", "0:a:0",
              "-ac", "1", "-ar", "8000", "-f", "s16le", "-")
    return len(pcm) / 16000


def seconds(value):
    if value is None:
        return None
    fields = value.split(":")
    if not 1 <= len(fields) <= 3:
        raise ValueError("Use seconds or a time like 0:42.2.")
    pieces = [float(t) for t in fields]
    if any(not math.isfinite(x) or x < 0 for x in pieces) or any(x >= 60 for x in pieces[1:]):
        raise ValueError("Use seconds or a time like 0:42.2.")
    return sum(t * 60 ** i for i, t in enumerate(reversed(pieces)))


def export(source, dest, start, end):
    codec, total = probe(source)
    if codec == "mp3" and 59.9 <= total <= 60.1:
        total = decoded_seconds(source)  # Exclude MP3 encoder padding near the cap.
    explicit = start is not None or end is not None
    if explicit and (start is None or end is None):
        raise ValueError("Custom cuts require both --start and --end.")
    if not explicit:
        start, end = max(0.0, total - LIMIT), total
    if not (0 <= start < end <= total + 0.001):
        raise ValueError("The selected times must be inside the sample, with start before end.")
    duration = end - start
    if duration > LIMIT + 0.000001:
        raise ValueError("Select a range of 60 seconds or less.")
    if dest.suffix.lower() != ".mp3" or dest == source or dest.exists():
        raise ValueError("Choose a new .mp3 output; the original and existing files are never overwritten.")
    copy_original = codec == "mp3" and not explicit and total <= LIMIT
    with tempfile.TemporaryDirectory(prefix=".preview-", dir=dest.parent) as scratch:
        temp = Path(scratch) / "clip.mp3"
        if copy_original:
            shutil.copyfile(source, temp)
        else:
            run("ffmpeg", "-v", "error", "-nostdin", "-ss", f"{start:.6f}", "-i", str(source),
                "-t", f"{duration:.6f}", "-map", "0:a:0", "-map_metadata", "-1", "-map_chapters", "-1",
                "-vn", "-ar", "44100", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "96k", str(temp))
        actual = decoded_seconds(temp)
        if not 0 < actual <= LIMIT + 0.001 or abs(actual - duration) > 0.12:
            raise ValueError(f"Unexpected preview duration ({actual:.3f} seconds); nothing exported.")
        os.link(temp, dest)  # Fail atomically if another file now occupies the output path.
    print(f"{dest.name}: sample {start:.3f}s to {end:.3f}s → {actual:.3f}s"
          + (" (original MP3 copied unchanged)" if copy_original else ""))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sample", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--start", help="Start within the sample, e.g. 0:42.2")
    parser.add_argument("--end", help="End within the sample, e.g. 1:25")
    args = parser.parse_args()
    try:
        source = args.sample.resolve(strict=True)
        if not source.is_file():
            raise ValueError("Select an audio file on this computer.")
        export(source, args.output.absolute(), seconds(args.start), seconds(args.end))
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        parser.exit(1, f"Preview not exported: {exc}\n")


if __name__ == "__main__":
    main()
