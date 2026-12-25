"""Shows the mix as pictures, since a machine made it: loudness over time and the notes."""
import sys, numpy as np, soundfile as sf, matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt, json
x, sr = sf.read("public/sound/film.wav"); m = x.mean(1); d = json.load(open("public/sound/cues.json"))
f, a = plt.subplots(3, 1, figsize=(22, 13)); n = int(sr * 0.1); r = 20 * np.log10(np.sqrt((m[: len(m) // n * n].reshape(-1, n) ** 2).mean(1)) + 1e-6)
a[0].plot(np.arange(len(r)) * 0.1, r, lw=0.8); a[0].set_ylim(-60, 0); a[0].grid(alpha=0.3); a[0].set_xlim(0, len(m) / sr)
for p in d["parts"]: a[0].axvspan(p["voice"], p["voice"] + p["talk"], color="orange", alpha=0.12); a[0].axvline(p["start"], color="r", lw=0.7)
a[1].specgram(m, 4096, sr, noverlap=2048, cmap="magma", vmin=-130, vmax=-40); a[1].set_ylim(0, 9000)
i, j = int(126 * sr), int(141 * sr); a[2].specgram(m[i:j], 4096, sr, noverlap=3584, cmap="magma", vmin=-130, vmax=-40); a[2].set_ylim(0, 5000)
plt.tight_layout(); plt.savefig(sys.argv[1], dpi=80)
