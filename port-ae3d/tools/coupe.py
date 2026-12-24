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
    glass = Surface('windows')
    for side in (-1,1):
        glass.quad((side*.696,.906,-.965),(side*.663,1.434,-.376),
                   (side*.663,1.434,.925),(side*.696,.906,1.42),reverse=side<0)
    glass.quad((-.69,.905,-.967),(-.661,1.433,-.375),
               (.661,1.433,-.375),(.69,.905,-.967))
    glass.write()
    # Apply the side graphics to the same wheel-arch profile as the body.
    for side in (-1,1):
        def decal(material, z, y, w, h, layer, skew=0):
            def corner(dz, dy):
                along = z+dz+skew*dy
                x = side*(.866+.0023*along-.030*(y+dy-.29)+layer)
                return x,y+dy,along
            material.quad(corner(-w/2,-h/2),corner(-w/2,h/2),
                          corner(w/2,h/2),corner(w/2,-h/2),reverse=side<0)
        decal(paint,.075,.331,1.62,.132,.006)
        decal(orange,.075,.416,1.62,.033,.008)
        decal(orange,.55,.58,.16,.33,.008,.52)
        decal(paint,.32,.58,.21,.33,.010,.52)
        decal(paint,-.22,.595,.35,.284,.006)
        decal(orange,-.22,.726,.35,.022,.008)
        for x,y,w,h in [(-.066,.676,.11,.029),(-.025,.631,.028,.075),
                        (-.066,.588,.11,.026),(-.107,.543,.028,.075),
                        (-.066,.50,.11,.027),(.072,.676,.11,.029),
                        (.108,.588,.03,.179)]:
            decal(ivory,-.22-side*x,y,w,h,.010)
        decal(paint,.105,.68,.104,.028,.006)
        decal(paint,.189,.599,.009,.38,.006)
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
    a,b = i*pi/50,j*pi/6
    radius = .163+.015*cos(b)
    return cos(a)*radius,sin(a)*radius,.015*sin(b)


def wheel_hardware():
    spokes, trim, hub = map(Surface, ('spokes', 'trim', 'hub'))

    # Turn a radial profile around the column. One mesh per finish.
    def lathe(mesh, x, y, profile, steps=32):
        def point(i, rz):
            a = 2*pi*i/steps
            r, z = rz
            return x+r*cos(a), y+r*sin(a), z
        for low, high in zip(profile, profile[1:]):
            for i in range(steps):
                mesh.quad(point(i, low), point(i+1, low),
                          point(i+1, high), point(i, high))

    lathe(hub, 0, 0, [(.032,-.17),(.032,-.034),(.022,-.031),(0,-.031)])
    lathe(spokes, 0, 0, [(.052,-.034),(.052,-.029),(.025,-.029)])
    lathe(trim, 0, 0, [(.026,-.030),(.026,-.027),(.023,-.027),(.023,-.031)])
    for i in range(6):
        a = pi/6+i*pi/3
        x, y = .036*cos(a), .036*sin(a)
        lathe(trim, x, y, [(.0044,-.029),(.0044,-.025),(.0024,-.025)], 12)
        lathe(hub, x, y, [(.0024,-.025),(0,-.025)], 6)

    for angle in (0, pi, 1.5*pi):
        def edge(r, offset, z):
            return (r*cos(angle)-offset*sin(angle),
                    r*sin(angle)+offset*cos(angle), z)
        # Sweep a tapered plate from the centre out to the grip.
        stations = [(.036,.034,-.029),(.080,.018,-.019),(.16,.012,-.006)]
        for left, right in zip(stations, stations[1:]):
            r, w, z = left
            t, v, h = right
            spokes.quad(edge(r,-w,z), edge(t,-v,h), edge(t,v,h), edge(r,w,z))
    for side in (-1,1):
        x = side*.062
        hub.quad((x-.021,-.042,-.020),(x+.021,-.042,-.020),
                 (x+.021,.046,-.020),(x-.021,.046,-.020))
        for y in (.034,-.030):
            lathe(hub, x, y, [(.010,-.021),(.010,-.009),(0,-.009)], 16)
    for mesh in spokes, trim, hub:
        mesh.write()


def wheels():
    tyre = Surface('tyre')
    alloy = Surface('alloy')
    # Two recessed faces with ten tapered spokes and rolled lips.
    for side in (-1,1):
        for i in range(48):
            def polar(step, radius, depth):
                return tyre_point(side*depth,step/2,radius)
            j = i+side
            for r0,r1,z0,z1 in ((.32,.302,.12,.135),(.302,.221,.135,.135),(.221,.209,.135,.128)):
                tyre.quad(polar(i,r0,z0),polar(j,r0,z0),polar(j,r1,z1),polar(i,r1,z1))
            for r0,r1,z0,z1 in ((.213,.193,.133,.137),(.193,.190,.137,.108),(.055,.001,.127,.127)):
                alloy.quad(polar(i,r0,z0),polar(j,r0,z0),polar(j,r1,z1),polar(i,r1,z1))
        for i in range(10):
            a = i*4.8
            alloy.quad(polar(a-.45,.196,.121),polar(a+.45,.196,.121),
                       polar(a+1.2,.045,.127),polar(a-1.2,.045,.127),reverse=side<0)
    alloy.write()
    for k in range(48):
        i = k/2
        tyre.quad(tyre_point(-.12,i),tyre_point(-.12,i+.5),tyre_point(.12,i+.5),tyre_point(.12,i))
        for s in (-1,1):
            x = .12*s
            tyre.quad(tyre_point(x,i),tyre_point(x,i+s*.5),tyre_point(x,i+s*.5,.002),tyre_point(x,i,.002))
    tyre.write()
    suede, stripe = Surface('rim'), Surface('stripe')
    for i in range(100):
        rim = stripe if i in (24,25) else suede
        for j in range(12):
            rim.quad(rim_point(i,j),rim_point(i+1,j),rim_point(i+1,j+1),rim_point(i,j+1))
    suede.write()
    stripe.write()
    wheel_hardware()


def spring():
    # One unit high, centred on Y. Only the pitch stretches with travel.
    coil = Surface('spring')
    def point(i,j):
        a, b = i*pi/10, j*pi/4
        r = .066+.010*cos(b)
        return r*cos(a), i/140-.5+.024*sin(b), r*sin(a)
    for i in range(140):
        for j in range(8):
            coil.quad(point(i,j),point(i+1,j),point(i+1,j+1),point(i,j+1),reverse=True)
    coil.write()


if __name__ == '__main__':
    spring()
    shell()
    wheels()
