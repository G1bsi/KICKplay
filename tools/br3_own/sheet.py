import sys, json, os; from PIL import Image, ImageDraw, ImageFont
L = json.load(open(sys.argv[1], encoding='utf8')); cols = int(sys.argv[3]); tw = int(sys.argv[4]); ft = ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', 14); im0 = Image.open(L[0][0]); th = round(tw * im0.height / im0.width); im0.close(); rows = -(-len(L) // cols); S = Image.new('RGB', (cols * tw, rows * (th + 20)), (20, 20, 20)); d = ImageDraw.Draw(S)
for i, (f, t) in enumerate(L):
    with Image.open(f) as q: im = q.convert('RGB')
    im.save(f.replace('.ppm', '.jpg'), quality=92); x, y = i % cols * tw, i // cols * (th + 20); S.paste(im.resize((tw, th), Image.LANCZOS), (x, y + 20)); d.text((x + 6, y + 1), t, fill=(235, 235, 235), font=ft)
    os.remove(f)
S.save(sys.argv[2], quality=90)
