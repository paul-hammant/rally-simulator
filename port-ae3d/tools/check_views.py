"""Catch blank frames, missing images and a camera stuck in one view."""
from pathlib import Path
from PIL import Image, ImageChops, ImageStat


def check(directory):
    previous = {}
    for view in range(1, 6):
        with Image.open(directory / f'view-{view}.png') as frame:
            frame.load()
            if frame.width < 160 or frame.height < 90:
                raise ValueError(f'View {view} has unexpected dimensions {frame.size}')
            # Exclude the HUD region. Use coarse luminance so leaves and
            # weather cannot mask an otherwise empty cockpit or road.
            w, h = frame.size
            if view in (1, 2, 5):
                # A clear road above a black dashboard passes global contrast.
                cabin = frame.crop((w // 4, 3 * h // 4, 3 * w // 4, h)).convert('L')
                if sum(cabin.histogram()[:2]) > 0.90 * cabin.width * cabin.height:
                    raise ValueError(f'View {view} has a black lower cockpit')
            region = frame.crop((0, h // 3, w, h))
            image = region.convert('L').resize((32, 12), Image.Resampling.BOX)
        if ImageStat.Stat(image).stddev[0] < 5:
            raise ValueError(f'View {view} has almost no scene contrast')
        for number, other in previous.items():
            if ImageStat.Stat(ImageChops.difference(image, other)).mean[0] < 2:
                raise ValueError(f'Views {number} and {view} look identical')
        previous[view] = image
    print('Five distinct camera frames passed contrast checks')


if __name__ == '__main__':
    check(Path('build'))
