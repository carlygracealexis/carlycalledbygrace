"""Downsize public Notion covers without copying their metadata."""
import io
import sys
import warnings

from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 30_000_000
warnings.simplefilter("error", Image.DecompressionBombWarning)
with Image.open(io.BytesIO(sys.stdin.buffer.read())) as source:
    image = ImageOps.exif_transpose(source)
    image.thumbnail((1280, 800), Image.Resampling.LANCZOS)
    image = image.convert("RGBA" if "transparency" in image.info or "A" in image.getbands() else "RGB")
    image.save(sys.stdout.buffer, format="WEBP", quality=82, method=4)
