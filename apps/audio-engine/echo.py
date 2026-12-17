"""Removes the interviewer's voice from the microphone when the call plays through speakers.

The PC's output is captured cleanly on its own track, so what the speakers add to the microphone can
be predicted from it and subtracted. Three steps, all plain numpy on 16 kHz mono:

1. Delay: the echo arrives 0 to 1 s after the loopback has it, and the two devices' clocks drift
   apart during a call (300 ms grew to 490 ms over an hour on a real one), so the delay is
   re-measured all the time.
2. An adaptive filter (partitioned-block frequency-domain Kalman) learns the path from speaker to
   microphone and subtracts the predicted echo. It slows down by itself while the applicant talks.
3. A spectral gain takes out what is left, then blocks that were nearly all echo are muted, so the
   voice detector does not wake up for them.

With headphones there is no echo to find, no delay is ever locked, and the audio passes untouched.
"""

from __future__ import annotations

import threading
from typing import Optional

import numpy as np

SR = 16000
BLOCK = 256  # 16 ms
FFT = 2 * BLOCK
BINS = BLOCK + 1
PARTS = 12  # filter length: 192 ms of room echo
MARGIN = 2  # blocks kept ahead of the measured delay, so drift does not run off the filter's edge
MAX_LAG = SR  # longest delay looked for

# How far the microphone may wait for a far end that is behind (its thread may be transcribing).
MAX_WAIT = 3 * SR

MEASURE_LEN = 4 * SR
MEASURE_EVERY = SR // BLOCK  # blocks: once a second
LOCK_PEAK = 12.0  # correlation peak over its RMS: 20+ on real echo, under 10 on unrelated speech
QUIET = 1e-3  # RMS below which the far end counts as silent
EPS = 1e-10


def find_delay(mic: np.ndarray, far: np.ndarray) -> tuple[int, float]:
    """(samples by which `mic` trails `far`, how sharp the correlation peak is).

    `far` must start MAX_LAG samples before `mic` does. Phase-transform correlation, so it finds the
    echo's timing whatever the room does to its tone.
    """
    n = len(far) + len(mic)
    n = 1 << (n - 1).bit_length()
    c = np.fft.rfft(mic, n) * np.conj(np.fft.rfft(far, n))
    r = np.abs(np.fft.irfft(c / (np.abs(c) + EPS), n))
    # mic[i] == far[i + MAX_LAG - lag], so the peak sits at lag - MAX_LAG (wrapped)
    window = np.concatenate([r[-MAX_LAG:], r[:1]])
    i = int(np.argmax(window))
    return i, float(window[i] / (np.sqrt(np.mean(window**2)) + EPS))


