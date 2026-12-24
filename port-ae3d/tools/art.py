"""Offline conversion of the browser's compact geometry to ae3d assets."""
import gzip
import json
from pathlib import Path
import numpy as np
from PIL import Image

SRC = Path('../assets')
OUT = Path('build/art')
OUT.mkdir(parents=True, exist_ok=True)


def decode(name):
    data = gzip.decompress((SRC / (name + '.gz')).read_bytes())
    offset = 0

    def planes(size, count):
        nonlocal offset
        result = np.frombuffer(data, np.uint8, count*size, offset).reshape(size, count)
        offset += size*count
        return result.astype(np.int32)

    def signed(z):
        return (z >> 1) ^ -(z & 1)

    for part in json.loads((SRC / (name + '.json')).read_text())['parts']:
        a, b, c = planes(3, part['ni'])
        codes = a + (b << 8) + (c << 16)
        if part['h']:
            first = codes == 0
            idx = first.cumsum() - first - codes
        else:
            idx = signed(codes).cumsum()
        fields = {}
        for spec in part['a']:
            wide = spec['t'] in ('q', 'f', 'u2')
            cols = []
            for channel in range(spec['n']):
                raw = planes(2 if wide else 1, part['nv'])
                code = raw[0] + (raw[1]*256 if wide else 0)
                col = signed(code).cumsum() & (65535 if wide else 255)
                if 'lo' in spec:
                    col = spec['lo'][channel] + spec['r'][channel]*(col/65535)**(2 if spec['t']=='q' else 1)
                elif spec['t'] == 'i1':
                    col = col.astype(np.int8)/127
                else:
                    col = col/(65535 if wide else 255)
                cols.append(col)
            fields[spec['k']] = np.column_stack(cols)
        assert idx.min() >= 0 and idx.max() < part['nv']
        yield part, idx.reshape(-1, 3), fields
    assert offset == len(data)


def wrist_liner(out, start):
    # The sleeve ends inside an open gauntlet. Add a dark knit lining
    # around the join, skinned with the same wrist weight as the cuff.
    rig = json.loads((SRC/'driver.json').read_text())['arm']
    axis = np.array(rig['WA'])
    x = np.array([1.,0.,0.])
    y = np.cross(axis,x)
    rings = [(.058,.026,.031),(.102,.036,.045),(.114,.039,.049),
             (.12,.040,.048),(.124,.039,.046),(.15,.041,.044),(.17,.037,.038)]
    count = 20
    for along, width, depth in rings:
        for a in np.arange(count)*(2*np.pi/count):
            n = np.cos(a)*x+np.sin(a)*y
            v = rig['WR']+along*axis+width*np.cos(a)*x+(depth*np.sin(a)-.003)*y
            out.write('v %.6f %.6f %.6f\n' % tuple(v))
            out.write('vt 255.0 2.0\n')
            out.write('vn %.5f %.5f %.5f\n' % tuple(n))
    for ring in range(len(rings)-1):
        base = start+ring*count
        for i in range(count):
            a,b = base+i,base+(i+1)%count
            for face in ((a,b,b+count),(a,b+count,a+count)):
                out.write('f '+' '.join(f'{v}/{v}/{v}' for v in face)+'\n')


