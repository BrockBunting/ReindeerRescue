#!/usr/bin/env python3
"""Generates public/assets/bgm.mp3: an original festive chiptune loop (no samples, no licensing).

    python3 scripts/make-bgm.py            # needs numpy + ffmpeg (libmp3lame)

24 bars, 4/4 at 132 BPM (~43 s): square-wave lead, triangle bass, pulse chord stabs and
sleigh-bell noise ticks. The render wraps its tail back onto the start so the loop is seamless.
"""
import subprocess, sys, os
import numpy as np

SR = 32000
BPM = 132
EIGHTH = 60.0 / BPM / 2
BAR = EIGHTH * 8
NOTE = {'C':0,'D':2,'E':4,'F':5,'G':7,'A':9,'B':11}

def hz(name):
    n = NOTE[name[0]]
    i = 1
    if len(name) > 2 and name[1] in '#b':
        n += 1 if name[1] == '#' else -1; i = 2
    octave = int(name[i:])
    return 440.0 * 2 ** ((n + 12 * (octave + 1) - 69) / 12)

# (note, eighths); 'R' = rest. Eight eighths per bar.
A = [  # C | Am | F | G
  [('E5',1),('G5',1),('E5',1),('C5',1),('G5',2),('E5',2)],
  [('A4',1),('C5',1),('E5',1),('C5',1),('E5',2),('A4',2)],
  [('F5',1),('A5',1),('F5',1),('C5',1),('A5',2),('F5',2)],
  [('G5',1),('F5',1),('E5',1),('D5',1),('D5',4)],
]
A2 = [  # C | Am | F | G -> C
  [('E5',1),('G5',1),('C6',1),('G5',1),('E5',2),('G5',2)],
  [('C6',1),('B5',1),('A5',1),('E5',1),('A5',4)],
  [('A5',1),('G5',1),('F5',1),('E5',1),('F5',2),('D5',2)],
  [('G5',2),('B5',2),('D6',2),('G5',2)],
]
B = [  # Dm | G | C | Am
  [('D5',1),('F5',1),('A5',1),('F5',1),('D5',2),('A4',2)],
  [('B4',1),('D5',1),('G5',1),('D5',1),('B4',2),('G4',2)],
  [('C5',1),('E5',1),('G5',1),('E5',1),('C6',2),('G5',2)],
  [('A4',1),('C5',1),('E5',1),('A5',1),('E5',2),('C5',2)],
]
B2 = [  # F | G | C | C
  [('F5',1),('A5',1),('C6',1),('A5',1),('F5',2),('C5',2)],
  [('G5',1),('B5',1),('D6',1),('B5',1),('G5',2),('D5',2)],
  [('E5',1),('G5',1),('C6',1),('G5',1),('E6',2),('C6',2)],
  [('C6',6),('R',2)],
]
melody = A + A2 + B + B2 + A + A2   # 24 bars
roots  = ['C3','A2','F2','G2'] * 2 + ['D3','G2','C3','A2','F2','G2','C3','C3'] + ['C3','A2','F2','G2'] * 2
chords = {'C3':['C4','E4','G4'],'A2':['A3','C4','E4'],'F2':['F3','A3','C4'],'G2':['G3','B3','D4'],'D3':['D4','F4','A4']}

total = BAR * len(melody)
N = int(total * SR)
tail = int(2.0 * SR)
out = np.zeros(N + tail)

def t_arr(n): return np.arange(n) / SR

def square(f, n, duty=0.5):
    ph = (t_arr(n) * f) % 1.0
    return np.where(ph < duty, 1.0, -1.0)

def tri(f, n):
    ph = (t_arr(n) * f) % 1.0
    return 4 * np.abs(ph - 0.5) - 1

def env(n, a=0.004, r=0.06, sustain=0.7):
    e = np.ones(n) * sustain
    na = max(1, int(a * SR)); nr = max(1, min(n, int(r * SR)))
    e[:na] = np.linspace(0, 1, na) * 1.0
    e[na:na*4] = np.linspace(1, sustain, min(len(e[na:na*4]), na*3)) if n > na*4 else e[na:na*4]
    e[-nr:] *= np.linspace(1, 0, nr)
    return e

def add(buf, start, sig):
    i = int(start * SR)
    buf[i:i+len(sig)] += sig

rng = np.random.default_rng(7)
for b, bar in enumerate(melody):
    t0 = b * BAR
    pos = 0
    for name, ln in bar:
        if name != 'R':
            n = int(ln * EIGHTH * SR * 0.96)
            vib = 1 + 0.003 * np.sin(2 * np.pi * 5.5 * t_arr(n))
            f = hz(name)
            sig = square(f, n, 0.25) * 0.5 + square(f * 2, n, 0.5) * 0.08
            add(out, t0 + pos * EIGHTH, sig * env(n, r=0.05) * 0.22)
        pos += ln
    # bass: root on beats 1 and 3, fifth on 2 and 4
    r = roots[b]; f = hz(r)
    for k in range(4):
        ff = f if k % 2 == 0 else f * 1.5
        n = int(EIGHTH * 1.8 * SR)
        add(out, t0 + k * 2 * EIGHTH, tri(ff, n) * env(n, r=0.08) * 0.34)
    # chord stabs on the off-beats
    for k in range(4):
        n = int(EIGHTH * 0.8 * SR)
        s = sum(square(hz(c), n, 0.125) for c in chords[r]) / 3
        add(out, t0 + (k * 2 + 1) * EIGHTH, s * env(n, r=0.04) * 0.07)
    # sleigh bells: bright noise ticks on every eighth, accent on the beat
    for k in range(8):
        n = int(0.05 * SR)
        noise = rng.standard_normal(n)
        noise = np.diff(noise, prepend=0)  # crude high-pass
        add(out, t0 + k * EIGHTH, noise * np.exp(-t_arr(n) * 90) * (0.05 if k % 2 == 0 else 0.03))

# wrap the tail onto the start so the loop is seamless, then trim
out[:tail] += out[N:N+tail]
out = out[:N]
out = np.tanh(out * 1.6) / np.tanh(1.6)
out = out / (np.max(np.abs(out)) + 1e-9) * 0.85
pcm = (out * 32767).astype('<i2')

here = os.path.dirname(os.path.abspath(__file__))
assets = os.path.join(here, '..', 'public', 'assets')
# Vorbis/Ogg is the primary file: it decodes sample-exact (no encoder delay), so the loop is gapless.
# MP3 is the fallback for browsers without Vorbis; its LAME header lets most decoders trim the padding too.
rc = 0
for codec, name, extra in [('libvorbis', 'bgm.ogg', ['-q:a', '3']), ('libmp3lame', 'bgm.mp3', ['-b:a', '64k'])]:
    p = subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-',
                        '-codec:a', codec, *extra, os.path.join(assets, name)], input=pcm.tobytes())
    rc = rc or p.returncode
print('samples per loop:', len(pcm))
sys.exit(rc)
