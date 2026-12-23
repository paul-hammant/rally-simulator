"""Build the coupe's shell, steering rim and wheel meshes in car space."""
from math import cos, sin, exp, sqrt, pi
from pathlib import Path


class Surface:
    def __init__(self, name):
        self.path = Path('build/art', name+'.obj')
        self.faces = []
        self.points = {}

    def quad(self, *corners, reverse=False):
        a,b,c,d = [self.points.setdefault(p, len(self.points)+1) for p in corners]
        if reverse:
            b,d = d,b
        self.faces.extend([(a,b,c), (a,c,d)])

    def write(self):
        with self.path.open('w') as out:
            for x,y,z in self.points:
                out.write(f'v {x:.5f} {y:.5f} {z:.5f}\n')
            for a,b,c in self.faces:
                if len({a,b,c}) == 3:
                    out.write(f'f {a} {b} {c}\n')


def section(z, side):
    # Cross-section from centre stripe to sill, over each wheel arch.
    arch = min(abs(z+1.18), abs(z-1.34))
    bottom = .335+sqrt(max(0,.16-arch*arch)) if arch <= .40001 else .25
    roof = .925+.02*z-.36*max(0,-z-.95)-.49*max(0,z-1.45)
    edge = side*(.855+.066*exp(-10*arch*arch)-.21*max(0,abs(z)-1.48))
    return [(side*x,roof,z) for x in (0,.12,.30,.32,.38)] + [
        (edge*.86,roof-.02,z), (edge*.98,roof-.08,z), (edge,bottom,z), (0,bottom,z)]


def shell():
    paint, ivory, orange = map(Surface, ('paint','ivory','orange'))
    stations = [-1.8,-1.74,-1.64,-1.58,-.78,-.74,.90,.94,1.74,1.77,1.8]
    for axle in (-1.18,1.34):
        stations.extend(axle+.4*cos(i*pi/16) for i in range(1,16))
    stations.sort()
    strip = [paint,ivory,paint,orange,paint,paint,paint,paint]
    for side in (-1,1):
        for start,end in zip(stations,stations[1:]):
            a,b = section(start,side),section(end,side)
            for j,material in enumerate(strip):
                if j == 6 and -.74 < end < .95:
                    material = ivory
                material.quad(a[j],b[j],b[j+1],a[j+1],reverse=side<0)
        for end in (-1,1):
            a = section(end*1.8,side)
            for j in range(7):
                strip[j].quad(a[j],(a[j][0],a[7][1],a[j][2]),
                              (a[j+1][0],a[7][1],a[j][2]),a[j+1],reverse=side*end<0)
    # No. 27 tail plate.
    for x,y,w,h in [(-.06,.72,.09,.018),(-.024,.692,.018,.055),(-.06,.665,.09,.018),
                    (-.096,.637,.018,.055),(-.06,.61,.09,.018),(.061,.72,.09,.018),(.097,.665,.018,.11)]:
        paint.quad((x-w/2,y-h/2,1.83),(x+w/2,y-h/2,1.83),
                   (x+w/2,y+h/2,1.83),(x-w/2,y+h/2,1.83))
    for surface in (paint,ivory,orange):
        surface.write()


def tyre_point(x,j,r=.32):
    return x,r*cos(j*pi/12),r*sin(j*pi/12)


def rim_point(i,j):
    a,b = i*pi/20,j*pi/4
    radius = .163+.017*cos(b)
    return cos(a)*radius,sin(a)*radius,.017*sin(b)


def wheels():
    tyre = Surface('tyre')
    for i in range(24):
        tyre.quad(tyre_point(-.12,i),tyre_point(-.12,i+1),tyre_point(.12,i+1),tyre_point(.12,i))
        for s in (-1,1):
            x = .12*s
            tyre.quad(tyre_point(x,i),tyre_point(x,i+s),tyre_point(x,i+s,.002),tyre_point(x,i,.002))
    tyre.write()
    rim = Surface('rim')
    for i in range(40):
        for j in range(8):
            rim.quad(rim_point(i,j),rim_point(i+1,j),rim_point(i+1,j+1),rim_point(i,j+1))
    rim.write()


if __name__ == '__main__':
    shell()
    wheels()
