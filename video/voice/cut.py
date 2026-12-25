"""Cuts the chosen takes out of the recording, shortens long pauses and masters the voice.
uv run --with numpy --with soundfile --with scipy python voice/cut.py"""
import json, os, subprocess
import numpy as np, soundfile as sf
SR = 48000
x, sr = sf.read('voice/raw/clean.wav'); assert sr == SR
raw, _ = sf.read('voice/raw/take.wav')
if raw.ndim > 1: raw = raw.mean(1)
H = 480  # 10 ms
def level(y):
    n = len(y) // H
    e = np.sqrt((y[:n * H].reshape(n, H) ** 2).mean(1) + 1e-12)
    return 20 * np.log10(np.convolve(e, np.ones(3) / 3, 'same'))
def fade(y, a=0.012, b=0.05):
    y = y.copy(); a, b = int(a * SR), int(b * SR)
    y[:a] *= np.linspace(0, 1, a); y[-b:] *= np.linspace(1, 0, b) ** 2
    return y
os.makedirs('public/voice', exist_ok=True)
for c in json.load(open('voice/cuts.json')):
    runs = []
    for a, b in c['parts']:
        y = x[int(a * SR):int(b * SR)]; on = level(y) > -50
        # Runs of speech, joined over breaks shorter than 180 ms.
        idx = np.flatnonzero(on); start = prev = idx[0]; found = []
        for i in idx[1:]:
            if i - prev > 18: found.append((start, prev)); start = i
            prev = i
        found.append((start, prev))
        runs += [(a + s / 100, a + (e + 1) / 100) for s, e in found if e - s >= 5]
    out, log = [np.zeros(0)], []
    for i, (s, e) in enumerate(runs):
        nxt = runs[i + 1][0] if i + 1 < len(runs) else e + 1
        gap = nxt - e; keep = min(gap, c['pause']) if gap < 3 else c['pause']
        # Each run takes its own quiet edges along, so breaths are cut in silence.
        pre, post = 0.07, min(0.16, max(0.05, gap - 0.07))
        y = fade(x[int((s - pre) * SR):int((e + post) * SR)])
        out.append(y)
        if i + 1 < len(runs): out.append(np.zeros(int(max(0, keep - pre - post) * SR)))
        log.append(f'{s:.2f}-{e:.2f}')
    y = np.concatenate(out)
    tmp = f'voice/raw/{c["id"]}.wav'; sf.write(tmp, y, SR)
    print(c['id'], f'{len(y) / SR:.2f}s', ' '.join(log))
# One master for all lines, so they keep the same tone and loudness.
ids = [c['id'] for c in json.load(open('voice/cuts.json'))]
gap = np.zeros(SR // 2); sf.write('voice/raw/all.wav', np.concatenate([np.concatenate([sf.read(f'voice/raw/{i}.wav')[0], gap]) for i in ids]), SR)
chain = ('highpass=f=75,equalizer=f=220:t=q:w=1:g=-1.5,equalizer=f=3600:t=q:w=0.9:g=2.5,equalizer=f=9500:t=q:w=0.8:g=2,'
         'deesser=i=0.25,acompressor=threshold=-30dB:ratio=2.6:attack=8:release=140:makeup=4,loudnorm=I=-16:TP=-2:LRA=7:linear=false,aresample=48000')
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', 'voice/raw/all.wav', '-af', chain, 'voice/raw/master.wav'], check=True)
m, _ = sf.read('voice/raw/master.wav'); at = 0
for i in ids:
    n = len(sf.read(f'voice/raw/{i}.wav')[0]); sf.write(f'public/voice/{i}.wav', fade(m[at:at + n], 0.004, 0.03), SR); at += n + len(gap)
