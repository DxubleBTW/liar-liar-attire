"""All sound of the film: the recorded voice, and music and effects that are made here from plain math.
uv run --with numpy --with scipy --with soundfile --with pyloudnorm python sound/make.py"""
import json
from pathlib import Path

import numpy as np
import pyloudnorm as pyln
import soundfile as sf
from scipy.signal import butter, fftconvolve, sosfilt, sosfiltfilt

SR = 48000
OUT = Path("public/sound")
D = json.loads((OUT / "cues.json").read_text())
BEAT, LONG, END, ASK = D["beat"], D["length"], D["end"], D["ask"]
PART = {p["id"]: p for p in D["parts"]}
N = int(LONG * SR)
rng = np.random.default_rng(28)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
T = lambda s: np.arange(int(s * SR)) / SR
TAU = 2 * np.pi


def band(x, kind, f, order=2):
    return sosfilt(butter(order, f, kind, fs=SR, output="sos"), x)


def noise(s):
    return rng.standard_normal(int(s * SR))


def fade(x, a=0.002, r=0.01):
    n, m = max(1, int(a * SR)), max(1, int(r * SR))
    x = x.copy()
    x[:n] *= np.linspace(0, 1, n)
    x[-m:] *= np.linspace(1, 0, m)
    return x


def peak(x, to=1.0):
    return x / (np.abs(x).max() + 1e-9) * to


def mix(*parts):
    n = max(int(at * SR) + len(s) for at, _, s in parts)
    out = np.zeros(n)
    for at, g, s in parts:
        i = int(at * SR)
        out[i : i + len(s)] += g * s
    return out


def sweep(s, f0, f1, top=0.5, wide=1.5):
    """Air that moves from one color to another."""
    n = int(s * SR)
    p, x, out = np.linspace(0, 1, n), rng.standard_normal(n), np.zeros(n)
    steps = 20
    for i, f in enumerate(np.geomspace(f0, f1, steps)):
        out += band(x, "band", [f / wide, min(f * wide, SR * 0.45)]) * np.clip(1 - np.abs(p * (steps - 1) - i), 0, 1)
    return peak(out * np.where(p < top, (p / top) ** 2, ((1 - p) / (1 - top)) ** 1.7))


def wood(f, s=0.09, n=0.3):
    t = T(s)
    return fade(np.sin(TAU * f * t * (1 + 0.2 * np.exp(-t / 0.005))) * np.exp(-t / (s / 4.5)) + n * band(noise(s), "high", 2500) * np.exp(-t / 0.003), 0.0005, 0.01)


def bell(note, s, hard=0.8, decay=0.5, ratio=2.0):
    t, f = T(s), hz(note)
    return fade(np.sin(TAU * f * t + hard * np.exp(-t / 0.12) * np.sin(TAU * f * ratio * t)) * np.exp(-t / decay), 0.003, 0.03)


def string(note, s, bright=0.5, mute=0.0):
    """A plucked string."""
    f = hz(note)
    p = int(SR / f)
    line = band(rng.uniform(-1, 1, p + 400), "low", 1000 + 7000 * bright)[400:]
    line -= line.mean()
    out = np.empty(int(s * SR))
    for i in range(0, len(out), p):
        part = out[i : i + p]
        part[:] = line[: len(part)]
        line = (0.498 - 0.05 * mute) * (line + np.roll(line, 1))
    return fade(peak(out), 0.001, 0.04)


def flutter(s, k):
    """Cloth that moves: soft air with an uneven beat."""
    n = int(s * SR)
    p = np.linspace(0, 1, n)
    low = np.interp(p, np.linspace(0, 1, 14), rng.uniform(0.25, 1, 14))
    return peak(band(band(rng.standard_normal(n), "low", 2600 + 500 * (k % 3)), "high", 260) * low * np.sin(np.pi * p**0.55) ** 1.4)


SCALE = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84, 86, 88, 91, 93]
up = lambda k: SCALE[int(k) % len(SCALE)]


