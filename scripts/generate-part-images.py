from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = Path(r"d:\AVHACK\apps\api\assets\parts")
OUT_DIR.mkdir(parents=True, exist_ok=True)

BG = (248, 250, 252)       # #f8fafc
BORDER = (203, 213, 225)   # #cbd5e1
INK = (15, 23, 42)         # #0f172a
MID = (71, 85, 105)        # #475569
LIGHT = (226, 232, 240)    # #e2e8f0

def base_canvas(label: str):
    img = Image.new("RGB", (320, 220), BG)
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 0, 319, 219], outline=BORDER, width=2)
    draw.line([(16, 184), (304, 184)], fill=BORDER, width=1)
    font = ImageFont.load_default()
    draw.text((16, 194), label, fill=MID, font=font)
    return img, draw

def draw_bearing():
    img, d = base_canvas("SKF 6205-2RS1  |  25 x 52 x 15 mm")
    cx, cy = 160, 96
    d.ellipse([cx-66, cy-66, cx+66, cy+66], fill=LIGHT, outline=INK, width=4)
    d.ellipse([cx-48, cy-48, cx+48, cy+48], fill=BG, outline=MID, width=2)
    d.ellipse([cx-24, cy-24, cx+24, cy+24], fill=LIGHT, outline=INK, width=4)
    d.ellipse([cx-14, cy-14, cx+14, cy+14], fill=BG, outline=INK, width=2)
    import math
    for i in range(8):
        ang = i * math.pi / 4
        bx = cx + int(36 * math.cos(ang))
        by = cy + int(36 * math.sin(ang))
        d.ellipse([bx-7, by-7, bx+7, by+7], fill=INK)
    img.save(OUT_DIR / "bearing-6205.png")

def draw_sensor():
    img, d = base_canvas("OMRON E2B-M12  |  10-30V DC PNP")
    d.rectangle([72, 74, 216, 118], fill=LIGHT, outline=INK, width=3)
    for x in range(96, 196, 10):
        d.line([(x, 74), (x, 118)], fill=MID, width=1)
    d.rectangle([216, 78, 238, 114], fill=INK)
    d.rectangle([52, 86, 72, 106], fill=MID)
    d.line([(52, 96), (26, 96), (26, 140)], fill=INK, width=3)
    d.rectangle([126, 66, 140, 126], fill=BG, outline=INK, width=2)
    d.rectangle([162, 66, 176, 126], fill=BG, outline=INK, width=2)
    img.save(OUT_DIR / "sensor-e2b.png")

def draw_belt():
    img, d = base_canvas("FENNER SPB 2120  |  WEDGE V-BELT")
    d.ellipse([60, 44, 260, 148], outline=INK, width=12)
    d.ellipse([76, 58, 244, 134], outline=MID, width=3)
    d.polygon([(140, 138), (180, 138), (172, 156), (148, 156)], fill=INK)
    img.save(OUT_DIR / "belt-spb.png")

def draw_valve():
    img, d = base_canvas("YUKEN DSG-01  |  24V DC SOLENOID")
    d.rectangle([104, 70, 216, 134], fill=LIGHT, outline=INK, width=3)
    d.rectangle([56, 78, 104, 126], fill=MID, outline=INK, width=2)
    d.rectangle([216, 78, 264, 126], fill=MID, outline=INK, width=2)
    d.rectangle([124, 54, 196, 70], fill=INK)
    d.ellipse([126, 92, 142, 108], fill=BG, outline=INK, width=2)
    d.ellipse([152, 92, 168, 108], fill=BG, outline=INK, width=2)
    d.ellipse([178, 92, 194, 108], fill=BG, outline=INK, width=2)
    img.save(OUT_DIR / "valve-yuken.png")

def draw_motor():
    img, d = base_canvas("ABB 3.7 kW (5 HP)  |  415V IE3")
    d.rectangle([90, 56, 224, 136], fill=LIGHT, outline=INK, width=3)
    for y in range(66, 132, 10):
        d.line([(96, y), (218, y)], fill=MID, width=2)
    d.rectangle([68, 66, 90, 126], fill=MID, outline=INK, width=2)
    d.rectangle([224, 88, 266, 104], fill=LIGHT, outline=INK, width=3)
    d.rectangle([136, 36, 180, 56], fill=BG, outline=INK, width=2)
    d.rectangle([102, 136, 212, 150], fill=INK)
    img.save(OUT_DIR / "motor-abb.png")

def draw_contactor():
    img, d = base_canvas("SCHNEIDER LC1D25  |  25A 3-POLE")
    d.rectangle([104, 34, 216, 156], fill=LIGHT, outline=INK, width=3)
    d.rectangle([120, 52, 200, 136], fill=BG, outline=MID, width=2)
    for x in (134, 160, 186):
        d.ellipse([x-7, 40, x+7, 50], outline=INK, width=2)
        d.ellipse([x-7, 140, x+7, 150], outline=INK, width=2)
    d.rectangle([144, 78, 176, 110], fill=INK)
    img.save(OUT_DIR / "contactor-schneider.png")

def draw_bolt():
    img, d = base_canvas("UNBRAKO M12x50  |  GRADE 12.9")
    d.rectangle([72, 62, 112, 130], fill=INK, outline=INK, width=2)
    d.rectangle([112, 78, 248, 114], fill=LIGHT, outline=INK, width=3)
    for x in range(160, 244, 8):
        d.line([(x, 78), (x-4, 114)], fill=MID, width=2)
    img.save(OUT_DIR / "bolt-unbrako.png")

def draw_grinder():
    img, d = base_canvas("BOSCH GWS 800  |  800W 100mm")
    d.rectangle([128, 76, 244, 112], fill=LIGHT, outline=INK, width=3)
    d.rectangle([244, 84, 270, 104], fill=INK)
    d.rectangle([86, 68, 128, 118], fill=MID, outline=INK, width=2)
    d.ellipse([54, 96, 126, 162], outline=INK, width=4, fill=BG)
    d.ellipse([80, 120, 100, 138], fill=INK)
    img.save(OUT_DIR / "grinder-bosch.png")

def draw_generic():
    img, d = base_canvas("FACMART SPARE PART  |  VERIFIED")
    d.rectangle([110, 50, 210, 142], fill=LIGHT, outline=INK, width=3)
    d.line([(110, 50), (210, 142)], fill=MID, width=2)
    d.line([(210, 50), (110, 142)], fill=MID, width=2)
    d.ellipse([140, 76, 180, 116], fill=BG, outline=INK, width=3)
    img.save(OUT_DIR / "generic-part.png")

for fn in (
    draw_bearing,
    draw_sensor,
    draw_belt,
    draw_valve,
    draw_motor,
    draw_contactor,
    draw_bolt,
    draw_grinder,
    draw_generic,
):
    fn()
print("Generated 9 PNG part images in", OUT_DIR)
