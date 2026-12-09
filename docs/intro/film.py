# DevScope intro film (docs/devscope-intro.mp4 and .gif). The viewer in it is the REAL viewer:
# screenshots taken by capture.mjs from `devscope serve` while it received each app's events.
# Apps on the left are drawn here; sound is synthesized. Encoded by ffmpeg.
#   node capture.mjs shots                 real viewer screenshots (server on :7799)
#   python film.py still 6.6 out.png       one frame
#   python film.py render out.mp4          whole film
import json, math, os, subprocess, sys, wave
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
SHOTS = os.path.join(HERE, 'shots')
W, H, FPS, DUR = 1920, 1080, 30, 15.0

BG = (10, 10, 10); PANEL = (23, 23, 23); PANEL2 = (32, 32, 32); LINE = (46, 46, 46)
FG = (245, 245, 245); MUTED = (163, 163, 163); FAINT = (115, 115, 115)
BRAND = (251, 146, 60); OK = (74, 222, 128); BAD = (248, 113, 113)
INK = (23, 23, 23); SUB = (115, 115, 115); PAPER = (250, 250, 249); GREY = (231, 229, 228)

_fc = {}
def font(size, kind='ui', ss=1):
    key = (size, kind, ss)
    if key not in _fc:
        name = {'ui': 'segoeui.ttf', 'bold': 'segoeuib.ttf', 'semi': 'seguisb.ttf', 'mono': 'consola.ttf'}[kind]
        try: _fc[key] = ImageFont.truetype('C:/Windows/Fonts/' + name, int(size * ss))
        except OSError: _fc[key] = ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', int(size * ss))
    return _fc[key]

def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def ramp(t, t0, t1): return clamp((t - t0) / (t1 - t0)) if t1 > t0 else float(t >= t0)
def ease(t, t0, t1):
    x = ramp(t, t0, t1); return x * x * (3 - 2 * x)
def back(t, t0, t1):
    x = ramp(t, t0, t1); c = 1.5; return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2
def mix(c1, c2, a): return tuple(int(round(c1[i] + (c2[i] - c1[i]) * a)) for i in range(3))

class Canvas:
    def __init__(self, w, h, ss=1, bg=BG, mode='RGB'):
        self.ss = ss; self.im = Image.new(mode, (int(w * ss), int(h * ss)), bg); self.d = ImageDraw.Draw(self.im)
    def S(self, v): return int(round(v * self.ss))
    def f(self, size, kind='ui'): return font(size, kind, self.ss)
    def rect(self, x, y, w, h, fill, r=0, outline=None, width=1):
        self.d.rounded_rectangle([self.S(x), self.S(y), self.S(x + w), self.S(y + h)], radius=self.S(r), fill=fill, outline=outline, width=self.S(width) if outline else 0)
    def text(self, x, y, s, size, fill, kind='ui', anchor='la'):
        self.d.text((self.S(x), self.S(y)), s, font=self.f(size, kind), fill=fill, anchor=anchor)
    def tw(self, s, size, kind='ui'): return self.d.textlength(s, font=self.f(size, kind)) / self.ss
    def circle(self, x, y, r, fill=None, outline=None, width=1):
        self.d.ellipse([self.S(x - r), self.S(y - r), self.S(x + r), self.S(y + r)], fill=fill, outline=outline, width=self.S(width) if outline else 0)
    def arc(self, x, y, r, a0, a1, fill, width):
        self.d.arc([self.S(x - r), self.S(y - r), self.S(x + r), self.S(y + r)], a0, a1, fill=fill, width=self.S(width))
    def poly(self, pts, fill): self.d.polygon([(self.S(a), self.S(b)) for a, b in pts], fill=fill)
    def line(self, pts, fill, width): self.d.line([(self.S(a), self.S(b)) for a, b in pts], fill=fill, width=self.S(width), joint='curve')

# ---------------- timeline ----------------
STATES = [(0.0, 'rn0'), (1.0, 'rn1'), (2.05, 'rn2'), (3.3, 'rn3'),
          (5.2, 'web1'), (6.55, 'web2'), (7.65, 'web3'),
          (9.45, 'next1'), (10.65, 'next2'), (11.75, 'next3')]
XFADE = 0.22
ACTS = [  # start, end, name
    (0.0, 4.75, 'React Native'), (4.75, 9.05, 'React'), (9.05, 13.0, 'Next.js')]