def effect(name, k):
    if name == "roll":  # paper that comes down and lands on the beat
        return mix((0, 0.55, sweep(0.5, 500, 2400, 0.8)), (0.42, 0.18, band(noise(0.14), "high", 3500) * np.exp(-T(0.14) / 0.04)), (0.495, 1.0, wood(74, 0.3, 0.02)), (0.495, 0.35, band(noise(0.1), "low", 900) * np.exp(-T(0.1) / 0.025)))
    if name == "cloth":
        return flutter(0.62, k) * 0.7
    if name == "hanger":
        t = T(0.7)
        ring = sum(a * np.sin(TAU * f * t) * np.exp(-t / d) for f, a, d in [(2310, 0.5, 0.12), (3890, 0.35, 0.08), (5630, 0.2, 0.05), (1490, 0.3, 0.16)])
        return mix((0, 0.9, wood(610, 0.1, 0.4)), (0.004, 0.35, fade(ring, 0.001, 0.05)), (0.11, 0.35, wood(540, 0.08, 0.3)))
    if name == "tick":
        return mix((0, 0.8, wood(hz(up(k) + 12), 0.07, 0.25)), (0, 0.5, bell(up(k) + 12, 0.25, 0.4, 0.07)))
    if name == "stick":
        return mix((0, 0.9, wood(hz(SCALE[k % 7] + 12), 0.06, 0.6)), (0, 0.25, bell(SCALE[k % 7] + 24, 0.2, 0.3, 0.05)))
    if name == "swish":
        return sweep(0.55, 420, 1900, 0.5) * 0.7
    if name == "thud":
        return mix((0, 1, wood(98, 0.3, 0.05)), (0, 0.5, wood(196, 0.16, 0.2)))
    if name == "draw":
        return fade(sweep(0.16, 1800, 4200, 0.3, 1.3), 0.004, 0.03) * 0.6
    if name == "no":  # two notes down, as when somebody is caught
        return mix((0, 0.8, bell(67, 0.35, 0.9, 0.12)), (0.12, 1, bell(61, 0.6, 1.1, 0.2)))
    if name == "ok":
        a = [72, 74, 76, 79, 81, 84, 86, 88][k % 8]
        return mix((0, 0.7, bell(a, 0.4, 0.4, 0.12)), (0.07, 1, bell(a + 7, 0.6, 0.4, 0.2)))
    if name == "done":
        return mix(*[(i * 0.075, 0.8, bell(n, 1.1, 0.5, 0.32)) for i, n in enumerate([72, 76, 79, 84])])
    if name == "pop":
        t = T(0.12)
        return fade(np.sin(TAU * np.cumsum(260 + 420 * (t / 0.12) ** 0.6) / SR) * np.exp(-t / 0.035), 0.002, 0.02)
    if name == "paper":
        return mix((0, 0.7, fade(band(noise(0.22), "band", [1500, 7000]) * np.interp(T(0.22), np.linspace(0, 0.22, 9), rng.uniform(0.1, 1, 9)) * np.exp(-T(0.22) / 0.08), 0.004, 0.03)), (0.01, 0.4, wood(210, 0.1, 0.1)))
    if name == "card":
        return mix((0, 0.8, fade(band(noise(0.045), "band", [1800 + 90 * (k % 12), 6500]) * np.exp(-T(0.045) / 0.01), 0.001, 0.01)), (0.002, 0.4, wood(420 + 25 * (k % 9), 0.05, 0.1)))
    if name == "static":
        x = np.repeat(rng.uniform(-1, 1, int(0.8 * SR / 9) + 1), 9)[: int(0.8 * SR)]
        return fade(band(x, "band", [900, 5200]) * np.interp(T(0.8), [0, 0.35, 0.8], [0, 1, 0]), 0.01, 0.05) * 0.5
    if name == "brush":
        a, b = (700, 1900) if k % 2 else (1900, 700)
        return fade(sweep(0.24, a, b, 0.4, 1.35), 0.01, 0.04) * 0.7
    if name == "box":
        return mix((0, 1, wood(82, 0.35, 0.04)), (0, 0.6, band(noise(0.16), "low", 1100) * np.exp(-T(0.16) / 0.035)), (0.06, 0.4, wood(120, 0.2, 0.05)))
    if name == "flap":
        return mix((0, 0.5, sweep(0.3, 300, 1100, 0.6)), (0.26, 0.9, wood(150 + 40 * k, 0.16, 0.2)))
    if name == "click":
        return mix((0, 1, wood(1500, 0.03, 0.9)), (0.07, 0.6, wood(1900, 0.025, 0.9)))
    if name == "sew":  # a sewing machine
        out, t = [], 0.0
        for i in range(int(k * 1.6)):
            out += [(t, 0.9, wood(330, 0.045, 0.7)), (t + 0.028, 0.5, wood(520, 0.03, 0.9))]
            t += 0.064
        return mix(*out)
    if name == "wipe":
        return mix((0, 0.7, sweep(0.5, 900, 2600, 0.5, 1.3)), (0.44, 0.35, bell(up(k + 3) + 12, 0.3, 0.3, 0.08)))
    if name == "peel":
        return fade(sweep(0.22, 900, 3800, 0.8, 1.4), 0.004, 0.02) * 0.8
    if name == "rip":
        t = T(0.42)
        teeth = (rng.uniform(0, 1, len(t)) < 0.02) * rng.uniform(-1, 1, len(t))
        return mix((0, 1, peak(fade(band(teeth, "band", [1200, 7000]) + 0.02 * band(noise(0.42), "band", [900, 5000]), 0.004, 0.1))), (0.1, 0.4, sweep(0.5, 1500, 300, 0.3)))
    if name == "tag":
        return mix((0, 0.6, sweep(0.14, 700, 2200, 0.8)), (0.13, 0.9, wood(310, 0.09, 0.35)), (0.15, 0.3, band(noise(0.08), "high", 3000) * np.exp(-T(0.08) / 0.015)))
    if name == "button":
        return mix((0, 1, wood(1900 + 130 * (k % 13), 0.028, 0.5)), (0, 0.4, wood(900 + 70 * (k % 7), 0.03, 0.1)))
    if name == "rattle":
        return mix(*[(rng.uniform(0, 1.3), rng.uniform(0.2, 0.7), wood(1700 + 900 * rng.uniform(), 0.026, 0.5)) for _ in range(90)])
    if name == "drop":
        return mix((0, 0.7, sweep(0.6, 1800, 300, 0.25)), (0.62, 0.7, wood(90, 0.25, 0.05)))
    raise KeyError(name)