def cockpit(name, faces, fields, spacing):
    # Keep UV seams when merging vertices inside a small spatial cell.
    pos = fields['position']
    uv = fields.get('uv', np.zeros((len(pos), 2)))
    normal = fields.get('aN', fields.get('aNR'))[:, :3]
    keys = np.column_stack((np.floor(pos/spacing), np.floor(uv*(32 if name in ('glove', 'gauntlet') else 16))))
    if name in ('body', 'posed'):
        # The camera sits inches from the visor. Preserve its separate
        # layers, which would otherwise merge with the helmet shell.
        head = fields['aW'][:,2] > .5
        keys[head,0] = np.arange(head.sum()) + 10000
    _, keep, remap = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    triangles = remap.ravel()[faces]
    a,b,c = triangles.T
    triangles = triangles[(a!=b) & (b!=c) & (a!=c)]
    if name == 'shell':
        # The cabin donor has a wider and taller window surround than
        # this coupe. Keep the door liners inside our roof and glazing.
        triangles = triangles[pos[keep][triangles,1].max(axis=1)<.919]
    if name in ('glove', 'gauntlet'):
        # Reject slivers that collapse at OBJ export precision.
        p, q, r = np.round(pos[keep], 5)[triangles].transpose(1,0,2)
        triangles = triangles[np.linalg.norm(np.cross(q-p,r-p),axis=1)>1e-10]
    with (OUT / (name+'.obj')).open('w') as out:
        np.savetxt(out, pos[keep], 'v %.5f %.5f %.5f')
        st = np.column_stack((uv[keep,0],1-uv[keep,1]))
        if name == 'gauntlet':
            # The palm grips the wheel. Only the cuff follows the forearm.
            st[:,0] = np.clip(st[:,0],0,.9999)+np.rint(fields['aW'][keep,0]*255)
        if name == 'posed':
            # Integer UV tiles carry the two weights and side flag to the
            # custom vertex program. The ordinary body OBJ keeps plain UVs.
            weights = fields['aW'][keep]
            code = np.rint(weights[:,:2]*255)
            code[:,0] += (weights[:,3]>.5)*256
            head = weights[:,2]>0
            # On the helmet the fourth weight identifies the mirrored lens.
            code[head,0] = 512 + (weights[head,3]>.5)
            code[head,1] = np.rint(weights[head,2]*255)
            st = np.clip(st,0,.9999)+code
        np.savetxt(out, st, 'vt %.6f %.6f')
        np.savetxt(out, normal[keep], 'vn %.4f %.4f %.4f')
        for a,b,c in triangles+1:
            out.write(f'f {a}/{a}/{a} {b}/{b}/{b} {c}/{c}/{c}\n')

        if name == 'gauntlet':
            wrist_liner(out,len(keep)+1)


def foliage(name, meshes, width, height, angle=0):
    # Orthographic textured impostor. Rasterise in small batches, using a
    # depth buffer so overlapping needles retain their original silhouette.
    h, w = (768, 384) if name else (384, 256)
    colour = np.zeros((h*w,4), np.uint8)
    depth = np.full(h*w, -np.inf)
    for part, faces, fields in meshes:
        texture = np.asarray(Image.open(SRC/(part['tex']+'.webp')).convert('RGBA'))
        points = fields['position'].copy()
        c, s = np.cos(angle), np.sin(angle)
        points[:,0], points[:,2] = points[:,0]*c-points[:,2]*s, points[:,2]*c+points[:,0]*s
        points[:,0] = w*(0.5+points[:,0]/width)
        points[:,1] = h*(0.985-points[:,1]/height)
        uv = fields['uv']
        for start in range(0,len(faces),512):
            ids = faces[start:start+512]
            tris = points[ids]
            lo = np.maximum(0, np.floor(tris[:,:,:2].min(1)).astype(int))
            hi = np.minimum([w,h], np.ceil(tris[:,:,:2].max(1)).astype(int))
            sx, sy = np.maximum(0, hi-lo).T
            area = sx*sy
            i = np.repeat(np.arange(len(area)),area)
            pixel = np.arange(len(i))-(area.cumsum()-area)[i]
            x = lo[i,0]+pixel%sx[i]
            y = lo[i,1]+pixel//sx[i]
            a,b,c = tris[:,0],tris[:,1],tris[:,2]
            bx,by,_ = (b-a).T
            cx,cy,_ = (c-a).T
            den = bx*cy-by*cx
            dx,dy = x+0.5-a[i,0],y+0.5-a[i,1]
            with np.errstate(divide='ignore', invalid='ignore'):
                u = (dx*cy[i]-dy*cx[i])/den[i]
                v = (dy*bx[i]-dx*by[i])/den[i]
                valid = (u>=0)&(v>=0)&(u+v<=1)
            i,u,v = i[valid],u[valid],v[valid]
            addr = y[valid]*w+x[valid]
            weights = np.column_stack((1-u-v,u,v))
            z = (tris[i,:,2]*weights).sum(1)
            pu,pv = (uv[ids[i]]*weights[:,:,None]).sum(1).T % 1
            rgba = texture[(pv*texture.shape[0]).astype(int),(pu*texture.shape[1]).astype(int)]
            mask = rgba[:,3]>85
            np.maximum.at(depth,addr[mask],z[mask])
            visible = mask & (z>=depth[addr])
            colour[addr[visible]] = rgba[visible]
    image = colour.reshape(h,w,4)
    assert np.count_nonzero(image[:,:,3]) > 1000
    frame = Image.fromarray(image)
    if name:
        frame.save(OUT/(name+'.png'))
    return frame


