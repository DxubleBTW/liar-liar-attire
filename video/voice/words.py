"""Finds when each word is said, by matching the script to the sound.
uv run --python 3.11 --with torch==2.6.0 --with torchaudio==2.6.0 --with soundfile python voice/words.py"""
import json, re
import soundfile as sf, torch, torchaudio
B = torchaudio.pipelines.WAV2VEC2_ASR_BASE_960H
model, labels = B.get_model().eval(), B.get_labels()
ids = {c: i for i, c in enumerate(labels)}
out = {}
for c in json.load(open('voice/cuts.json')):
    y, sr = sf.read(f'public/voice/{c["id"]}.wav', dtype='float32')
    w = torchaudio.functional.resample(torch.from_numpy(y)[None], sr, B.sample_rate)
    with torch.inference_mode(): em = torch.log_softmax(model(w)[0], -1)
    words = c['say'].split(); chars, owner = [], []
    for k, word in enumerate(words):
        for ch in re.sub(r"[^A-Z']", '', word.upper()): chars.append(ids[ch]); owner.append(k)
        if k + 1 < len(words): chars.append(ids['|']); owner.append(-1)
    path, score = torchaudio.functional.forced_align(em, torch.tensor([chars]), blank=0)
    spans = torchaudio.functional.merge_tokens(path[0], score[0].exp())
    step = w.shape[1] / em.shape[1] / B.sample_rate
    got = [[None, None, []] for _ in words]
    for s, k in zip(spans, owner):
        if k < 0: continue
        g = got[k]; g[0] = s.start * step if g[0] is None else g[0]; g[1] = s.end * step; g[2].append(s.score)
    out[c['id']] = {'length': round(len(y) / sr, 3), 'words': [[word, round(g[0], 3), round(g[1], 3)] for word, g in zip(words, got)]}
    low = [(word, round(sum(g[2]) / len(g[2]), 2)) for word, g in zip(words, got) if sum(g[2]) / len(g[2]) < 0.55]
    print(c['id'], out[c['id']]['length'], 'unsure:', low, flush=True)
json.dump(out, open('public/voice/words.json', 'w'))
