"""Contact sheet of screenshots: python3 tools/sheet.py out.png a.png b.png ..."""
import sys
from PIL import Image
out, *names = sys.argv[1:]
ims = [Image.open(n).convert('RGB').resize((800, 450)) for n in names]
rows = (len(ims) + 1) // 2
sheet = Image.new('RGB', (1600, 450 * rows))
for i, im in enumerate(ims): sheet.paste(im, ((i % 2) * 800, (i // 2) * 450))
sheet.save(out)