T_END = 13.0
TAP_ORDERS = 1.8; CLICK_RN = 3.2
TAP_SAVE = 6.35; CLICK_WEB = 7.55
TAP_PAY = 10.35; CLICK_NEXT = 11.65
ZOOMS = [(3.45, 4.55), (7.8, 8.85), (11.9, 12.85)]  # zoom into the detail pane
CAPTIONS = [
    (0.25, 4.55, 'React Native: every API call, grouped by screen.'),
    (4.95, 8.85, 'React: the 422 behind “Couldn’t save”.'),
    (9.25, 12.85, 'Next.js: the 500 behind “Something went wrong”.'),
]

# viewer window
VX, VY, VW = 660, 140, 1220
SHOT_W, SHOT_H = 1920, 1290
VH = round(VW * SHOT_H / SHOT_W)  # 820
VSCALE = VW / SHOT_W
ROW = json.load(open(os.path.join(SHOTS, 'rects.json')))
ROWPT = {k: ((r['x'] + 300) * ROW['scale'], (r['y'] + r['h'] / 2) * ROW['scale']) for k, r in ROW['rects'].items()}
ZOOM_BOX = (320, 30, 320 + 1600, 30 + round(1600 * SHOT_H / SHOT_W))

_shots = {}
def shot(name):
    if name not in _shots: _shots[name] = Image.open(os.path.join(SHOTS, name + '.png')).convert('RGB')
    return _shots[name]

def zoom_amount(t):
    z = 0.0
    for a, b in ZOOMS: z = max(z, ease(t, a, a + 0.55) * (1 - ease(t, b - 0.35, b)))
    return z

def crop_box(t):
    z = zoom_amount(t)
    return tuple(0 + (ZOOM_BOX[i] - 0) * z if i < 2 else [SHOT_W, SHOT_H][i - 2] + (ZOOM_BOX[i] - [SHOT_W, SHOT_H][i - 2]) * z for i in range(4))

def viewer_image(t):
    cur = 0
    for i, (ts, _) in enumerate(STATES):
        if t >= ts: cur = i
    im = shot(STATES[cur][1])
    a = ramp(t, STATES[cur][0], STATES[cur][0] + XFADE)
    if cur > 0 and a < 1: im = Image.blend(shot(STATES[cur - 1][1]), im, a)
    box = crop_box(t)
    return im.resize((VW, VH), Image.LANCZOS, box=box), box

def shot_to_frame(pt, box):
    sx = (pt[0] - box[0]) / (box[2] - box[0]); sy = (pt[1] - box[1]) / (box[3] - box[1])
    return VX + sx * VW, VY + sy * VH

# ---------------- apps (left) ----------------
LW, LH, LSS = 620, 1080, 2

def phone(c, t, x0, y0):
    pw, ph = 340, 700
    c.rect(x0 - 10, y0 - 10, pw + 20, ph + 20, (30, 30, 30), r=48)
    c.rect(x0, y0, pw, ph, PAPER, r=40)
    c.circle(x0 + pw / 2, y0 + 22, 7, (30, 30, 30))
    c.text(x0 + 28, y0 + 14, '9:41', 14, INK, 'semi')
    orders = t >= TAP_ORDERS + 0.12
    x = x0 + 24
    c.text(x, y0 + 56, 'ShopKart', 15, BRAND, 'bold')
    c.text(x, y0 + 80, 'Orders' if orders else 'Home', 28, INK, 'bold')
    boot = ease(t, 0.55, 1.0)
    if not orders:
        for i, (n, p) in enumerate([('Ceramic mug', '₹ 450'), ('Pour-over kettle', '₹ 1,890'), ('Coffee beans', '₹ 620')]):
            y = y0 + 140 + i * 150 + (1 - boot) * 20
            col = mix(PAPER, GREY, boot)
            c.rect(x, y, pw - 48, 130, mix(PAPER, (245, 245, 244), boot), r=18)
            c.rect(x + 14, y + 14, 102, 102, col, r=14)
            c.text(x + 132, y + 30, n, 17, mix(PAPER, INK, boot), 'semi')
            c.text(x + 132, y + 58, p, 16, mix(PAPER, SUB, boot))
    else:
        a = ease(t, TAP_ORDERS + 0.12, TAP_ORDERS + 0.5)
        y = y0 + 140 + (1 - a) * 16
        c.rect(x, y, pw - 48, 150, mix(PAPER, (245, 245, 244), a), r=18)
        c.text(x + 18, y + 18, 'Order o_771', 18, mix(PAPER, INK, a), 'semi')
        c.text(x + 18, y + 48, '3 items  ·  ₹ 2,960', 16, mix(PAPER, SUB, a))
        c.rect(x + 18, y + 88, 96, 32, mix(PAPER, (220, 252, 231), a), r=16)
        c.text(x + 66, y + 104, 'Shipped', 14, mix(PAPER, (21, 128, 61), a), 'semi', 'mm')
    # tab bar
    ty = y0 + ph - 76
    c.rect(x0, ty, pw, 1, GREY)
    for i, name in enumerate(['Home', 'Orders', 'Account']):
        cx = x0 + pw * (i + 0.5) / 3
        on = (name == 'Orders') == orders and name != 'Account'
        c.circle(cx, ty + 26, 9, BRAND if on else (214, 211, 209))
        c.text(cx, ty + 50, name, 13, INK if on else SUB, 'semi' if on else 'ui', 'mm')
    return {'orders_tab': (x0 + pw / 2, ty + 30)}

