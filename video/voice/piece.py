"""Listens to single pieces of the take. uv run --with faster-whisper python voice/piece.py 59.7-61.3 63-64.7 ..."""
import subprocess, sys
import numpy as np
from faster_whisper import WhisperModel
m = WhisperModel('mobiuslabsgmbh/faster-whisper-large-v3-turbo', device='cpu', compute_type='int8', cpu_threads=10)
src = 'voice/raw/clean.wav'
args = sys.argv[1:]
if args[0].endswith('.wav'): src = args.pop(0)
for piece in args:
    a, b = map(float, piece.split('-'))
    x = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(a), '-t', str(b - a), '-i', src, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], capture_output=True, check=True).stdout, np.float32)
    x = np.concatenate([np.zeros(4800, np.float32), x, np.zeros(8000, np.float32)])
    segs, _ = m.transcribe(x, language='en', condition_on_previous_text=False, word_timestamps=True)
    print(piece, '|', ' '.join(f'{w.word.strip()}({w.start - .3 + a:.2f})' for s in segs for w in s.words), flush=True)
