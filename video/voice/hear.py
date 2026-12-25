"""Writes down everything said in the take, with the time of every word. uv run --with faster-whisper python voice/hear.py"""
import json, subprocess
import numpy as np
from faster_whisper import WhisperModel
model = WhisperModel('medium.en', device='cpu', compute_type='int8', cpu_threads=10)
segs, info = model.transcribe(np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i','voice/raw/take.wav','-ac','1','-ar','16000','-f','f32le','-'],capture_output=True,check=True).stdout,np.float32), language='en', word_timestamps=True, condition_on_previous_text=False, vad_filter=True, vad_parameters=dict(min_silence_duration_ms=350), initial_prompt='Liar Liar Attire, Clothsy, AI try-on, neckband, striped tee.')
words = []
for s in segs:
    words += [[round(float(w.start), 2), round(float(w.end), 2), w.word.strip()] for w in s.words]
    print(f'{s.start:7.2f} {s.end:7.2f} {s.text.strip()}', flush=True)
json.dump(words, open('voice/raw/heard.json', 'w'))
