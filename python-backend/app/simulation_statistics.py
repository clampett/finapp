"""Finite-sample uncertainty for modeled outcomes, not a forecast guarantee."""

import math


def target_sampling_interval(successes: int, samples: int) -> list[float]:
    # Applied the Wilson score interval so zero/all successes still retained sampling uncertainty.
    if samples <= 0 or not 0 <= successes <= samples:
        raise ValueError("Successes must be within a positive sample size")
    z = 1.959963984540054
    probability = successes / samples
    denominator = 1 + z * z / samples
    center = (probability + z * z / (2 * samples)) / denominator
    radius = (
        z
        * math.sqrt(probability * (1 - probability) / samples + z * z / (4 * samples * samples))
        / denominator
    )
    return [max(0.0, center - radius), min(1.0, center + radius)]
