"""Read one public portrait; write a small, metadata-free WebP to stdout."""
import io
import sys
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 16_000_000
data = sys.stdin.buffer.read(8 * 1024 * 1024 + 1)
if not data or len(data) > 8 * 1024 * 1024:
    raise ValueError("Thumbnail input exceeds size limit")
with Image.open(io.BytesIO(data), formats=["PNG", "JPEG", "WEBP", "GIF"]) as source:
    if source.width * source.height > Image.MAX_IMAGE_PIXELS:
        raise ValueError("Thumbnail input exceeds pixel limit")
    source.seek(0)
    thumb = ImageOps.exif_transpose(source).convert("RGBA")
    thumb.thumbnail((192, 192), Image.Resampling.LANCZOS)
    clean = Image.new("RGBA", thumb.size)
    clean.paste(thumb)
    clean.save(sys.stdout.buffer, "WEBP", quality=80, method=4)