def specimen(name, source, spacing=0):
    """Export an instanced plant or prop with its original texture coordinates."""
    part, faces, fields = source
    pos, uv = fields['position'], fields['uv']
    if spacing:
        # Cluster nearby points within each UV island for small roadside props.
        key = np.column_stack((np.floor(pos/spacing), np.floor(uv*18)))
        _, keep, remap = np.unique(key, axis=0, return_index=True, return_inverse=True)
        pos, uv = pos[keep], uv[keep]
        faces = remap.reshape(-1)[faces]
        faces = faces[(faces != np.roll(faces, 1, axis=1)).all(axis=1)]
    with (OUT/(name+'.obj')).open('w') as out:
        np.savetxt(out, pos, 'v %.5f %.5f %.5f')
        np.savetxt(out, np.column_stack((uv[:,0], 1-uv[:,1])), 'vt %.6f %.6f')
        for a,b,c in faces+1:
            out.write(f'f {a}/{a} {b}/{b} {c}/{c}\n')
    image = Image.open(SRC/(part['tex']+'.webp')).convert('RGBA')
    image.thumbnail((1024,1024))
    image.save(OUT/(name+'.png'))


def roadside(plants):
    specimen('stone', plants['boulder_01'], .24)
    specimen('boulder', plants['boulder_01'], .091)
    specimen('stump', plants['tree_stump_01'], .037)
    specimen('log', plants['dead_tree_trunk_02'], .05)
    specimen('tuft', plants['grass_medium_01_2'])


def stands(plants):
    for name, high, low, width, height in (
            ('pine','fir_tree_01_2_0','fir_tree_01_2_1',8,15),
            ('young','fir_sapling_medium_2_0','fir_sapling_medium_2_1',5.4,6.3),
            ('bush','shrub_02_0','shrub_02_3',2.2,1.8),
            ('bracken','fern_02_0','fern_02_2',1.2,.52)):
        specimen(name, plants[high])
        specimen(name+'_mid', plants[low])
        parts = [plants[high]]
        if high+'_t' in plants:
            specimen(name+'_wood', plants[high+'_t'])
            parts.insert(0, plants[high+'_t'])
        atlas = Image.new('RGBA', (1024,768))
        for i in range(8):
            tile = foliage(None, parts, width, height, i*np.pi/4)
            atlas.paste(tile, ((i%4)*256,(i//4)*384))
        atlas.save(OUT/(name+'_atlas.png'))


def mist():
    y,x = np.mgrid[-31:32,-31:32]/31
    pixels = np.full((63,63,4),255,np.uint8)
    pixels[:,:,3] = 255*np.maximum(0,1-x*x-y*y)**2
    Image.fromarray(pixels).save(OUT/'mist.png')


if __name__ == '__main__':
    mist()
    for key in ('asphalt','asphalt_n','forest','gravel','bark','driver_c','glove_c'):
        image = Image.open(SRC/(key+'.webp')).convert('RGB')
        image.thumbnail((1024,1024))
        image.save(OUT/(key+'.png'))
    for file in ('driver','cabin'):
        for part, indices, fields in decode(file):
            name = part['name']
            spacing = dict(body=.017, glove=.007, dash=.022, cage=.021, seat=.026, seal=.018, shell=.038)
            cockpit(name, indices, fields, spacing[name])
            if name == 'glove':
                cockpit('gauntlet', indices, fields, .005)
            if name == 'body':
                cockpit('posed', indices, fields, spacing[name])
    plants = {item[0]['name']: item for item in decode('plants')}
    roadside(plants)
    stands(plants)
    foliage('fir', [plants['fir_tree_01_0_1_t'],plants['fir_tree_01_0_1']], 8,20)
    foliage('shrub', [plants['shrub_02_0'], plants['fern_02_0']], 1.65,1.78)
    foliage('sapling', [plants['fir_sapling_medium_2_0_t'],
                        plants['fir_sapling_medium_2_0']], 5.1,6.2)