def browser(c, t, x0, y0, url, body, w=560, h=560):
    c.rect(x0, y0, w, h, PAPER, r=14)
    c.rect(x0, y0, w, 44, (231, 229, 228), r=14); c.rect(x0, y0 + 30, w, 14, (231, 229, 228))
    for i, col in enumerate([(248, 113, 113), (250, 204, 21), (74, 222, 128)]): c.circle(x0 + 22 + i * 18, y0 + 22, 6, col)
    c.rect(x0 + 90, y0 + 9, w - 110, 26, PAPER, r=13)
    c.text(x0 + 106, y0 + 22, url, 14, SUB, 'ui', 'lm')
    return body(c, t, x0 + 32, y0 + 76, w - 64)

def settings_page(c, t, x, y, w):
    c.text(x, y, 'Settings', 30, INK, 'bold')
    c.text(x, y + 44, 'Your profile', 15, SUB)
    fields = [('Name', 'Asha'), ('Email', 'asha@example')]
    for i, (lab, val) in enumerate(fields):
        fy = y + 100 + i * 96
        c.text(x, fy, lab, 14, SUB, 'semi')
        c.rect(x, fy + 24, w, 46, (255, 255, 255), r=10, outline=(214, 211, 209), width=1.5)
        c.text(x + 14, fy + 47, val, 17, INK, 'ui', 'lm')
    by = y + 310
    press = 1 - 0.05 * math.sin(math.pi * ramp(t, TAP_SAVE - 0.05, TAP_SAVE + 0.15))
    bw = 150 * press
    c.rect(x + (150 - bw) / 2, by, bw, 48, INK, r=12)
    c.text(x + 75, by + 24, 'Save', 17, PAPER, 'semi', 'mm')
    e = ease(t, TAP_SAVE + 0.2, TAP_SAVE + 0.45)
    if e > 0:
        ty = by + 74 + (1 - e) * 10
        c.rect(x, ty, w, 52, mix(PAPER, (254, 226, 226), e), r=10)
        c.text(x + 18, ty + 26, 'Couldn’t save. Try again.', 16, mix(PAPER, (185, 28, 28), e), 'semi', 'lm')
    return {'save': (x + 80, by + 28)}

def checkout_page(c, t, x, y, w):
    c.text(x, y, 'Checkout', 30, INK, 'bold')
    c.text(x, y + 44, 'Next.js · app/checkout/page.tsx', 14, SUB, 'mono')
    for i, (n, p) in enumerate([('Ceramic mug', '₹ 450'), ('Pour-over kettle', '₹ 1,890'), ('Coffee beans', '₹ 620')]):
        iy = y + 96 + i * 44
        c.text(x, iy, n, 17, INK); c.text(x + w, iy, p, 17, INK, 'ui', 'ra')
    c.rect(x, y + 232, w, 1, GREY)
    c.text(x, y + 248, 'Total', 17, SUB); c.text(x + w, y + 246, '₹ 2,960', 20, INK, 'bold', 'ra')
    by = y + 300
    busy = TAP_PAY + 0.05 <= t < TAP_PAY + 0.3
    press = 1 - 0.04 * math.sin(math.pi * ramp(t, TAP_PAY - 0.05, TAP_PAY + 0.15))
    bw = w * press
    c.rect(x + (w - bw) / 2, by, bw, 52, (64, 64, 64) if busy else INK, r=12)
    if busy:
        a0 = (t * 500) % 360; c.arc(x + w / 2, by + 26, 11, a0, a0 + 270, PAPER, 3)
    else:
        c.text(x + w / 2, by + 26, 'Pay ₹ 2,960', 17, PAPER, 'semi', 'mm')
    e = ease(t, TAP_PAY + 0.3, TAP_PAY + 0.55)
    if e > 0:
        ty = by + 74 + (1 - e) * 10
        c.rect(x, ty, w, 52, mix(PAPER, (254, 226, 226), e), r=10)
        c.text(x + 18, ty + 26, 'Something went wrong.', 16, mix(PAPER, (185, 28, 28), e), 'semi', 'lm')
    return {'pay': (x + w / 2, by + 30)}

