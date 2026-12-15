"""Brochure ZX138MF-5G Indonesia (KS-EN395HMAP-ID) -> curated photo crops + page sheets."""
import json, hashlib, io, os, re
import pymupdf
from PIL import Image

PDF, OUT = 'src/bro.pdf', 'out/bro'
os.makedirs(OUT, exist_ok=True)
DOC = 'Brosur ZAXIS 138MF Forester ZX138MF-5G Indonesia (KS-EN395HMAP-ID)'
SLUG = 'brochure-ks-en395hmap-id'
BASEKW = ['brosur', 'brochure', 'foto', 'photo', 'zx138mf-5g', 'zaxis 138mf', 'forester', 'forestry', 'kehutanan', 'fitur', 'keunggulan', 'foto unit']

PHOTOS = [
    (1, [0, 241, 595, 669], 'Foto: ZX138MF-5G Forester dengan fix grapple di tumpukan kayu — foto sampul brosur',
     'Foto sampul brosur KS-EN395HMAP-ID hal. 1. ZAXIS 138MF Forestry Excavator (Indonesia). Model ZX138MF-5G, engine rated power 67 kW (90 HP), operating weight 15.200-15.800 kg, bucket backhoe (ISO heaped) 0,45-0,50 m3.',
     ['foto sampul', 'grapple', 'fix grapple', 'tumpukan kayu', 'log', 'penampakan', 'bentuk unit']),
    (1, [25, 674, 185, 800], 'Foto: ZX138MF-5G tampak samping dengan fix grapple (foto studio)',
     'Foto brosur hal. 1. Hydraulic Excavator ZX138MF-5G: 67 kW (90 HP), 15.200-15.800 kg, bucket 0,45-0,50 m3.',
     ['tampak samping', 'grapple', 'bentuk unit', 'penampakan']),
    (2, [290, 135, 1182, 575], 'Foto: ZX138MF-5G Forester dengan keterangan fitur forestry (arm 3,01 m, boom diperkuat, cab guard, body guard, skidding bar, side bumper, undercarriage diperkuat, fix grapple)',
     'Brosur hal. 2-3 "The Forester ZX138MF-5G — Built for Harsh Forestry Work". Fitur: 3.01 m reinforced arm for forestry; reinforced forestry boom; exclusive cab guards (optional); exclusive body guards (optional); durable reliable engine; skidding bar (optional); side bumper; exclusive reinforced undercarriage (idler bracket, upper roller, 4 track guard, track links); robust fix grapple (optional); 960 mm single high grouser shoes (optional).',
     ['fitur forestry', 'cab guard', 'body guard', 'skidding bar', 'side bumper', 'undercarriage diperkuat', 'arm 3.01 m', 'boom forestry', 'track shoe 960 mm', 'grouser', 'fix grapple', 'tampak samping']),
    (2, [18, 634, 282, 803], 'Foto: jangkauan kerja maksimum ZX138MF-5G dengan fix grapple 8.810 mm (Long Reach Front)',
     'Brosur hal. 2, Performance — Long Reach Front: max. working reach (with fix grapple) 8 810 mm.',
     ['jangkauan', 'working reach', 'long reach', 'jangkauan maksimum', 'grapple']),
    (2, [314, 632, 556, 800], 'Foto: engine ZX138MF-5G (Isuzu, non-common rail) — Durable Non-Common Rail Type Engine',
     'Brosur hal. 2, Durable Non-Common Rail Type Engine: ZX138MF-5G comes with an impressive, durable non-common rail type engine which is inherited from previous models, and recognized for it. Engine Isuzu CC-4BG1T, 67 kW (90 HP).',
     ['engine', 'mesin', 'isuzu', '4bg1', 'non common rail', 'ruang mesin']),
    (2, [955, 668, 1145, 792], 'Foto: undercarriage forestry ZX138MF-5G — lebar shoe 960 mm, track gauge 2.040 mm, triple grouser tersedia',
     'Brosur hal. 3, Robust Forestry Undercarriage: rugged, enough to move about in woods and deliver plenty of traction force; low ground pressure; high and wide undercarriage, ample ground clearance (575 mm) and wide track gauge (2 040 mm) reduce striking against obstacles such as stubs and stumps. Wider shoe width 960 mm. Triple grouser shoe is available.',
     ['undercarriage', 'track shoe', 'ground clearance', 'track gauge', 'lebar shoe', 'kaki', 'rantai']),
    (3, [84, 50, 552, 340], 'Foto: ZX138MF-5G tampak samping kanan dengan bucket (Durability)',
     'Brosur hal. 4, Durability: Durability is demonstrated via several important features.',
     ['tampak samping', 'bucket', 'durability', 'ketahanan', 'bentuk unit']),
    (3, [34, 468, 207, 602], 'Gambar: Strengthened Front — boom & arm forestry dengan plat tebal dan bulkhead tambahan',
     'Brosur hal. 4, Strengthened Front: Each part of the front is strengthened according to the operation survey results. The forestry boom is strengthened with thicker plates than a standard boom and by additional welding. Furthermore the reinforced arm is also strengthened with thickened plates and build-up welding. (Reinforced thick steel plates, added bulkheads, previous bending type vs new welding type).',
     ['boom', 'arm', 'diperkuat', 'plat tebal', 'bulkhead', 'pengelasan', 'front attachment']),
    (3, [330, 505, 612, 606], 'Gambar: Strengthened Upperstructure Frame — D-section frame skirt & boom foot bushing (area proyeksi +43%)',
     'Brosur hal. 4, Strengthened Upperstructure Frame: A D-section skirt is implemented with durable frame to increase rigidity against damage by obstacles, and with the projection aspect ratio enlarged by 43%, the frame strength is improved. Boom foot bushing installed in the brackets at the boom foot (frame side) for improving on durability. *% comparison vs conventional ZX138MF.',
     ['frame', 'rangka', 'd-section', 'frame skirt', 'boom foot bushing', 'upperstructure']),
    (3, [34, 690, 302, 803], 'Foto: Reinforced Track Under Cover — plat lebih tebal dengan rib dan baut guard',
     'Brosur hal. 4, Reinforced Track Under Cover: Strengthened and increased plate thickness of track under cover are additionally reinforced by bars and bolt guards to protect the hydraulic equipment as well as to drastically reduce deformation by external force.',
     ['under cover', 'track under cover', 'pelindung bawah', 'plat tebal', 'bolt guard']),
    (3, [312, 690, 548, 803], 'Foto: Strengthened Travel Motor Cover — penutup motor travel dengan rib reinforcement',
     'Brosur hal. 4, Strengthened Travel Motor Cover: Strengthened travel motor cover which offers increased protection to the machine. The travel motor cover is made from a combination of overlap type cover, plates of increased thickness, and thicker rib reinforcement bars.',
     ['travel motor', 'motor travel', 'cover', 'penutup', 'pelindung']),
    (3, [630, 222, 872, 320], 'Foto: Improved Heat Balance — fan engine & suction area (bukaan 15% lebih besar)',
     'Brosur hal. 5, Maintenance — Improved Heat Balance: In-built high speed engine fan with improved fan pulley ratio remarkably increases airflow volume. Enhancements in engine cover design includes a 15% larger opening space in the side cover allowing better airflow and suction, resulting in a greatly improved cooling performance.',
     ['pendinginan', 'cooling', 'fan', 'kipas', 'radiator', 'overheat', 'suction area', 'perawatan']),
    (3, [630, 403, 872, 555], 'Foto: Sustainable Dust-Proof Performance — seal sponge EPDM pintu samping',
     'Brosur hal. 5, Sustainable Dust-Proof Performance: Robust EPDM sponge is chosen as door cover sealing material. Having excellent antiweathering ability, over a protracted period of time, reducing the clogging of oil cooler and radiator.',
     ['debu', 'dust proof', 'seal pintu', 'epdm', 'radiator', 'oil cooler', 'perawatan']),
    (3, [903, 290, 1152, 557], 'Foto: Forestry Cab Guard & Body Guards (opsional) — pintu dan engine cover dengan net',
     'Brosur hal. 5, Exclusive Guards for Forestry Cab and Body: Forestry Cab Guard (Optional) — cab protected with a cab guard at front, top and rear for surrounding obstacles; guard at the top can be opened for emergency evacuation. Body Guards (Optional) — body protected with body guards on the top and both sides; top guard serves to protect the engine; side body guards protect the radiator and hydraulic pumps. Dust Prevention Nets — engine and radiator compartments provided with dust-prevention nets to keep clean inside, reducing the entry of airborne debris and dust.',
     ['cab guard', 'body guard', 'pelindung kabin', 'net', 'jaring debu', 'engine cover', 'opsional']),
    (3, [628, 680, 1152, 812], 'Foto: Crank Type Skidding Bar (opsional) — skidding bar dalam operasi logging',
     'Brosur hal. 5, Crank Type Skidding Bar (Optional): A significant improvement in design maintains high minimum ground clearance height, bringing about a substantial reduction of interference from stumps and large rocks. Improved durability with a 60% increase in towing hook, while employing mount only pins instead of the conventional pins and bolts facilitate greater ease of attaching and removal of the Skidding Bar.',
     ['skidding bar', 'logging', 'menarik kayu', 'towing hook', 'opsional']),
    (4, [612, 88, 1160, 332], 'Gambar: dimensi ZX138MF-5G (Dimensions) — panjang, lebar, tinggi, ground clearance',
     'Brosur hal. 7, Dimensions ZX138MF-5G (mm): A distance between tumblers 2 990; B undercarriage length 3 790; C counterweight clearance 1 070; D rear-end swing radius 2 190; D\' rear-end length 2 190; E overall width of upperstructure 2 620; F overall height of cab 3 020; G min. ground clearance 575; H track gauge 2 040; I track shoe width G 800 / SHG 960; J undercarriage width 2 840 / 3 000; K overall width 2 840 / 3 000; L track height with triple grouser shoes 940; M overall length with 3.01 m arm (fix grapple) 7 670, (0.50 m3 bucket) 7 690; N overall height of boom (fix grapple) 3 260, (bucket) 3 180.',
     ['dimensi', 'ukuran', 'panjang', 'lebar', 'tinggi', 'ground clearance', 'spesifikasi', 'dimensions']),
    (4, [612, 345, 1160, 700], 'Gambar: Working Ranges ZX138MF-5G — fix grapple dan backhoe bucket (jangkauan, kedalaman gali, tinggi)',
     'Brosur hal. 7, Working Ranges. Fix grapple (3.01 m arm): A max. working reach 8 810; B max. working depth 5 840; C max. working height 9 250 mm. Backhoe bucket (3.01 m arm, 0.50 m3): A max. digging reach 8 770; A\' at ground 8 610; B max. digging depth 5 800; C max. cutting height 9 160; D max. dumping height 6 740; E min. swing radius 2 620 mm.',
     ['working range', 'jangkauan', 'kedalaman gali', 'digging depth', 'tinggi buang', 'dumping height', 'spesifikasi']),
]
SHEETS = [
    (1, [0, 0, 595.3, 841.9], 'Halaman brosur: sampul ZAXIS 138MF Indonesia — Forestry Excavator', 'Sampul brosur: ZAXIS-5G series Forestry Excavator, ZAXIS 138MF Indonesia, Forester. Model code ZX138MF-5G, 67 kW (90 HP), 15.200-15.800 kg, bucket 0,45-0,50 m3.'),
    (2, [0, 0, 595.3, 841.9], 'Halaman brosur: The Forester ZX138MF-5G — Built for Harsh Forestry Work [kiri]', 'Brosur hal. 2: pengenalan ZX138MF-5G (penerus ZX138MF), For Indonesia, By HITACHI, Performance: Long Reach Front 8 810 mm, Durable Non-Common Rail Type Engine.'),
    (2, [595.3, 0, 1190.6, 841.9], 'Halaman brosur: fitur forestry, hemat BBM 21%/8%, HIOS III, undercarriage forestry [kanan]', 'Brosur hal. 3: Up To 21% In Fuel Consumption Savings (ECO mode 21%, PWR mode 8%, productivity +4%), Swift Front Movements with HIOS III Hydraulics (rapid arm roll-in speed +20%), Robust Forestry Undercarriage (960 mm shoe, 2 040 mm gauge, 575 mm ground clearance).'),
    (3, [0, 0, 595.3, 841.9], 'Halaman brosur: Durability — front, upperstructure frame, track under cover, travel motor cover [kiri]', 'Brosur hal. 4: Durability — Strengthened Front, Strengthened Upperstructure Frame (D-section frame skirt, +43%), Reinforced Track Under Cover, Strengthened Travel Motor Cover.'),
    (3, [595.3, 0, 1190.6, 841.9], 'Halaman brosur: Maintenance & Exclusive Guards — heat balance, dust-proof, cab/body guard, skidding bar [kanan]', 'Brosur hal. 5: Maintenance — Improved Heat Balance (+15% opening), Sustainable Dust-Proof Performance (EPDM); Exclusive Guards — Forestry Cab Guard, Body Guards, Dust Prevention Nets; Crank Type Skidding Bar (+60% towing hook).'),
    (4, [0, 0, 595.3, 841.9], 'Halaman brosur: Specifications — engine, sistem hidrolik, upperstructure, undercarriage, kapasitas refill, berat [kiri]', 'Brosur hal. 6 Specifications: Engine Isuzu CC-4BG1T 4 silinder turbo, 67 kW (90 HP)/2 150 min-1, torsi maks 347 N.m/1 600 min-1, displacement 4,329 L, bore x stroke 105 x 125 mm, baterai 2 x 12 V/55 Ah. Main pumps 2 variable displacement axial piston, max oil flow 2 x 116 L/min; pilot pump 1 gear 36,1 L/min. Relief: implement 34,3 MPa, swing 32,3 MPa, travel 34,3 MPa, pilot 4,0 MPa, power boost 36,3 MPa. Swing speed 13,7 min-1, swing torque 34,0 kNm. Travel speed high 0-4,4 km/h, low 0-2,5 km/h, max traction 130 kN, gradeability 70%. Service refill: fuel tank 280 L, engine coolant 19 L, engine oil 15,8 L, swing device 3,2 L, travel device 4,0 L (each side), hydraulic system 170 L, hydraulic oil tank 70 L. Operating weight (boom 4,60 m, arm 3,01 m, bucket 0,45 m3, counterweight 2 400 kg): triple grouser 800 mm 15 200 kg (28 kPa), single high grouser 960 mm 15 800 kg (25 kPa); dengan bucket 0,50 m3: 15 300 / 15 800 kg. Basic machine weight 12 300 kg (800 mm) / 12 900 kg (960 mm). Digging force bucket ISO 104 kN, arm crowd ISO 61 kN. Silinder: boom 2x bore 105/rod 70 mm, arm 115/80 mm, bucket 100/70 mm.'),
    (4, [595.3, 0, 1190.6, 841.9], 'Halaman brosur: Dimensions & Working Ranges [kanan]', 'Brosur hal. 7: Dimensions dan Working Ranges ZX138MF-5G (fix grapple & backhoe bucket 0,50 m3).'),
    (5, [0, 0, 595.3, 841.9], 'Halaman brosur: Lifting Capacities (tanpa bucket) & Equipment standar/opsional', 'Brosur hal. 8: Lifting capacities ZX138MF-5G (boom 4,60 m, arm 3,01 m, tanpa bucket, shoe 800 mm) dan daftar equipment standar/opsional (engine, hydraulic, cab, monitor, lights, upper structure, undercarriage, front attachments, miscellaneous).'),
]


