#!/usr/bin/env python3
import sys
import os
from PIL import Image

def slice_icon(source_path, target_dirs):
    if not os.path.exists(source_path):
        print(f"Error: source image not found: {source_path}")
        return False
    
    img = Image.open(source_path)
    img = img.convert("RGBA")
    
    sizes = [16, 32, 48, 128]
    for target_dir in target_dirs:
        os.makedirs(target_dir, exist_ok=True)
        for size in sizes:
            out_img = img.resize((size, size), Image.Resampling.LANCZOS)
            out_path = os.path.join(target_dir, f"icon{size}.png")
            out_img.save(out_path, format="PNG")
            print(f"Saved: {out_path} ({size}x{size})")
    return True

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python3 generate-icons.py <source_image_path>")
        sys.exit(1)
    
    src = sys.argv[1]
    targets = [
        os.path.abspath(os.path.join(os.path.dirname(__file__), "../chrome-extension/icons")),
        os.path.abspath(os.path.join(os.path.dirname(__file__), "../firefox-extension/icons"))
    ]
    if slice_icon(src, targets):
        print("Icons successfully sliced for Chrome and Firefox extensions!")
    else:
        sys.exit(1)