def left_panel(t):
    c = Canvas(LW, LH, LSS)
    hot = {}
    for i, (a, b, name) in enumerate(ACTS):
        if not (a - 0.5 <= t <= b + 0.5): continue
        # the old app is gone before the new one arrives: no blend of two apps
        enter = 1.0 if i == 0 else ease(t, a, a + 0.32)
        leave = ease(t, b - 0.3, b) if i < len(ACTS) - 1 else ease(t, T_END - 0.1, T_END + 0.3)
        if enter <= 0 or leave >= 1: continue
        dy = (1 - enter) * 60 - leave * 60
        sub = Canvas(LW, LH, LSS)
        if name == 'React Native': pts = phone(sub, t, 140, 220 + dy)
        elif name == 'React': pts = browser(sub, t, 30, 300 + dy, 'localhost:5173/settings', settings_page)
        else: pts = browser(sub, t, 30, 300 + dy, 'localhost:3000/checkout', checkout_page)
        alpha = enter * (1 - leave)
        c.im = Image.blend(c.im, sub.im, alpha) if alpha < 1 else sub.im
        c.d = ImageDraw.Draw(c.im)
        hot.update(pts)
    return c.im.resize((LW, LH), Image.LANCZOS), hot

# ---------------- overlays ----------------
def pointer_tile(s=1.0, ss=3):
    c = Canvas(30, 36, ss, bg=(0, 0, 0, 0), mode='RGBA')
    pts = [(0, 0), (0, 22), (6, 17), (10, 26), (14, 24), (10, 15.5), (17, 15.5)]
    c.poly([(2 + px * s * 1.12, 2 + py * s * 1.12) for px, py in pts], (0, 0, 0, 255))
    c.poly([(3 + px * s, 3 + py * s) for px, py in pts], (255, 255, 255, 255))
    return c.im.resize((30, 36), Image.LANCZOS)

def pointer_path(t, hot, box):
    rn_tab = (140 + 170, 220 + 700 - 46)  # Orders tab (phone x0 + pw/2, ty + 30)
    save = (30 + 32 + 80, 300 + 76 + 338)
    pay = (30 + 32 + 248, 300 + 76 + 330)
    rest = (600, 1000)
    row = lambda k: shot_to_frame(ROWPT[k], (0, 0, SHOT_W, SHOT_H))
    keys = [(0.0, (480, 1130)), (1.35, rn_tab), (1.95, rn_tab), (2.7, (900, 600)), (3.05, row('rn')), (3.45, row('rn')), (4.4, (1000, 1130)),
            (5.4, (520, 1130)), (6.15, save), (6.6, save), (7.15, (880, 560)), (7.45, row('web')), (7.8, row('web')), (8.7, (1000, 1130)),
            (9.7, (560, 1130)), (10.2, pay), (10.7, pay), (11.25, (880, 560)), (11.55, row('next')), (11.9, row('next')), (12.8, (1000, 1130)), (99, (1000, 1130))]
    for (ta, pa), (tb, pb) in zip(keys, keys[1:]):
        if ta <= t <= tb:
            k = ease(t, ta, tb); return pa[0] + (pb[0] - pa[0]) * k, pa[1] + (pb[1] - pa[1]) * k
    return keys[-1][1]

CLICKS = [TAP_ORDERS, CLICK_RN, TAP_SAVE, CLICK_WEB, TAP_PAY, CLICK_NEXT]

