"""Alias komponen → kata kunci Indonesia/Inggris untuk indeks manual_figures.

Dipakai saat ingest (offline). Deterministik: tidak ada LLM. Kunci adalah token
yang dicari di label gambar (huruf besar, dinormalisasi tanpa '_' '/' '-').
"""

ALIASES: dict[str, list[str]] = {
    # Kelistrikan — suplai daya & start
    "KEY SW": ["kunci kontak", "key switch", "kontak"],
    "KEY SWITCH": ["kunci kontak", "key switch", "kontak"],
    "BATTERY RELAY": ["relay baterai", "battery relay", "relay aki"],
    "BATTERY": ["baterai", "aki", "battery"],
    "FUSE BOX": ["kotak sekring", "fuse box", "sekring", "fuse"],
    "OPT FUSE": ["sekring opsi", "fuse option"],
    "F L 45A": ["fusible link", "sekring utama 45A"],
    "F L 65A": ["fusible link", "sekring utama 65A"],
    "STARTER RELAY": ["relay starter", "starter relay"],
    "STARTER CUT": ["relay starter cut", "starter cut"],
    "RELAY": ["relay"],
    "STARTER": ["motor starter", "starter", "dinamo starter"],
    "ALTERNATOR": ["alternator", "dinamo ampere", "pengisian", "charging"],
    "GLOW RELAY": ["relay glow plug", "relay pemanas", "preheat"],
    "GLOW PLUG RELAY": ["relay glow plug", "relay pemanas", "preheat"],
    "GLOW PLUG": ["glow plug", "busi pemanas", "preheat"],
    "LOAD DUMP": ["load dump relay", "relay load dump"],
    "SEC RELAY": ["relay security", "immobilizer"],
    # Controller
    "MC": ["main controller", "controller utama", "MC"],
    "MONITOR CONTROLLER": ["monitor controller", "monitor", "layar monitor"],
    "MONITOR": ["monitor", "layar monitor"],
    "WIPER LIGHT CONTROLLER": ["wiper light controller", "controller wiper lampu"],
    "ECF": ["ECF", "engine controller", "ECU engine", "ECM"],
    "SW BOX": ["switch box", "panel tombol", "SW box"],
    "CONTROL ECU": ["ECU"],
    "EC DIAL": ["engine control dial", "dial gas", "throttle dial", "dial rpm"],
    "EC MOTOR": ["EC motor", "motor gas", "governor motor"],
    "EC ANGLE": ["EC angle sensor", "sensor sudut governor"],
    "STEPPING MOTOR": ["stepping motor", "motor governor"],
    "POWER DIG SW": ["power digging switch", "tombol power dig"],
    # Sensor & switch engine
    "ENG OIL PRESSURE SW": ["switch tekanan oli engine", "oil pressure switch"],
    "WATER TEMP SW": ["switch suhu air", "water temperature switch"],
    "WATER TEMP S": ["sensor suhu air", "water temperature sensor", "sensor coolant"],
    "OVERHEAT SW": ["switch overheat", "sensor overheat"],
    "AIR FILTER SW": ["switch air filter", "restriction switch", "filter udara"],
    "HYDRAULIC OIL FILTER SW": ["switch filter oli hidrolik"],
    "FUEL METER": ["sensor level solar", "fuel level", "fuel meter"],
    "FUEL FEED M": ["pompa solar", "fuel feed pump", "pompa bahan bakar"],
    "ENG STOP SW": ["switch stop engine", "engine stop switch", "emergency stop"],
    "OIL TEMP S": ["sensor suhu oli hidrolik", "oil temperature sensor"],
    "HIGH PRESS S": ["sensor tekanan tinggi", "pressure sensor pompa", "delivery pressure"],
    "LOW PRESS S": ["sensor tekanan rendah", "pressure sensor pilot", "control pressure"],
    "PRESSURE SW": ["pressure switch", "switch tekanan"],
    # Hidrolik elektrik
    "PILOT SHUT OFF": ["pilot shut-off", "gate lock", "lock lever", "tuas pengaman", "solenoid pilot"],
    "PILOT SHUT OFF SW": ["switch gate lock", "switch lock lever", "pilot shut-off switch"],
    "PILOT SHUT OFF VALVE": ["solenoid pilot shut-off", "solenoid gate lock"],
    "PILOT SHUT OFF SOL": ["solenoid pilot shut-off", "solenoid gate lock"],
    "LEARNING SW": ["learning switch"],
    # Aksesori
    "WIPER": ["wiper"],
    "WIPER MOTER": ["motor wiper", "wiper motor"],
    "WIPER MOTOR": ["motor wiper", "wiper motor"],
    "WASHER": ["washer", "pompa air wiper"],
    "HORN": ["klakson", "horn"],
    "HORN SW": ["tombol klakson", "horn switch"],
    "SEC HORN": ["klakson security", "buzzer security"],
    "WORK LIGHT": ["lampu kerja", "work light", "lampu sorot"],
    "BOOM LIGHT": ["lampu boom", "boom light"],
    "LIGHT1": ["relay lampu"],
    "LIGHT2": ["relay lampu"],
    "LIGHTER": ["pemantik rokok", "cigarette lighter"],
    "RADIO": ["radio", "audio"],
    "SPEAKER": ["speaker"],
    "A C": ["AC", "air conditioner", "pendingin kabin"],
    "AIR COMPRESSOR": ["kompresor AC", "compressor"],
    "TRAVEL ALARM": ["alarm travel", "buzzer travel"],
    "SWING ALARM": ["alarm swing"],
    "CAMERA": ["kamera belakang", "rear camera", "rearview"],
    "SATELLITE": ["satelit", "ConSite", "telematik"],
    "SATELLITE TERMINAL": ["terminal satelit", "ConSite", "telematik"],
    "GPS ANT": ["antena GPS"],
    "SAT ANT": ["antena satelit"],
    "GSM": ["GSM", "modem", "ConSite", "telematik"],
    "DIODE": ["dioda"],
    "CAB EARTH": ["ground kabin", "massa", "earth"],
    "GND LINE DETAIL1": ["ground", "massa", "earth", "ground line", "jalur ground"],
    "OPEN AIR S": ["open air sensor", "sensor udara luar", "suhu udara luar", "ambient temperature sensor"],
    "CAN": ["can bus", "j1939", "komunikasi can"],
    "QOS": ["quick on start", "preheat", "glow plug"],
    "ROOM LAMP": ["lampu kabin", "room lamp", "interior light"],
    "MAIN GND": ["ground utama", "massa"],
    # Hidrolik
    "BOOM CYL": ["silinder boom", "boom cylinder"],
    "ARM CYL": ["silinder arm", "arm cylinder", "stick"],
    "BKT CYL": ["silinder bucket", "bucket cylinder"],
    "SW MO": ["motor swing", "swing motor"],
    "TR MO": ["motor travel", "travel motor", "final drive"],
    "PUMP": ["pompa hidrolik", "main pump", "pompa utama"],
    "PUMP PQ": ["regulator pompa", "pump PQ", "pump control"],
    "PUMP FL": ["pump flow", "regulator pompa"],
    "VALVE SHUTTLE": ["shuttle valve", "valve shuttle"],
    "SOLENOID VALVE": ["solenoid valve", "solenoid valve unit"],
    "PRIM BOOM": ["spool boom", "control valve boom"],
    "SEC BOOM": ["spool boom 2", "control valve boom"],
    "PRIM ARM": ["spool arm", "control valve arm"],
    "SEC ARM": ["spool arm 2", "control valve arm"],
    "BUCKET": ["spool bucket", "bucket"],
    "SWING": ["swing", "spool swing"],
    "TRAVEL": ["travel", "spool travel"],
    "PROPEL": ["pilot valve travel", "pedal travel"],
    "DIG REG": ["solenoid digging regenerative", "dig regen"],
    "ARM REG": ["solenoid arm regenerative", "arm regen"],
    "RELIEF PRES": ["power boost", "relief pressure", "solenoid relief"],
    "AUX": ["auxiliary", "attachment"],
    "ATT CYL": ["silinder attachment", "breaker"],
    "THREE WAY VALVE": ["three way valve", "katup 3 arah"],
    "ATT FLOW CONT": ["attachment flow control", "flow control breaker"],
    "2ND BREAKER RELIEF": ["relief breaker"],
    # Harness
    "CAB HARNESS": ["harness kabin", "cab harness", "wiring kabin"],
    "ENGINE HARNESS": ["harness engine", "engine harness", "wiring engine"],
    "MONITOR HARNESS": ["harness monitor"],
    "KEY SWITCH HARNESS": ["harness kunci kontak"],
    "CONNECTOR": ["konektor", "connector", "pin konektor", "pinout"],
    "HYDRAULIC CIRCUIT DIAGRAM": ["skematik hidrolik", "diagram hidrolik", "rangkaian hidrolik"],
    "ELECTRICAL CIRCUIT DIAGRAM": ["skematik kelistrikan", "wiring diagram", "diagram listrik", "rangkaian listrik"],
}


def norm(s: str) -> str:
    out = []
    for ch in s.upper():
        out.append(ch if ch.isalnum() else " ")
    return " ".join("".join(out).split())


_NORM_KEYS = sorted(((norm(k), v) for k, v in ALIASES.items()), key=lambda kv: -len(kv[0]))


def aliases_for(*labels: str) -> list[str]:
    """Kata kunci untuk label-label komponen (kecocokan token utuh, kunci terpanjang dulu)."""
    found: list[str] = []
    for label in labels:
        n = f" {norm(label)} "
        for key, words in _NORM_KEYS:
            if f" {key} " in n:
                for w in words:
                    if w not in found:
                        found.append(w)
    return found