LOUD = {"roll": 0.5, "cloth": 0.42, "hanger": 0.3, "tick": 0.3, "stick": 0.28, "swish": 0.3, "thud": 0.6, "draw": 0.25, "no": 0.32, "ok": 0.24, "done": 0.34, "pop": 0.4, "paper": 0.38, "card": 0.3, "static": 0.3, "brush": 0.34, "box": 0.6, "flap": 0.45, "click": 0.4, "sew": 0.26, "wipe": 0.28, "peel": 0.34, "rip": 0.6, "tag": 0.42, "button": 0.3, "rattle": 0.3, "drop": 0.45}


class Track:
    def __init__(self):
        self.x = np.zeros((2, N + SR * 4))

    def add(self, s, at, gain=1.0, pan=0.0):
        i = max(0, int(at * SR))
        s = s[: self.x.shape[1] - i]
        for c, g in enumerate([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)]):
            self.x[c, i : i + len(s)] += s * g * gain


def room(x, wet, s=1.3, dark=5000):
    t = T(s)
    out = np.zeros_like(x)
    for c in range(2):
        tail = band(rng.standard_normal(len(t)), "low", dark) * np.exp(-t / (s / 5.5))
        out[c] = x[c] + wet * fftconvolve(x[c], tail / np.sqrt((tail**2).sum()))[: x.shape[1]]
    return out