def draw_pointer(frame, d, t, hot, box):
    if t > T_END - 0.1: return
    x, y = pointer_path(t, hot, box)
    # once zoom starts the pointer rides along with the row it clicked
    z = zoom_amount(t)
    if z > 0:
        fx, fy = (x - VX) / VW * SHOT_W, (y - VY) / VH * SHOT_H
        if VX <= x <= VX + VW: x, y = shot_to_frame((fx, fy), box)
    for tc in CLICKS:
        rr = ramp(t, tc, tc + 0.4)
        if 0 < rr < 1:
            r = 10 + 26 * rr; a = 1 - rr
            col = mix(BG, (255, 255, 255), 0.85 * a) if x > VX else mix(PAPER, (90, 90, 90), a)
            d.ellipse([x - r, y - r, x + r, y + r], outline=col, width=3)
    s = 1 - 0.12 * max(math.sin(math.pi * ramp(t, tc - 0.05, tc + 0.15)) for tc in CLICKS)
    tile = pointer_tile(s)
    frame.paste(tile, (int(x) - 3, int(y) - 3), tile)

def draw_chrome(frame, d, t):
    # browser bar over the real viewer
    c = Canvas(W, H); c.im = frame; c.d = d
    c.rect(VX - 1, VY - 40, VW + 2, VH + 41, (38, 38, 38), r=12)
    c.rect(VX, VY - 39, VW, 39, (28, 28, 28), r=11)
    for i, col in enumerate([(248, 113, 113), (250, 204, 21), (74, 222, 128)]): c.circle(VX + 20 + i * 18, VY - 20, 5.5, col)
    c.rect(VX + 90, VY - 32, 300, 25, (16, 16, 16), r=12)
    c.text(VX + 106, VY - 20, 'localhost:7788', 14, MUTED, 'ui', 'lm')
    c.text(VX + VW - 18, VY - 20, 'devscope serve', 13, FAINT, 'mono', 'rm')
    # platform chips
    act = max((i for i, (a, b, _) in enumerate(ACTS) if t >= a), default=0)
    x = 660
    c.text(60, 62, 'Works with', 20, FAINT, 'ui', 'lm')
    x = 60 + c.tw('Works with', 20) + 22
    for i, (a, b, name) in enumerate(ACTS):
        on = ease(t, a, a + 0.3) * (1 - (ease(t, b, b + 0.3) if i < 2 else ease(t, T_END, T_END + 0.3)))
        wv = c.tw(name, 20, 'semi') + 40
        c.rect(x, 42, wv, 40, mix(PANEL, (67, 32, 8), on), r=20, outline=mix(LINE, BRAND, on), width=1.5)
        c.text(x + wv / 2, 62, name, 20, mix(MUTED, FG, on), 'semi', 'mm')
        x += wv + 12
    c.text(W - 60, 62, 'one local viewer', 18, FAINT, 'ui', 'rm')

def draw_caption(frame, d, t):
    for t0, t1, s in CAPTIONS:
        a = ease(t, t0, t0 + 0.3) * (1 - ease(t, t1 - 0.25, t1))
        if a <= 0: continue
        f = font(34, 'semi'); y = 1024 + (1 - a) * 10
        d.text((W / 2, y), s, font=f, fill=mix(BG, FG, a), anchor='mm')

LOGO = None
def logo():
    global LOGO
    if LOGO is None:
        LOGO = Image.open(os.path.join(SHOTS, 'logo.png')).convert('RGB').resize((96, 96), Image.LANCZOS)
    return LOGO

def end_card(frame, t):
    a = ease(t, T_END, T_END + 0.45)
    if a <= 0: return frame
    frame = Image.blend(frame, Image.new('RGB', frame.size, BG), a)
    d = ImageDraw.Draw(frame)
    c = Canvas(W, H); c.im = frame; c.d = d
    rise = (1 - back(t, T_END + 0.15, T_END + 0.75)) * 24
    ta = ease(t, T_END + 0.15, T_END + 0.5)
    tf = font(92, 'bold'); tw = d.textlength('DevScope', font=tf)
    lg = logo()
    lx = int(W / 2 - (tw + 116) / 2); ly = int(380 + rise - 48)
    frame.paste(Image.blend(Image.new('RGB', lg.size, BG), lg, ta), (lx, ly))
    d.text((lx + 116, 380 + rise), 'DevScope', font=tf, fill=mix(BG, FG, ta), anchor='lm')
    sa = ease(t, T_END + 0.35, T_END + 0.7)
    d.text((W / 2, 488 + rise), 'Every API call, screen and log your app makes. Live, dev builds only.', font=font(30), fill=mix(BG, MUTED, sa), anchor='mm')
    # platforms
    names = ['React Native', 'React', 'Next.js']
    widths = [c.tw(n, 24, 'semi') + 48 for n in names]
    x = W / 2 - (sum(widths) + 16 * 2) / 2
    for i, n in enumerate(names):
        pa = ease(t, T_END + 0.5 + i * 0.12, T_END + 0.8 + i * 0.12)
        c.rect(x, 548 + (1 - pa) * 10, widths[i], 48, mix(BG, (67, 32, 8), pa), r=24, outline=mix(BG, BRAND, pa), width=1.5)
        c.text(x + widths[i] / 2, 572 + (1 - pa) * 10, n, 24, mix(BG, FG, pa), 'semi', 'mm')
        x += widths[i] + 16
    ca = ease(t, T_END + 0.9, T_END + 1.25)
    cmd = 'npx react-devscope init'; fw = c.tw(cmd, 28, 'mono')
    c.rect(W / 2 - fw / 2 - 30, 640, fw + 60, 64, mix(BG, PANEL2, ca), r=12, outline=mix(BG, LINE, ca))
    c.text(W / 2, 672, cmd, 28, mix(BG, BRAND, ca), 'mono', 'mm')
    return frame

