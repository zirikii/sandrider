#!/usr/bin/env python3
"""Generates every texture in Sandrider from seeded noise. No source images.

Writes to unity/Assets/Textures/ and mirrors to preview-3d/public/textures/.
Usage: python tools/generate_textures.py [--only sand,sky] [--seed 7]
"""
import argparse
import math
import shutil
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
UNITY_DIR = ROOT / "unity" / "Assets" / "Textures"
WEB_DIR = ROOT / "preview-3d" / "public" / "textures"
TAU = math.tau

# Direction to the sun in the preview's axes (+x travel, +y up, -z into the scene).
SUN_DIR = np.array([0.60, 0.17, -0.78])
PLANET_DIR = np.array([-0.04, 0.21, -0.97])


def spectral(size, seed, beta=2.0, lo=1.0, hi=1e9, stretch=(1.0, 1.0)):
    """Tileable noise in 0..1, shaped in frequency space."""
    h, w = (size, size) if np.isscalar(size) else size
    rng = np.random.default_rng(seed)
    f = np.fft.fft2(rng.standard_normal((h, w)))
    fy = np.fft.fftfreq(h)[:, None] * h * stretch[1]
    fx = np.fft.fftfreq(w)[None, :] * w * stretch[0]
    r = np.hypot(fx, fy)
    amp = np.where((r >= lo) & (r <= hi), 1.0 / np.maximum(r, 1) ** (beta / 2), 0.0)
    n = np.real(np.fft.ifft2(f * amp))
    a, b = np.percentile(n, [0.5, 99.5])
    return np.clip((n - a) / (b - a), 0, 1)


def uv(size):
    c = (np.arange(size) + 0.5) / size
    return np.meshgrid(c, c)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def ramp(t, stops):
    pos = [s[0] for s in stops]
    cols = np.array([s[1] for s in stops], float)
    return np.stack([np.interp(t, pos, cols[:, i]) for i in range(3)], -1)