# ------------------------------------------------------------------ effects
fx = Track()
made = {}
for at, name, loud, side, kind in D["cues"]:
    key = (name, kind if name not in ("swish", "roll", "thud", "no", "pop") else 0)
    if key not in made:
        made[key] = peak(effect(*key))
    fx.add(made[key], at, loud * LOUD[name], side * 0.7)
fx = room(fx.x, 0.14, 0.9)[:, :N]

# ------------------------------------------------------------------ music: 112 beats a minute, C major
S = {i: PART[f"{i:02d}"]["start"] for i in range(1, 10)}
b = lambda t: round(t / BEAT)  # a second as a beat
CHORDS = [([64, 67, 69, 72], 41), ([62, 67, 71, 74], 43), ([62, 67, 71, 76], 40), ([64, 67, 69, 72], 45), ([64, 69, 72, 76], 41), ([62, 65, 71, 74], 43), ([64, 67, 72, 74], 36), ([64, 67, 72, 76], 40)]
last = b(END)
quiet = lambda k: b(ASK) <= k < b(ASK) + 4  # only one chord hangs while the film asks "Does it work?"


def kick():
    t = T(0.26)
    return fade(np.sin(TAU * np.cumsum(47 + 110 * np.exp(-t / 0.02)) / SR) * np.exp(-t / 0.085) + 0.1 * wood(1800, 0.26, 0.5), 0.001, 0.03)


def clap():
    t = T(0.2)
    e = sum(np.exp(-np.clip(t - d, 0, None) / 0.006) * (t >= d) for d in (0, 0.011, 0.021)) + 0.9 * np.exp(-np.clip(t - 0.03, 0, None) / 0.045) * (t >= 0.03)
    return peak(fade(band(noise(0.2), "band", [900, 5200]) * e, 0.0005, 0.03))


def snap():
    t = T(0.11)
    return peak(fade(band(noise(0.11), "band", [1700, 4800]) * (np.exp(-t / 0.014) + 0.6 * np.exp(-np.abs(t - 0.011) / 0.003)), 0.0005, 0.02))


def hat(s=0.05):
    return fade(band(noise(s), "high", 7500, 4) * np.exp(-T(s) / (s / 4)), 0.0005, 0.005)


def bass(note, beats):
    t = T(BEAT * beats)
    f = hz(note)
    saw = sum(np.sin(TAU * f * h * t) / h * np.exp(-t * h * 2.4) for h in range(1, 9))
    return fade(np.tanh(1.3 * saw) * np.exp(-t / 0.45), 0.004, 0.02)


