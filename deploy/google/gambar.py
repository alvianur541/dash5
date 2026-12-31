import concurrent.futures
import json
import os
import pathlib
import sys
import time
import urllib.parse
import urllib.request

daftar, tujuan = sys.argv[1], pathlib.Path(sys.argv[2])
alamat, kunci = os.environ["SUPA_ALAMAT"], os.environ["SUPA_KUNCI"]


def minta(jalur, token=None, isi=None):
    kepala = {"apikey": kunci, "Content-Type": "application/json", "User-Agent": "salin-gambar"}
    if token:
        kepala["Authorization"] = f"Bearer {token}"
    data = json.dumps(isi).encode() if isi is not None else None
    with urllib.request.urlopen(urllib.request.Request(alamat + jalur, data=data, headers=kepala), timeout=60) as r:
        return r.read()


def masuk():
    akun, sandi = os.environ["APP_AKUN"].strip(), os.environ["APP_SANDI"]
    if "@" not in akun:
        akun = json.loads(minta("/rest/v1/rpc/resolve_auth_email", isi={"p_nik": akun})) or akun
    return json.loads(minta("/auth/v1/token?grant_type=password", isi={"email": akun, "password": sandi}))["access_token"]


def ambil(baris):
    nama, ukuran = baris
    berkas = tujuan / nama
    if berkas.is_file() and berkas.stat().st_size == ukuran:
        return 0
    berkas.parent.mkdir(parents=True, exist_ok=True)
    for percobaan in range(4):
        try:
            isi = minta("/storage/v1/object/authenticated/manual-figures/" + urllib.parse.quote(nama), token)
            if len(isi) != ukuran:
                raise ValueError("ukuran beda")
            berkas.write_bytes(isi)
            return 1
        except Exception as galat:
            if percobaan == 3:
                print("GAGAL", nama, galat, file=sys.stderr)
                return -1
            time.sleep(2 ** percobaan)


semua = []
for baris in pathlib.Path(daftar).read_text().splitlines():
    nama, ukuran = baris.rsplit("|", 1)
    if ".." in nama or nama.startswith("/"):
        sys.exit(f"nama berkas tidak wajar: {nama}")
    semua.append((nama, int(ukuran)))
token = masuk()
baru = gagal = 0
with concurrent.futures.ThreadPoolExecutor(12) as kolam:
    for urut, hasil in enumerate(kolam.map(ambil, semua), 1):
        baru += hasil == 1
        gagal += hasil == -1
        if urut % 2000 == 0:
            print(f"{urut}/{len(semua)}", flush=True)
print(f"Gambar: {len(semua)} terdaftar, {baru} baru diambil, {gagal} gagal")
sys.exit(1 if gagal else 0)
