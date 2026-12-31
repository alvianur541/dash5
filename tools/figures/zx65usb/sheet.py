import json, random, sys
from PIL import Image
d, n, seed, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
F = json.load(open(f'{d}/figs.json')); random.seed(seed); S = random.sample(F, min(n, len(F)))
W = 6; rows = (len(S) + W - 1) // W
c = Image.new('RGB', (W * 305, rows * 265), 'white')
for k, f in enumerate(S):
    im = Image.open(f"{d}/{f['_file']}").convert('RGB'); im.thumbnail((300, 260)); c.paste(im, ((k % W) * 305, (k // W) * 265))
c.save(out)
for f in S: print(f['page_num'], f.get('fig_code'), '|', f['title'][:80])
