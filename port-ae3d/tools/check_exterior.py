"""Check that the captured exterior influences both intended materials."""
from pathlib import Path

import numpy as np
from PIL import Image


def pixels(name):
    with Image.open(Path('build') / f'{name}.png') as frame:
        return np.asarray(frame.convert('RGB'), dtype=np.int16)


def change(a, b, box):
    if a.shape != b.shape:
        raise ValueError('Use a fixed-size display such as Xvfb')
    h, w = a.shape[:2]
    x, y, right, bottom = box
    region = np.s_[int(y*h):int(bottom*h), int(x*w):int(right*w)]
    return np.abs(a[region] - b[region]).mean()


coverage, daylight, gloss = map(pixels, ('coverage', 'daylight', 'gloss'))
dash = (.55, .75, .8, .82)
road = (.58, .54, .80, .61)
for label, before, after, region in [('dashboard', coverage, daylight, dash),
                                      ('road', daylight, gloss, road)]:
    delta = change(before, after, region)
    print(f'{label} mean absolute channel change {delta:.2f}')
    if delta < 0.5:
        raise ValueError(f'Exterior texture has no measurable effect on the {label}')
if change(daylight, gloss, dash) > 0.5:
    raise ValueError('Switching asphalt reflection also changed the dashboard')
