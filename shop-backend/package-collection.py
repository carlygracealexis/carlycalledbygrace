#!/usr/bin/env python3
"""Prepare a private, ordered ZIP; does not read credentials or upload anything."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import unicodedata
import zipfile

SKU = re.compile(r"CCBG-MUS-[0-9]{4}\Z")
LIMIT = 250 * 1024 * 1024
SITE = Path(__file__).resolve().parents[1]


def outside_repo(directory, site=SITE):
    resolved = Path(directory).expanduser().resolve(strict=True)
    if not resolved.is_dir() or resolved.is_relative_to(site):
        raise ValueError("Pick an existing private folder outside the website repository.")
    if any((p / ".git").is_file() or (p / ".git" / "HEAD").is_file() for p in [resolved, *resolved.parents]):
        raise ValueError("Keep masters and ZIPs outside all Git working trees.")
    return resolved


def display_title(text):
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    safe = re.sub(r"[^A-Za-z0-9 -]+", " ", plain)
    return re.sub(r" +", " ", safe).strip(" -")[:90].rstrip(" -") or "Track"


def confirm_mp3(file):
    """Optional genuine format check with an installed ffprobe; no new service."""
    command = ["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries",
               "format=format_name:stream=codec_name", "-of", "json", os.fspath(file)]
    try:
        result = subprocess.run(command, check=True, capture_output=True, text=True, timeout=30)
        parsed = json.loads(result.stdout)
    except (subprocess.SubprocessError, ValueError) as error:
        raise ValueError("A collection member could not be read as MP3.") from error
    if parsed.get("format", {}).get("format_name") != "mp3" or not any(
            stream.get("codec_name") == "mp3" for stream in parsed.get("streams", [])):
        raise ValueError("A collection member is not an MP3.")


def package(catalog, sku, folder, site=SITE, inspect_mp3=confirm_mp3):
    folder = outside_repo(folder, site)
    if not isinstance(sku, str) or not SKU.fullmatch(sku):
        raise ValueError("Invalid collection SKU.")
    product = catalog.get(sku)
    if not isinstance(product, dict) or product.get("kind") != "collection":
        raise ValueError("SKU is not a collection.")
    tracks = product.get("tracks")
    if (not isinstance(tracks, list) or not 2 <= len(tracks) <= 30 or
            not all(isinstance(s, str) and SKU.fullmatch(s) for s in tracks) or len(set(tracks)) != len(tracks)):
        raise ValueError("A collection must contain 2–30 distinct track SKUs.")
    entries, size = [], 0
    for index, track in enumerate(tracks, 1):
        row = catalog.get(track)
        if (not isinstance(row, dict) or row.get("kind", "track") != "track" or
                not isinstance(row.get("title"), str) or not row["title"].strip() or
                (row.get("sandboxOnly") and not product.get("sandboxOnly"))):
            raise ValueError("Invalid member: " + track)
        subfolder = folder / track
        src = subfolder / "master.mp3"
        if subfolder.is_symlink() or src.is_symlink() or not src.is_file():
            raise ValueError("Missing regular master.mp3 for " + track)
        fsize = src.stat().st_size
        if fsize == 0 or size + fsize > LIMIT:
            raise ValueError("Empty member or collection exceeds 250 MiB.")
        size += fsize
        inspect_mp3(src)
        entries.append((src, f"{index:02d} - {display_title(row['title'])}.mp3"))
    output_dir = folder / sku
    if output_dir.is_symlink():
        raise ValueError("Collection folder must not be a symlink.")
    output_dir.mkdir(mode=0o700, exist_ok=True)
    output = output_dir / "collection.zip"
    # Open exclusively, with restrictive permissions, and remove incomplete outputs.
    fd = os.open(output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, "wb") as stream:
            with zipfile.ZipFile(stream, "w", zipfile.ZIP_STORED) as archive:
                for source, name in entries:
                    info = zipfile.ZipInfo(name)
                    info.external_attr = 0o100600 << 16
                    with source.open("rb") as item, archive.open(info, "w") as dest:
                        shutil.copyfileobj(item, dest, 1024 * 1024)
        with zipfile.ZipFile(output) as archive:
            if archive.namelist() != [name for _, name in entries] or archive.testzip() is not None:
                raise ValueError("ZIP integrity check failed.")
    except BaseException:
        output.unlink(missing_ok=True)
        raise
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sku")
    parser.add_argument("private_folder")
    parser.add_argument("--catalog", type=Path, default=Path(__file__).with_name("functions") / "products.json")
    args = parser.parse_args()
    try:
        print(package(json.loads(args.catalog.read_text(encoding="utf8")), args.sku, args.private_folder))
    except (OSError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