class EchoCanceller:
    """Feed the far end (what the speakers play) and the microphone, on one clock; get a clean mic.

    `process` returns whatever is ready: everything given so far, less what still waits for the far
    end to catch up. The output is one block (16 ms) later than the input. The two sides are fed from
    different threads.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._far = np.zeros(0, dtype=np.float32)
        self._far_start = 0  # absolute index of _far[0]
        self._mic = np.zeros(0, dtype=np.float32)  # not processed yet
        self._pos = 0  # absolute index of the next mic sample to process
        self._mic_hist = np.zeros(MEASURE_LEN, dtype=np.float32)
        self._since_measure = 0
        self._candidate: Optional[int] = None
        self.delay: Optional[int] = None  # in blocks; None until an echo is found
        self.lag_ms = 0.0
        self._window = np.sqrt(np.hanning(FFT + 1)[:FFT]).astype(np.float32)
        self._reset_filter()
        self._prev_e = np.zeros(BLOCK, dtype=np.float32)
        self._prev_y = np.zeros(BLOCK, dtype=np.float32)
        self._prev_d = np.zeros(BLOCK, dtype=np.float32)
        self._tail = np.zeros(BLOCK, dtype=np.float32)

    def _reset_filter(self) -> None:
        self._w = np.zeros((PARTS, BINS), dtype=np.complex128)
        self._p = np.ones((PARTS, BINS))
        self._s_err = np.full(BINS, 1e-4)
        self._see = np.full(BINS, EPS)
        self._syy = np.full(BINS, EPS)
        self._sdd = np.full(BINS, EPS)
        self._leak = np.full(BINS, 0.5)
        self._mute = 0.0

    # ---- public ----

    def feed_far(self, x: np.ndarray) -> None:
        with self._lock:
            self._far = np.concatenate([self._far, x.astype(np.float32, copy=False)])
            # Keep what a late microphone could still need.
            end = self._far_start + len(self._far)
            drop = min(end, self._pos - MAX_LAG - MEASURE_LEN - SR) - self._far_start
            if drop > SR:
                self._far = self._far[drop:]
                self._far_start += drop

    def process(self, mic: np.ndarray) -> np.ndarray:
        with self._lock:
            self._mic = np.concatenate([self._mic, mic.astype(np.float32, copy=False)])
            return self._drain(wait=True)

    def flush(self) -> np.ndarray:
        """Everything still waiting, at the end of the call."""
        with self._lock:
            short = -len(self._mic) % BLOCK
            self._mic = np.concatenate([self._mic, np.zeros(short, dtype=np.float32)])
            return self._drain(wait=False)

    # ---- internals ----

    def _drain(self, wait: bool) -> np.ndarray:
        out = []
        while len(self._mic) >= BLOCK:
            if wait and self.delay is not None and len(self._mic) < MAX_WAIT:
                needed = self._pos + BLOCK - self.delay * BLOCK
                if self._far_start + len(self._far) < needed:
                    break
            d, self._mic = self._mic[:BLOCK], self._mic[BLOCK:]
            out.append(self._block(d))
            self._pos += BLOCK
        return np.concatenate(out) if out else np.zeros(0, dtype=np.float32)

    def _far_slice(self, start: int, length: int) -> np.ndarray:
        """Far-end samples by absolute position; silence where there are none."""
        out = np.zeros(length, dtype=np.float32)
        a = max(start, self._far_start)
        b = min(start + length, self._far_start + len(self._far))
        if b > a:
            out[a - start : b - start] = self._far[a - self._far_start : b - self._far_start]
        return out

    def _measure(self) -> None:
        mic = self._mic_hist
        end = self._pos + BLOCK
        far = self._far_slice(end - MEASURE_LEN - MAX_LAG, MEASURE_LEN + MAX_LAG)
        if np.sqrt(np.mean(far**2)) < QUIET or np.sqrt(np.mean(mic**2)) < QUIET / 4:
            return
        lag, peak = find_delay(mic, far)
        if peak < LOCK_PEAK:
            return
        want = max(0, lag // BLOCK - MARGIN)
        if self.delay is not None and abs(want - self.delay) <= 1:
            self._candidate = None
            # A block of drift: slide the learned filter along with the delay rather than relearn it.
            shift = want - self.delay
            if shift:
                self._w = np.roll(self._w, -shift, axis=0)
                self._p = np.roll(self._p, -shift, axis=0)
                edge = -1 if shift > 0 else 0
                self._w[edge] = 0
                self._p[edge] = np.mean(self._p)
                self.delay = want
            self.lag_ms = lag * 1000 / SR
            return
        # A new or jumped delay must be seen twice before it is believed.
        if self._candidate is not None and abs(self._candidate - want) <= 1:
            self.delay = want
            self.lag_ms = lag * 1000 / SR
            self._candidate = None
            self._reset_filter()
        else:
            self._candidate = want

    def _block(self, d: np.ndarray) -> np.ndarray:
        self._mic_hist = np.concatenate([self._mic_hist[BLOCK:], d])
        self._since_measure += 1
        if self._since_measure >= MEASURE_EVERY:
            self._since_measure = 0
            self._measure()
        if self.delay is None:
            out, self._prev_d = self._prev_d, d
            self._prev_e = d
            return out

        # Spectra of the far end for every partition: block k is k blocks further in the past.
        base = self._pos - self.delay * BLOCK
        far = self._far_slice(base - PARTS * BLOCK, (PARTS + 1) * BLOCK)
        frames = np.lib.stride_tricks.sliding_window_view(far, FFT)[::BLOCK][::-1]
        x = np.fft.rfft(frames, axis=1)
        px = np.abs(x) ** 2

        y = np.fft.irfft(np.sum(self._w * x, axis=0), FFT)[BLOCK:]
        e = d - y
        ef = np.fft.rfft(np.concatenate([np.zeros(BLOCK), e]))
        self._s_err = 0.9 * self._s_err + 0.1 * np.abs(ef) ** 2
        active = np.sqrt(np.mean(far**2)) > QUIET
        if active:
            gain = self._p * np.conj(x) / (np.sum(self._p * px, axis=0) + 2 * self._s_err + EPS)
            step = np.fft.irfft(gain * ef, FFT, axis=1)
            step[:, BLOCK:] = 0
            self._w = self._w + np.fft.rfft(step, axis=1)
            keep = np.clip(1 - 0.5 * np.real(gain * x), 0, 1)
            self._p = 0.9995 * keep * self._p + 0.0005 * np.abs(self._w) ** 2 + EPS

        return self._suppress(d, e.astype(np.float32), y.astype(np.float32), active)

    def _suppress(self, d: np.ndarray, e: np.ndarray, y: np.ndarray, active: bool) -> np.ndarray:
        w = self._window
        ef = np.fft.rfft(np.concatenate([self._prev_e, e]) * w)
        yf = np.fft.rfft(np.concatenate([self._prev_y, y]) * w)
        df = np.fft.rfft(np.concatenate([self._prev_d, d]) * w)
        self._prev_e, self._prev_y, self._prev_d = e, y, d
        pe, py, pd = np.abs(ef) ** 2, np.abs(yf) ** 2, np.abs(df) ** 2
        self._see = 0.6 * self._see + 0.4 * pe
        self._sdd = 0.6 * self._sdd + 0.4 * pd
        # The echo estimate decays slowly: the room rings on after the speaker stops.
        self._syy = np.maximum(0.8 * self._syy, 0.6 * self._syy + 0.4 * py)
        # How much of the echo the filter misses, per band: follows drops fast and rises slowly, so
        # the applicant talking over the interviewer does not pass for leftover echo.
        ratio = self._see / (self._syy + EPS)
        if active and np.sum(py) > 1e-5:
            rate = np.where(ratio < self._leak, 0.1, 0.004)
            self._leak += rate * (np.minimum(ratio, 1.0) - self._leak)
        residual = 3.0 * self._leak * self._syy
        g = np.clip(1 - residual / (self._see + EPS), 0.03, 1.0)
        out = np.fft.irfft(ef * g, FFT).astype(np.float32) * w
        block = self._tail + out[:BLOCK]
        self._tail = out[BLOCK:]
        # Nearly everything the microphone heard was echo: say nothing rather than murmur.
        left = np.sum(pe * g**2) / (np.sum(pd) + EPS)
        target = 1.0 if left < 0.03 and np.sum(self._syy) > 1e-4 else 0.0
        self._mute += (0.3 if target else 0.5) * (target - self._mute)
        return block * (1 - self._mute)