def frame(t):
    fr = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(fr)
    draw_chrome(fr, d, t)
    vim, box = viewer_image(t)
    mask = Image.new('L', (VW, VH), 0); ImageDraw.Draw(mask).rounded_rectangle([0, -20, VW - 1, VH - 1], radius=11, fill=255)
    fr.paste(vim, (VX, VY), mask)
    lp, hot = left_panel(t)
    fr.paste(lp, (0, 0), Image.eval(lp.convert('L'), lambda v: 255 if v > 12 else int(v * 21)))
    draw_caption(fr, d, t)
    draw_pointer(fr, d, t, hot, box)
    return end_card(fr, t)

# ---------------- sound ----------------
SR = 48000
def sound(path):
    n = int(SR * DUR); out = np.zeros(n); tt = np.arange(n) / SR
    def add(t0, sig):
        i = int(t0 * SR); j = min(n, i + len(sig)); out[i:j] += sig[: j - i]
    def env(d, att=0.004, dec=None):
        k = np.arange(int(d * SR)) / SR; return k, np.minimum(1, k / att) * np.exp(-k / (dec or d / 4))
    def blip(f, d=0.09, v=0.18):
        k, e = env(d, dec=0.025); return v * e * np.sin(2 * np.pi * f * k)
    def click(v=0.1):
        k, e = env(0.03, att=0.0005, dec=0.004); return v * e * np.random.default_rng(1).standard_normal(len(k))
    def buzz(v):
        k, e = env(0.35, dec=0.12); return v * (0.5 * e * np.sign(np.sin(2 * np.pi * 98 * k)) + 0.6 * e * np.sin(2 * np.pi * 196 * k))
    pad = sum(g * np.sin(2 * np.pi * f * tt + 0.3 * np.sin(2 * np.pi * 0.2 * tt)) for f, g in ((110, 0.05), (164.8, 0.035), (220, 0.02)))
    out += pad * np.clip(tt / 0.6, 0, 1) * np.clip((DUR - tt) / 1.0, 0, 1)
    for tc in CLICKS: add(tc, click())
    for ts, name in STATES[1:]:
        if name in ('rn3', 'web3', 'next3'): add(ts, blip(880, 0.12, 0.1))
        elif name in ('web2', 'next2'): add(ts, buzz(0.2 if name == 'web2' else 0.28))
        else: add(ts, blip(1320, 0.08, 0.12)); add(ts + 0.09, blip(1100, 0.08, 0.08))
    for a, _, _ in ACTS[1:]: add(a, blip(660, 0.25, 0.08))
    for i, f in enumerate((523.25, 659.25, 783.99, 1046.5)): add(T_END + 0.15 + i * 0.08, blip(f, 0.7, 0.13))
    out = np.tanh(out / np.max(np.abs(out)) * 2.2) / np.tanh(2.2)
    out = out / np.max(np.abs(out)) * 10 ** (-3 / 20)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((out * 32767).astype(np.int16).tobytes())

if __name__ == '__main__':
    if sys.argv[1] == 'still':
        frame(float(sys.argv[2])).save(sys.argv[3])
    else:
        out = sys.argv[2]; wav = out[:-4] + '.wav'; sound(wav)
        p = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-i', wav,
                              '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p',
                              '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-c:a', 'aac', '-b:a', '160k',
                              '-shortest', '-movflags', '+faststart', out], stdin=subprocess.PIPE)
        for i in range(int(DUR * FPS)):
            p.stdin.write(frame(i / FPS).tobytes())
            if i % 60 == 0: print('frame', i, flush=True)
        p.stdin.close(); p.wait(); print('done', p.returncode)
