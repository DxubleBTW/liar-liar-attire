"""Leaves only the voice in a recording, on this PC. uv run --python 3.11 --with clearvoice python voice/clean.py voice/raw/take.wav voice/raw/clean.wav"""
import sys
import numpy as np
import soundfile as sf
from clearvoice import ClearVoice
out = ClearVoice(task='speech_enhancement', model_names=['MossFormer2_SE_48K'])(input_path=sys.argv[1], online_write=False)
sf.write(sys.argv[2], np.asarray(out if not isinstance(out, dict) else next(iter(out.values()))).squeeze(), 48000)