def normal_map(height, strength):
    """OpenGL convention (+Y up), wrapping at the borders."""
    size = height.shape[0]
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * size * 0.5 * strength
    dy = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) * size * 0.5 * strength
    n = np.stack([-dx, -dy, np.ones_like(dx)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return (n * 0.5 + 0.5) * 255


def cavity(height, radius):
    f = np.fft.fft2(height)
    k = np.hypot(np.fft.fftfreq(height.shape[0])[:, None], np.fft.fftfreq(height.shape[1])[None, :])
    blur = np.real(np.fft.ifft2(f * np.exp(-((k * radius) ** 2) * 10)))
    return height - blur


def voronoi(size, cells, seed, aspect=1.0):
    """Tileable jittered-grid Voronoi: (F1, F2-F1, cell id)."""
    rng = np.random.default_rng(seed)
    cy = max(1, int(round(cells * aspect)))
    jx, jy = rng.random((cy, cells)), rng.random((cy, cells))
    ids = rng.random((cy, cells))
    u, v = uv(size)
    gx, gy = u * cells, v * cy
    ix, iy = np.floor(gx).astype(int), np.floor(gy).astype(int)
    f1, f2, cid = np.full(u.shape, 9.0), np.full(u.shape, 9.0), np.zeros(u.shape)
    for oy in (-1, 0, 1):
        for ox in (-1, 0, 1):
            a, b = (iy + oy) % cy, (ix + ox) % cells
            d = np.hypot(ix + ox + jx[a, b] - gx, iy + oy + jy[a, b] - gy)
            nearer = d < f1
            f2 = np.where(nearer, f1, np.minimum(f2, d))
            cid = np.where(nearer, ids[a, b], cid)
            f1 = np.where(nearer, d, f1)
    return f1, f2 - f1, cid


def save(name, arr):
    UNITY_DIR.mkdir(parents=True, exist_ok=True)
    WEB_DIR.mkdir(parents=True, exist_ok=True)
    img = Image.fromarray(np.clip(np.rint(arr), 0, 255).astype(np.uint8))
    out = UNITY_DIR / f"{name}.png"
    img.save(out, optimize=True)
    shutil.copyfile(out, WEB_DIR / out.name)
    print(f"{out.name:28s} {img.size[0]}x{img.size[1]} {img.mode:5s} {out.stat().st_size / 1e6:.1f} MB")


def packed(first, rough, third):
    """R = sparkle or metalness, G = roughness, B = height/occlusion."""
    return np.stack([first, rough, third], -1) * 255


def gen_sand(seed):
    n = 2048
    u, v = uv(n)
    warp = spectral(n, seed, 3.4, 1, 24) - 0.5
    warp2 = spectral(n, seed + 1, 2.6, 6, 90) - 0.5
    p = TAU * (26 * u + 5 * v) + warp * 17 + warp2 * 3.2
    ripple = 0.5 + 0.5 * np.sin(p + 0.62 * np.sin(p + 0.5))
    strength = 0.35 + 0.65 * spectral(n, seed + 2, 3.0, 1, 10)
    fine_p = TAU * (91 * u - 14 * v) + warp * 30 + warp2 * 9
    fine = 0.5 + 0.5 * np.sin(fine_p)
    grain = spectral(n, seed + 3, 0.2, 180, 1400)
    body = spectral(n, seed + 4, 2.8, 1, 40)
    height = ripple * strength * 0.72 + fine * 0.07 * (1 - strength) + body * 0.22 + grain * 0.05
    height = (height - height.min()) / np.ptp(height)
    tone = np.clip(0.50 * height + 0.26 * body + 0.24 * grain, 0, 1)
    tone = (tone - tone.min()) / np.ptp(tone)
    albedo = ramp(tone, [(0, (128, 76, 42)), (0.35, (178, 112, 62)), (0.7, (214, 150, 90)), (1, (240, 190, 130))])
    minerals = np.random.default_rng(seed + 5).random((n, n))
    albedo[minerals > 0.9965] *= 0.55
    save("sand_albedo", albedo)
    save("sand_normal", normal_map(height, 0.016))
    sparkle = np.where(np.random.default_rng(seed + 6).random((n, n)) > 0.994, 1.0, 0.0)
    sparkle *= 0.35 + 0.65 * np.random.default_rng(seed + 7).random((n, n))
    save("sand_mask", packed(sparkle, 0.78 + 0.2 * grain - 0.1 * height, height))


def gen_strata(seed):
    """Cutaway face: tilted sediment beds with embedded pebbles."""
    n = 1024
    u, v = uv(n)
    warp = (spectral(n, seed, 3.2, 1, 14) - 0.5) * 0.085
    y = (v + warp) % 1.0
    rng = np.random.default_rng(seed + 1)
    edges = np.sort(rng.random(26))
    tones = rng.random(27)
    tones[-1] = tones[0]
    band = np.zeros_like(y) + tones[0]
    lines = np.zeros_like(y)
    for i, e in enumerate(edges):
        band += (tones[i + 1] - tones[i]) * smooth(e - 0.004, e + 0.004, y)
        lines += np.exp(-(((y - e) / 0.0028) ** 2)) * (0.3 + 0.7 * rng.random())
    lam = 0.5 + 0.5 * np.sin(TAU * (64 * y + 3 * warp))
    grain = spectral(n, seed + 2, 0.4, 60, 700)
    f1, _, cid = voronoi(n, 26, seed + 3)
    pebble = smooth(0.30, 0.16, f1) * (cid > 0.80)
    height = 0.42 * band + 0.10 * lam + 0.2 * grain - 0.25 * np.clip(lines, 0, 1) + 0.5 * pebble
    height = (height - height.min()) / np.ptp(height)
    tone = np.clip(0.62 * band + 0.14 * lam + 0.24 * grain, 0, 1)
    albedo = ramp(tone, [(0, (74, 40, 30)), (0.4, (126, 72, 44)), (0.75, (170, 106, 60)), (1, (204, 146, 92))])
    albedo *= (1 - 0.45 * np.clip(lines, 0, 1))[..., None]
    stone = ramp(cid, [(0, (70, 60, 62)), (1, (150, 116, 92))]) * (0.7 + 0.3 * grain)[..., None]
    albedo = albedo * (1 - pebble[..., None]) + stone * pebble[..., None]
    save("strata_albedo", albedo)
    save("strata_normal", normal_map(height, 0.02))


def gen_carapace(seed):
    """Skarn armour: verdigris-patinated growth plates with worn copper rims.

    u wraps around the body, v runs head to tail across one ring."""
    n = 1024
    u, v = uv(n)
    f1, edge, cid = voronoi(n, 9, seed, 1.0)
    plate = smooth(0.02, 0.16, edge)
    growth_warp = spectral(n, seed + 1, 2.6, 2, 40) - 0.5
    growth = 0.5 + 0.5 * np.sin(TAU * (38 * v) + growth_warp * 16 + cid * 9)
    ribs = 0.5 + 0.5 * np.cos(TAU * 24 * u + growth_warp * 2.0)
    pits = spectral(n, seed + 2, 1.0, 40, 400)
    scratches = np.clip(spectral(n, seed + 3, 1.2, 8, 500, (0.12, 1.0)) - 0.76, 0, 1) * 4
    dome = np.clip(1 - f1 * 0.9, 0, 1)
    height = 0.42 * plate + 0.24 * dome + 0.09 * growth * plate + 0.13 * ribs + 0.12 * pits - 0.06 * scratches
    height = (height - height.min()) / np.ptp(height)
    patina = spectral(n, seed + 4, 2.4, 2, 60)
    base = ramp(np.clip(0.55 * patina + 0.3 * cid + 0.15 * pits, 0, 1),
                [(0, (26, 34, 46)), (0.4, (38, 62, 72)), (0.7, (62, 104, 104)), (1, (112, 148, 132))])
    worn = np.clip(smooth(0.20, 0.06, edge) * smooth(0.0, 0.05, edge) * 0.9 + scratches * 0.7, 0, 1)
    worn *= 0.45 + 0.55 * pits
    copper = ramp(pits, [(0, (142, 74, 44)), (1, (224, 146, 92))])
    albedo = base * (1 - worn[..., None]) + copper * worn[..., None]
    albedo *= (0.42 + 0.58 * smooth(0.0, 0.07, edge))[..., None] * (0.82 + 0.18 * growth)[..., None]
    dust = smooth(0.55, 0.9, spectral(n, seed + 5, 2.2, 2, 80))[..., None] * 0.35
    albedo = albedo * (1 - dust) + np.array([176, 122, 78]) * dust
    save("carapace_albedo", albedo)
    save("carapace_normal", normal_map(height, 0.03))
    metal = np.clip(0.25 + 0.6 * worn - dust[..., 0], 0, 1)
    rough = np.clip(0.52 + 0.22 * pits - 0.22 * worn + dust[..., 0] * 0.8 - 0.1 * dome, 0.2, 1)
    save("carapace_mask", packed(metal, rough, height))


def gen_basalt(seed):
    n = 1024
    u, v = uv(n)
    broad = spectral(n, seed, 2.4, 1, 60)
    fine = spectral(n, seed + 1, 1.2, 20, 500)
    chisel = spectral(n, seed + 2, 1.8, 3, 300, (0.35, 1.0))
    f1, edge, cid = voronoi(n, 7, seed + 3, 1.6)
    crack = smooth(0.05, 0.0, edge + (fine - 0.5) * 0.05)
    p1, _, pid = voronoi(n, 70, seed + 4)
    vesicle = smooth(0.34, 0.12, p1) * (pid > 0.62)
    height = 0.42 * broad + 0.24 * chisel + 0.16 * fine + 0.16 * cid - 0.4 * crack - 0.2 * vesicle
    height = (height - height.min()) / np.ptp(height)
    tone = np.clip(0.4 * broad + 0.35 * fine + 0.25 * chisel, 0, 1)
    albedo = ramp(tone, [(0, (18, 17, 22)), (0.5, (44, 42, 50)), (1, (92, 86, 90))])
    rust = smooth(0.62, 0.92, spectral(n, seed + 5, 2.0, 2, 120))[..., None] * 0.5
    albedo = albedo * (1 - rust) + np.array([112, 62, 38]) * rust
    albedo *= (1 - 0.65 * crack - 0.4 * vesicle)[..., None]
    save("basalt_albedo", albedo)
    save("basalt_normal", normal_map(height, 0.03))
    save("basalt_mask", packed(np.zeros_like(u), np.clip(0.62 + 0.3 * fine - 0.15 * chisel, 0, 1), height))


def gen_hull(seed):
    """Weathered cast-concrete and plate steel for the dredgers."""
    n = 1024
    u, v = uv(n)
    rng = np.random.default_rng(seed)
    tone, seam = np.zeros((n, n)), np.zeros((n, n))
    rows = np.array([0, .18, .3, .52, .66, .85, 1.0])
    for a, b in zip(rows[:-1], rows[1:]):
        cols = np.concatenate([[0], np.sort(rng.random(rng.integers(3, 6)) * 0.9 + 0.05), [1]])
        for c, d in zip(cols[:-1], cols[1:]):
            m = (v >= a) & (v < b) & (u >= c) & (u < d)
            tone[m] = rng.random()
            dist = np.minimum(np.minimum(v - a, b - v), np.minimum(u - c, d - u))
            seam[m] = smooth(0.0042, 0.0, dist)[m]
    grime = spectral(n, seed + 1, 2.2, 1, 90)
    fine = spectral(n, seed + 2, 0.8, 40, 500)
    streak = spectral(n, seed + 3, 1.6, 2, 400, (1.0, 0.05))
    height = 0.5 + 0.12 * tone + 0.12 * fine - 0.5 * seam
    base = ramp(np.clip(0.45 * tone + 0.35 * grime + 0.2 * fine, 0, 1),
                [(0, (60, 58, 60)), (0.5, (104, 98, 92)), (1, (150, 138, 122))])
    rust = np.clip(smooth(0.6, 0.95, streak) * 0.7 + seam * 0.4, 0, 1)[..., None]
    albedo = base * (1 - rust) + np.array([118, 62, 34]) * rust
    save("hull_albedo", albedo * (1 - 0.5 * seam)[..., None])
    save("hull_normal", normal_map(height, 0.02))
    save("hull_mask", packed(0.3 * (1 - rust[..., 0]), np.clip(0.55 + 0.3 * grime + 0.1 * fine, 0, 1), height))


def gen_plume(seed):
    """2x2 atlas of billowing sand puffs; RGB carries baked top-light."""
    half, out = 512, np.zeros((1024, 1024, 4))
    for i in range(4):
        c = (np.arange(half) + 0.5) / half * 2 - 1
        x, y = np.meshgrid(c, c)
        big = spectral(half, seed + i * 9, 3.0, 2, 30) - 0.5
        mid = spectral(half, seed + i * 9 + 1, 2.2, 5, 110) - 0.5
        r = np.hypot(x, y)
        density = np.clip(1.02 - r * 1.2 + big * 0.95 + mid * 0.5, 0, 1) * smooth(0.98, 0.55, r)
        light = np.clip(0.60 + (np.roll(density, 14, 0) - density) * -0.9 - y * 0.22 + mid * 0.35, 0.2, 1)
        a = np.clip(density ** 1.25 * 0.95, 0, 1)
        gy, gx = divmod(i, 2)
        tile = np.concatenate([np.repeat(light[..., None], 3, -1), a[..., None]], -1)
        out[gy * half:(gy + 1) * half, gx * half:(gx + 1) * half] = tile
    save("plume_atlas", out * 255)


def gen_lumen(seed):
    """Luminous pollen-mist wisp, additive: gold core shading into blue filaments."""
    n = 512
    c = (np.arange(n) + 0.5) / n * 2 - 1
    x, y = np.meshgrid(c, c)
    r, a = np.hypot(x, y), np.arctan2(y, x)
    warp = spectral(n, seed, 3.0, 2, 20) - 0.5
    swirl = 0.5 + 0.5 * np.sin(3 * a + r * 9 + warp * 9)
    wisp = spectral(n, seed + 1, 2.2, 3, 90)
    d = np.clip(1.05 - r * 1.15 + warp * 0.8, 0, 1) * smooth(0.98, 0.4, r)
    d = d ** 1.4 * (0.35 + 0.65 * swirl) * (0.45 + 0.9 * wisp)
    col = ramp(np.clip(r * 1.15 + warp * 0.6, 0, 1),
               [(0, (255, 226, 150)), (0.4, (255, 184, 84)), (0.68, (110, 160, 235)), (1, (40, 96, 220))])
    save("lumen_sprite", np.concatenate([col, (np.clip(d, 0, 1) * 255)[..., None]], -1))


def gen_grain(_seed):
    """Soft round dot shared by sand grains and sparks."""
    u, v = uv(64)
    r = np.hypot(u - 0.5, v - 0.5) * 2
    alpha = 1 - smooth(0.25, 1.0, r)
    save("grain_dot", np.concatenate([np.full((64, 64, 3), 255.0), (alpha * 255)[..., None]], -1))


def gen_sky(seed):
    """Equirectangular dusk: ochre haze, streaked cirrus, ringed planet."""
    w, h = 4096, 2048
    lon = ((np.arange(w) + 0.5) / w - 0.5) * TAU
    lat = (0.5 - (np.arange(h) + 0.5) / h) * math.pi
    lon, lat = np.meshgrid(lon, lat)
    d = np.stack([np.cos(lat) * np.cos(lon), np.sin(lat), np.cos(lat) * np.sin(lon)], -1)
    sun = SUN_DIR / np.linalg.norm(SUN_DIR)
    elev = d[..., 1]
    mu = d @ sun
    sky = ramp(np.clip(elev, -0.05, 1),
               [(-0.05, (196, 118, 62)), (0.0, (222, 142, 78)), (0.07, (214, 130, 76)), (0.18, (176, 98, 72)),
                (0.36, (112, 68, 76)), (0.62, (56, 44, 68)), (1, (24, 24, 46))]) / 255
    glow = np.clip(mu, 0, 1)[..., None]
    sky = sky * (0.72 + 0.36 * glow ** 2)
    sky += np.array([1.0, 0.62, 0.26]) * (0.42 * glow ** 10 + 0.5 * glow ** 90)

    stars = np.random.default_rng(seed).random((h, w))
    sky += ((stars > 0.99965) * smooth(0.35, 0.8, elev) * 0.6)[..., None]

    p = PLANET_DIR / np.linalg.norm(PLANET_DIR)
    right = np.cross(p, [0, 1, 0]); right /= np.linalg.norm(right)
    up = np.cross(right, p)
    front = d @ p > 0
    px, py = (d @ right) / 0.135, (d @ up) / 0.135
    rr = np.hypot(px, py)
    disc = smooth(1.0, 0.985, rr) * front
    pz = np.sqrt(np.clip(1 - rr ** 2, 0, 1))
    light = np.array([sun @ right, sun @ up, 0.35]); light /= np.linalg.norm(light)
    lit = np.clip(px * light[0] + py * light[1] + pz * light[2], 0, 1)
    tilt = 0.42
    ax, ay = px * math.cos(tilt) + py * math.sin(tilt), -px * math.sin(tilt) + py * math.cos(tilt)
    bands = 0.5 + 0.5 * np.sin(ay * 17 + 1.6 * np.sin(ay * 7 + 0.6 * ax))
    surf = ramp(bands, [(0, (142, 116, 128)), (1, (214, 178, 160))]) / 255
    haze = (0.5 + 0.3 * smooth(0.1, 0.5, elev))[..., None]
    planet = sky * (1 - haze * 0.55) + surf * lit[..., None] * haze * 0.95
    ring_r = np.hypot(ax, ay / 0.23)
    ring_a = smooth(1.32, 1.36, ring_r) * smooth(2.25, 2.15, ring_r) * (0.35 + 0.65 * (0.5 + 0.5 * np.sin(ring_r * 41)))
    ring_a *= 1 - 0.85 * smooth(1.74, 1.77, ring_r) * smooth(1.85, 1.82, ring_r)
    behind = (ay > 0) & (rr < 1)
    sky = sky * (1 - disc[..., None]) + planet * disc[..., None]
    ring = (ring_a * front * ~behind * 0.42)[..., None]
    sky = sky * (1 - ring) + np.array([0.93, 0.72, 0.58]) * ring

    streak = spectral((h, w), seed + 1, 2.6, 3, 500, (1.0, 0.17))
    puffs = spectral((h, w), seed + 2, 2.2, 6, 900, (1.0, 0.33))
    cloud = smooth(0.52, 0.95, 0.68 * streak + 0.32 * puffs) * smooth(0.02, 0.12, elev) * smooth(0.75, 0.3, elev)
    lit_cloud = np.array([0.92, 0.50, 0.32]) + np.array([0.5, 0.36, 0.2]) * glow ** 6
    sky = sky * (1 - 0.62 * cloud[..., None]) + lit_cloud * 0.62 * cloud[..., None]

    dust = np.exp(-np.abs(elev) * 11)[..., None] * 0.7
    sky = sky * (1 - dust) + (np.array([0.80, 0.49, 0.27]) + np.array([0.34, 0.24, 0.12]) * glow ** 6) * dust
    dither = np.random.default_rng(seed + 3).random((h, w, 1)) - 0.5
    save("sky_dusk", np.clip(sky, 0, 1) * 255 + dither)


GENERATORS = {
    "sand": gen_sand, "strata": gen_strata, "carapace": gen_carapace, "basalt": gen_basalt,
    "hull": gen_hull, "plume": gen_plume, "lumen": gen_lumen, "sky": gen_sky, "grain": gen_grain,
}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--only", default=",".join(GENERATORS))
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()
    for i, name in enumerate(GENERATORS):
        if name in args.only.split(","):
            GENERATORS[name](args.seed * 1000 + i * 100)


if __name__ == "__main__":
    main()
