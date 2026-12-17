"""Run with: apps/audio-engine/.venv/Scripts/python -m unittest discover -s apps/audio-engine -p "test_*.py"

Synthetic voices (noise bursts shaped like speech) through a synthetic room; no sound card.
"""

import unittest

import numpy as np

from echo import BLOCK, MAX_WAIT, SR, EchoCanceller

CHUNK = SR // 10


def voice(seconds: float, seed: int) -> np.ndarray:
    """Coloured noise in syllable-length bursts: broadband and uneven, like speech."""
    rng = np.random.default_rng(seed)
    n = int(seconds * SR)
    x = np.convolve(rng.standard_normal(n), [1, 0.9, 0.7, 0.4], "same")
    bursts = np.repeat(rng.random(n // 3200 + 1) ** 2, 3200)[:n]
    return (0.1 * x * bursts).astype(np.float32)


def room(far: np.ndarray, lag_ms: int, seed: int = 9) -> np.ndarray:
    """What the microphone picks up of the speakers: late, with 60 ms of reflections."""
    rng = np.random.default_rng(seed)
    taps = rng.standard_normal(960) * np.exp(-np.arange(960) / 160) * 0.3
    taps[0] = 0.8
    late = np.concatenate([np.zeros(lag_ms * SR // 1000), np.convolve(far, taps)])
    return late[: len(far)].astype(np.float32)


def run(far: np.ndarray, mic: np.ndarray) -> tuple[np.ndarray, EchoCanceller]:
    c = EchoCanceller()
    out = []
    for i in range(0, len(mic), CHUNK):
        c.feed_far(far[i : i + CHUNK])
        out.append(c.process(mic[i : i + CHUNK]))
    out.append(c.flush())
    return np.concatenate(out), c


def db(x: np.ndarray) -> float:
    return float(20 * np.log10(np.sqrt(np.mean(x**2)) + 1e-9))


class EchoCancellerTest(unittest.TestCase):
    def test_removes_the_speakers_from_the_microphone(self):
        far = voice(20, 1)
        mic = room(far, 320)
        out, c = run(far, mic)
        self.assertAlmostEqual(c.lag_ms, 320, delta=20)
        self.assertGreater(db(mic[10 * SR :]) - db(out[10 * SR :]), 25)

    def test_keeps_the_applicant_who_answers_after_the_echo(self):
        far = np.concatenate([voice(12, 1), np.zeros(8 * SR, dtype=np.float32)])
        me = np.concatenate([np.zeros(13 * SR, dtype=np.float32), voice(7, 2)])
        out, _ = run(far, room(far, 320) + me)
        part = slice(14 * SR, 19 * SR)
        late = out[part.start + BLOCK : part.stop + BLOCK]
        self.assertLess(abs(db(late) - db(me[part])), 1)
        self.assertGreater(np.corrcoef(late, me[part])[0, 1], 0.95)

    def test_keeps_the_applicant_who_talks_over_the_interviewer(self):
        far = voice(24, 1)
        me = np.concatenate([np.zeros(14 * SR, dtype=np.float32), 2 * voice(10, 2)])
        out, _ = run(far, room(far, 320) + me)
        part = slice(15 * SR, 23 * SR)
        late = out[part.start + BLOCK : part.stop + BLOCK]
        self.assertGreater(np.corrcoef(late, me[part])[0, 1], 0.8)

    def test_finds_the_echo_again_when_the_delay_jumps(self):
        far = voice(40, 1)
        mic = np.concatenate([room(far, 300)[: 20 * SR], room(far, 480)[20 * SR :]])
        out, c = run(far, mic)
        self.assertAlmostEqual(c.lag_ms, 480, delta=20)
        self.assertGreater(db(mic[32 * SR :]) - db(out[32 * SR :]), 20)

    def test_with_headphones_the_microphone_passes_untouched(self):
        far, me = voice(15, 1), voice(15, 2)
        out, c = run(far, me)
        self.assertIsNone(c.delay)
        np.testing.assert_array_equal(out[BLOCK : len(me)], me[: len(me) - BLOCK])

    def test_waits_for_a_far_end_that_is_behind_but_not_forever(self):
        far = voice(20, 1)
        mic = room(far, 320)
        c = EchoCanceller()
        got = 0
        for i in range(0, 10 * SR, CHUNK):
            c.feed_far(far[i : i + CHUNK])
            got += len(c.process(mic[i : i + CHUNK]))
        # The far end stalls: 320 ms of echo is already covered, then the microphone holds.
        for i in range(10 * SR, 12 * SR, CHUNK):
            got += len(c.process(mic[i : i + CHUNK]))
        self.assertLess(got, 10.5 * SR)
        c.feed_far(far[10 * SR : 12 * SR])
        caught_up = c.process(mic[12 * SR : 12 * SR + CHUNK])
        self.assertGreater(got + len(caught_up), 11.9 * SR)
        self.assertGreater(db(mic[10 * SR : 12 * SR]) - db(caught_up), 20)
        got += len(caught_up)
        for i in range(12 * SR + CHUNK, 18 * SR, CHUNK):
            got += len(c.process(mic[i : i + CHUNK]))
        self.assertGreaterEqual(got, 18 * SR - MAX_WAIT - BLOCK)


if __name__ == "__main__":
    unittest.main()
