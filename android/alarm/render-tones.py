"""Render the existing Focus Web Audio tones for playback by Android's alarm handler."""
from array import array
from math import exp, log, pi, sin
from pathlib import Path
import re
import sys
import wave

assets = Path(sys.argv[1])
sounds = (assets / 'ui/sound.mjs').read_text()
patterns = re.search(r'const notes = \{(.*?)\n\};', sounds, re.S)[1]
output = assets / 'alarm'
output.mkdir(exist_ok=True)
rate = 24000
duration = 1.2
peak = 100 / 380
floor = 0.0001
attack = 0.014

for name, entries in re.findall(r'(\w+): \[(\[.*\])\]', patterns):
    samples = [0.0] * round(rate * duration)
    for values in re.findall(r'\[([^\]]+)\]', entries):
        frequency, start, tail, *options = [value.strip().strip("'") for value in values.split(',')]
        frequency, start, tail = (float(value) for value in (frequency, start, tail))
        shape = options[0] if options else 'sine'
        glide = log(float(options[1]) / frequency) / tail if len(options) == 2 else 0
        phase = 0.0
        offset = round(start * rate)
        for sample in range(round(tail * rate)):
            elapsed = sample / rate
            amplitude = floor * (peak / floor) ** (elapsed / attack) if elapsed < attack else (
                peak * (floor / peak) ** ((elapsed - attack) / (tail - attack)))
            point = sin(2 * pi * phase) if shape == 'sine' else 4 * abs((phase + 0.25) % 1 - 0.5) - 1
            samples[offset + sample] += point * amplitude
            phase += frequency * exp(glide * elapsed) / rate
    pcm = array('h', (round(max(-1, min(1, value)) * 32767) for value in samples))
    if sys.byteorder != 'little':
        pcm.byteswap()
    with wave.open(str(output / (name + '.wav')), 'wb') as audio:
        audio.setparams((1, 2, rate, len(pcm), 'NONE', 'not compressed'))
        audio.writeframes(pcm.tobytes())