K, CL, SN = kick(), [clap() for _ in range(3)], [snap() for _ in range(3)]
keys, guitar, low, drums, tune = (Track() for _ in range(5))
swing = lambda x: x + (0.045 if round(x * 4) % 2 else 0)
for k in range(0, last):  # every beat
    bar, q = divmod(k, 4)
    chord, root = CHORDS[bar % 8]
    if quiet(k):
        if k == b(ASK):  # one soft chord hangs in the air
            for i, n in enumerate(chord):
                keys.add(bell(n - 12, 3.0, 0.35, 1.3, 1.0), k * BEAT, 0.2, (i - 1.5) * 0.3)
        continue
    t = lambda x: (k + swing(x)) * BEAT + rng.normal(0, 0.002)
    s = k * BEAT
    intro, full = s < S[2] - 0.01, s >= S[3]
    thin = S[6] <= s < S[7] or s < S[2] or (S[8] <= s < S[8] + 9)
    # Chords on the off-beats, and one long soft one for each bar.
    for x, g in [(0.5, 1.0)] + ([(0.75, 0.5)] if q == 3 else []):
        for i, n in enumerate(chord):
            keys.add(bell(n, 0.3, 0.9, 0.13), t(x), 0.13 * g, (i - 1.5) * 0.3)
    if q == 0:
        for i, n in enumerate(chord):
            keys.add(bell(n - 12, 2.2, 0.5, 0.9, 1.0), s, 0.1, (i - 1.5) * 0.25)
    # A muted guitar in sixteenths.
    if not intro:
        for x, g in [[(0, 0.9), (0.5, 0.4), (0.75, 0.8)], [(0.25, 0.7), (0.5, 0.9)], [(0, 0.5), (0.25, 0.8), (0.75, 0.9)], [(0.25, 0.8), (0.5, 0.4), (0.75, 0.6)]][q]:
            for n in chord[1:3]:
                guitar.add(string(n, 0.16, 0.5, 0.9), t(x), 0.16 * g * rng.uniform(0.85, 1.1), -0.45)
    if not intro:
        for x, l, up8, g in [[(0, 0.7, 0, 1), (0.75, 0.25, 12, 0.7)], [(0.5, 0.4, 0, 0.8)], [(0, 0.45, 0, 0.9), (0.5, 0.25, 12, 0.6), (0.75, 0.3, 7, 0.7)], [(0.25, 0.3, 0, 0.7), (0.5, 0.5, 12, 0.7)]][q]:
            if not thin or q in (0, 2):
                low.add(bass(root + up8, l), t(x), 0.3 * g)
    if not intro and not thin:
        drums.add(K, s, 0.42)
    elif not intro and q in (0, 2):
        drums.add(K, s, 0.34)
    if q in (1, 3):
        drums.add(SN[k % 3], s, 0.3, 0.2)
        if full and not thin:
            drums.add(CL[k % 3], s, 0.24, -0.1)
    if not intro:
        for x, g in [(0, 0.25), (0.25, 0.35), (0.5, 0.9), (0.75, 0.35)]:
            drums.add(hat(0.09 if x == 0.5 else 0.035), t(x), 0.1 * g * (0.6 if thin else 1), 0.3)


def taunt(at, gain, octave=0):
    """li-ar, li-ar, at-tire: the tune that children sing when they catch somebody."""
    for x, n, l in [(0, 79, 0.5), (0.5, 76, 0.5), (1, 81, 0.5), (1.5, 79, 0.5), (2, 76, 0.5), (3, 79, 0.3), (3.5, 84, 1.2)]:
        when = at + x * BEAT
        tune.add(bell(n + octave, 0.9 * l + 0.5, 0.6, 0.34, 3.0), when, 0.26 * gain, 0.15)
        tune.add(string(n + octave - 12, 0.7, 0.8), when, 0.16 * gain, -0.2)


taunt(S[3], 1.0)
taunt(END, 1.25)
for i in (4, 5, 7, 9):  # a small answer at the start of a scene
    for x, n in [(0, 84), (0.5, 79), (0.75, 81)]:
        tune.add(bell(n, 0.6, 0.5, 0.2, 3.0), S[i] + x * BEAT, 0.13, 0.35)
# The end: four quiet beats under the tune, and one last chord.
for q in range(4):
    drums.add(SN[q % 3], END + (q + 0.0) * BEAT, 0.26, 0.2) if q % 2 else drums.add(K, END + q * BEAT, 0.36)
    for i, n in enumerate(CHORDS[4 if q < 2 else 5][0]):
        keys.add(bell(n, 0.3, 0.9, 0.13), END + (q + 0.5) * BEAT, 0.13, (i - 1.5) * 0.3)
low.add(bass(41, 1.8), END, 0.3)
low.add(bass(43, 1.4), END + 2 * BEAT, 0.3)
for i, n in enumerate([48, 55, 60, 64, 67, 72]):
    keys.add(bell(n, 3.2, 0.7, 1.1), END + 4 * BEAT + i * 0.018, 0.17, (i - 2.5) * 0.25)
drums.add(K, END + 4 * BEAT, 0.5)
low.add(bass(36, 4), END + 4 * BEAT, 0.42)