def render(page, rect, maxw):
    clip = pymupdf.Rect(rect) & page.rect
    zoom = min(3.0, maxw / clip.width)
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip, alpha=False)
    img = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
    buf = io.BytesIO(); img.save(buf, 'WEBP', quality=82, method=6)
    return img, buf.getvalue(), clip


def slugify(s, n=50):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:n].strip('-')


doc = pymupdf.open(PDF)
figs = []
for kind, items in (('photo', PHOTOS), ('sheet', SHEETS)):
    for it in items:
        pg, rect, title, cap = it[:4]
        kw = BASEKW + (it[4] if len(it) > 4 else ['halaman brosur', 'spesifikasi'])
        img, data, clip = render(doc[pg - 1], rect, 1400 if kind == 'photo' else 1300)
        h = hashlib.sha256(data).hexdigest()
        fn = f'p{pg:04d}_{h[:8]}.webp'
        open(os.path.join(OUT, fn), 'wb').write(data)
        figs.append(dict(model='ZX138MF-5G', kategori='BROCHURE', doc_name=DOC, page_num=pg, fig_code=None, kind=kind,
                         title=title, caption=cap, legend=None, keywords=list(dict.fromkeys(kw)), part_numbers=[],
                         width=img.width, height=img.height, bytes=len(data), source_rect=[round(v, 1) for v in clip],
                         source_hash=h, _file=fn,
                         storage_path=f'zx138mf-5g/{SLUG}/p{pg:04d}_{slugify(title)}_{h[:8]}.webp'))
json.dump(figs, open(os.path.join(OUT, 'figs.json'), 'w'), ensure_ascii=False, indent=1)
print(len(figs), round(sum(f['bytes'] for f in figs) / 1e6, 2), 'MB')
