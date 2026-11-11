#!/usr/bin/env python3
import sys
import os
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageChops

def create_squircle_mask(size, radius_ratio=0.22):
    """Creates a high-quality anti-aliased squircle (rounded rect) mask."""
    scale = 4
    w, h = size[0] * scale, size[1] * scale
    radius = int(min(w, h) * radius_ratio)
    
    mask = Image.new('L', (w, h), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle([0, 0, w, h], radius=radius, fill=255)
    
    return mask.resize(size, Image.Resampling.LANCZOS)

def auto_crop_content(img, threshold=20):
    """Crops empty or very dark outer borders so emblem fills the frame."""
    rgb_img = img.convert('RGB')
    bg = Image.new('RGB', img.size, (10, 14, 26))
    diff = ImageChops.difference(rgb_img, bg)
    diff = ImageEnhance.Color(diff).enhance(0.0)
    bbox = diff.getbbox()
    if bbox:
        # Pad slightly
        w, h = img.size
        left = max(0, bbox[0] - 8)
        top = max(0, bbox[1] - 8)
        right = min(w, bbox[2] + 8)
        bottom = min(h, bbox[3] + 8)
        
        # Make square
        bw = right - left
        bh = bottom - top
        dim = max(bw, bh)
        cx = (left + right) // 2
        cy = (top + bottom) // 2
        
        sq_left = max(0, cx - dim // 2)
        sq_top = max(0, cy - dim // 2)
        sq_right = min(w, sq_left + dim)
        sq_bottom = min(h, sq_top + dim)
        
        return img.crop((sq_left, sq_top, sq_right, sq_bottom))
    return img

def process_and_slice(source_path, target_dirs, preview_path=None):
    if not os.path.exists(source_path):
        print(f"Error: source image not found: {source_path}")
        return False

    orig = Image.open(source_path).convert("RGBA")
    cropped = auto_crop_content(orig)

    sizes = [16, 32, 48, 128]
    for target_dir in target_dirs:
        os.makedirs(target_dir, exist_ok=True)
        for sz in sizes:
            resized = cropped.resize((sz, sz), Image.Resampling.LANCZOS)
            
            # Apply anti-aliased squircle alpha mask
            mask = create_squircle_mask((sz, sz), radius_ratio=0.22)
            final_img = Image.new('RGBA', (sz, sz), (0, 0, 0, 0))
            final_img.paste(resized, (0, 0), mask)
            
            # Sharpen and contrast enhance small favicon sizes for toolbar legibility
            if sz <= 48:
                enhancer = ImageEnhance.Contrast(final_img)
                final_img = enhancer.enhance(1.22)
                final_img = final_img.filter(ImageFilter.UnsharpMask(radius=1.1, percent=140, threshold=2))
            
            out_file = os.path.join(target_dir, f"icon{sz}.png")
            final_img.save(out_file, format="PNG")
            print(f"Saved: {out_file} ({sz}x{sz}, transparent squircle)")

    if preview_path:
        preview_sz = (512, 512)
        p_resized = cropped.resize(preview_sz, Image.Resampling.LANCZOS)
        p_mask = create_squircle_mask(preview_sz, radius_ratio=0.22)
        preview_img = Image.new('RGBA', preview_sz, (0, 0, 0, 0))
        preview_img.paste(p_resized, (0, 0), p_mask)
        preview_img.save(preview_path, format="PNG")
        print(f"Saved High-Res Preview: {preview_path} (512x512)")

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
    preview = os.path.abspath(os.path.join(os.path.dirname(__file__), "../icon-preview.png"))
    
    if process_and_slice(src, targets, preview):
        print("✅ High-contrast transparent icons successfully generated!")
    else:
        sys.exit(1)