pump = np.ones(N + SR * 4)  # chords step back a little on each beat
beat = int(BEAT * SR)
dip = 1 - 0.35 * np.exp(-np.arange(beat) / SR / 0.09)
for k in range(b(S[2]), last):
    i = int(k * BEAT * SR)
    pump[i : i + beat] = dip[: len(pump[i : i + beat])]
music = room(keys.x * pump, 0.22, 1.7) * 0.95 + room(guitar.x * pump, 0.12, 0.9) * 0.8 + low.x * 0.9 + room(drums.x, 0.07, 0.7) + room(tune.x, 0.3, 1.8)
music = np.stack([sosfiltfilt(butter(2, 32, "high", fs=SR, output="sos"), c) for c in music])[:, :N]

# ------------------------------------------------------------------ the voice, and room for it
voice = np.zeros(N)
for id_, p in PART.items():
    v, sr = sf.read(f"public/voice/{id_}.wav")
    assert sr == SR
    v = v if v.ndim == 1 else v.mean(1)
    i = int(p["voice"] * SR)
    voice[i : i + len(v)] += v[: N - i]
step = 480
e = np.sqrt(np.add.reduceat(voice**2, np.arange(0, N, step)) / step)
talk = (e > 10 ** (-42 / 20)).astype(float)
g, now = np.empty(len(talk)), 0.0
ahead = np.maximum.reduce([np.append(talk[k:], np.zeros(k)) for k in range(0, 12)])  # it steps back just before a word
for i, a in enumerate(ahead):
    now += (a - now) * (0.16 if a > now else 0.022)
    g[i] = now
duck = np.interp(np.arange(N), np.arange(len(g)) * step, g)
meter = pyln.Meter(SR)
level = lambda x: meter.integrated_loudness(x.T)
# How loud everything is. The first cut was at -14 LUFS, as loud as most of YouTube, and that was too much for this voice.
LOUD, TOP = -20.0, -6.0
music *= 10 ** ((-23.0 - level(music)) / 20)
fx *= 10 ** (3.5 / 20)
# Where the voice sits, the music is also a little thinner.
soft = np.stack([band(c, "low", 700) * 0.55 + c * 0.45 for c in music])
bed = music * (1 - duck) + soft * 0.27 * duck
out = np.stack([voice, voice]) * 10 ** (1.5 / 20) + bed + fx * (1 - 0.4 * duck)
fade_out = np.ones(N)
m = int(0.9 * SR)
fade_out[-m:] = np.cos(np.linspace(0, np.pi / 2, m)) ** 2
out *= fade_out


def limit(x, top):
    """Holds the peaks under a line, and looks a few milliseconds ahead."""
    look = int(0.004 * SR)
    p = np.abs(x).max(0)
    p = np.maximum.reduce([np.roll(p, -s) for s in range(0, look, 12)] + [np.roll(p, s) for s in range(0, look, 12)])
    want = np.minimum(1, top / np.maximum(p, 1e-9))
    w = np.hanning(look * 2 + 1)
    return x * np.minimum(want, np.convolve(want, w / w.sum(), "same"))


for _ in range(3):
    out *= 10 ** ((LOUD - level(out)) / 20)
    out = limit(out, 10 ** (TOP / 20))
sf.write(OUT / "film.wav", out.T, SR, subtype="PCM_16")
seg = lambda x, a, z: 20 * np.log10(np.sqrt((x[..., int(a * SR) : int(z * SR)] ** 2).mean()) + 1e-9)
print(f"{LONG:.2f} s, {level(out):.1f} LUFS, highest peak {20 * np.log10(np.abs(out).max()):.1f} dB")
for i in range(1, 10):
    p = PART[f"{i:02d}"]
    a, z = p["voice"], p["voice"] + p["talk"]
    print(i, f"voice {seg(voice, a, z) + 1.5:.1f}  music under it {seg(bed, a, z):.1f}  effects {seg(fx * (1 - 0.4 * duck), a, z):.1f}")
