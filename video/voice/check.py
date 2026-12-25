"""Can the words still be heard with the music and the effects? A speech recognizer writes down the finished mix.
uv run --with faster-whisper python voice/check.py"""
import json, re, subprocess, difflib
import numpy as np
from faster_whisper import WhisperModel
sound = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', 'public/sound/film.wav', '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], capture_output=True, check=True).stdout, np.float32)
segs, _ = WhisperModel('small.en', device='cpu', compute_type='int8', cpu_threads=8).transcribe(sound, language='en', condition_on_previous_text=False)
heard = ' '.join(s.text.strip() for s in segs)
said = ' '.join(w[0] for part in json.load(open('public/voice/words.json')).values() for w in part['words'])
plain = lambda s: re.sub(r"[^a-z0-9' ]", ' ', s.lower()).split()
a, b = plain(said), plain(heard)
m = difflib.SequenceMatcher(None, a, b, autojunk=False)
for op, i, j, k, l in m.get_opcodes():
    if op != 'equal': print(f"said: {' '.join(a[i:j]) or '-'}   heard: {' '.join(b[k:l]) or '-'}")
print(f'{sum(x.size for x in m.get_matching_blocks())} of {len(a)} words')
