import zlib, struct, math

def png(path, w, h, px):
    raw = b''.join(b'\x00' + bytes(sum((list(px(x, y)) for x in range(w)), [])) for y in range(h))
    def ch(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw, 9)) + ch(b'IEND', b''))

BG = (11, 14, 22); OR = (245, 166, 35)

def make(w, h):
    s = min(w, h); cx, cy = w / 2, h / 2; R = s * 0.36
    def px(x, y):
        # fond arrondi
        r = s * 0.12
        dx = max(abs(x - cx) - (w / 2 - r), 0); dy = max(abs(y - cy) - (h / 2 - r), 0)
        if dx * dx + dy * dy > r * r:
            return (0, 0, 0, 0)
        d = math.hypot(x - cx, y - cy)
        if R - s * 0.045 <= d <= R:
            return OR + (255,)
        # triangle lecture
        a = s * 0.17
        x0 = cx - a * 0.55
        if x0 <= x <= x0 + a * 1.5:
            t = (x - x0) / (a * 1.5)
            if abs(y - cy) <= a * (1 - t):
                return OR + (255,)
        return BG + (255,)
    return px

png('icon-512.png', 512, 512, make(512, 512))
png('icon-256.png', 256, 256, make(256, 256))
png('thumbnail.png', 640, 360, make(640, 360))
