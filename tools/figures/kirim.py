#!/usr/bin/env python3
import argparse
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

PROJECT = os.environ.get("GOOGLE_CLOUD_PROJECT", "project-12c1135d-8b33-4198-a7e")
LOKASI = os.environ.get("VERTEX_LOCATION", "asia-southeast1")
EMBER = os.environ.get("GOOGLE_BUCKET", f"{PROJECT}-figures")
PSQL = os.environ.get("PSQL", "psql")
GCLOUD = shutil.which("gcloud") or "gcloud"
ALAMAT = (
    f"https://{LOKASI}-aiplatform.googleapis.com/v1/projects/{PROJECT}/locations/{LOKASI}"
    "/publishers/google/models/gemini-embedding-001:predict"
)
JALUR_RE = re.compile(r"[a-z0-9-]+/[a-z0-9-]+/[a-z0-9_.-]+\.webp")
KOLOM = [
    "model", "kategori", "doc_name", "page_num", "fig_code", "kind", "title", "caption", "legend", "part_numbers",
    "keywords", "storage_path", "width", "height", "bytes", "focus", "source_rect", "source_hash",
]
BAWAAN = {"caption": "", "part_numbers": [], "keywords": [], "focus": [], "kind": "component"}
SERENTAK = 4


def token() -> str:
    return subprocess.check_output([GCLOUD, "auth", "print-access-token"], text=True).strip()


def embed(teks: str, kunci: str) -> str:
    isi = json.dumps({"instances": [{"content": teks, "task_type": "RETRIEVAL_DOCUMENT"}]}).encode()
    kepala = {"Authorization": f"Bearer {kunci}", "Content-Type": "application/json"}
    for coba in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(ALAMAT, data=isi, headers=kepala), timeout=30) as r:
                nilai = json.load(r)["predictions"][0]["embeddings"]["values"]
            if len(nilai) != 3072:
                raise SystemExit(f"BERHENTI: embedding {len(nilai)} angka, harus 3072")
            return "[" + ",".join(f"{x:.7g}" for x in nilai) + "]"
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 503) or coba == 5:
                raise
            time.sleep(min(30, 2 ** coba))
    raise SystemExit("BERHENTI: embedding gagal")


def embed_semua(daftar: list[str]) -> list[str]:
    hasil: list[str] = []
    for i in range(0, len(daftar), 200):
        kunci = token()
        with ThreadPoolExecutor(SERENTAK) as kolam:
            hasil += kolam.map(lambda t: embed(t, kunci), daftar[i : i + 200])
        print(f"embedding {len(hasil)}/{len(daftar)}", flush=True)
    return hasil


def teks_gambar(f: dict) -> str:
    return f"{f['model']} {f['kategori']}: {f['title']}\n{f['caption']}\nKata kunci: {', '.join(f['keywords'])}"


def psql(naskah: str) -> str:
    r = subprocess.run(
        [PSQL, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-f", "-"], input=naskah, capture_output=True, text=True, encoding="utf-8"
    )
    if r.returncode:
        raise SystemExit(f"BERHENTI, tidak ada yang disimpan: {r.stderr.strip()[:600]}")
    return r.stdout.strip()


def tulis(baris: list[dict], sql: str, coba: bool) -> str:
    with tempfile.TemporaryDirectory() as folder:
        berkas = Path(folder, "isi.jsonl")
        berkas.write_text("".join(json.dumps(b) + "\n" for b in baris), encoding="ascii")
        muat = f"\\copy masuk (d) from '{berkas.as_posix()}' with (format csv, quote e'\\x01', delimiter e'\\x02')"
        awal = "begin;\ncreate temp table masuk (no bigint generated always as identity, d jsonb);\n"
        return psql(f"{awal}{muat}\n{sql}\n{'rollback' if coba else 'commit'};\n")


def baca_gambar(folder: Path) -> list[dict]:
    daftar = next((folder / n for n in ("manifest.json", "figs.json") if (folder / n).is_file()), None)
    if not daftar:
        raise SystemExit(f"BERHENTI: {folder} tidak berisi manifest.json atau figs.json")
    aset = folder / "assets" if (folder / "assets").is_dir() else folder
    hasil = []
    for f in json.loads(daftar.read_text(encoding="utf-8")):
        baris = {k: BAWAAN[k] if f.get(k) is None and k in BAWAAN else f.get(k) for k in KOLOM}
        baris["title"], baris["caption"] = baris["title"][:200], baris["caption"][:4000]
        berkas = aset / f["_file"]
        baris["bytes"] = baris["bytes"] or berkas.stat().st_size
        if not JALUR_RE.fullmatch(baris["storage_path"]):
            raise SystemExit(f"BERHENTI: nama berkas tidak sah: {baris['storage_path']}")
        if berkas.stat().st_size != baris["bytes"] or baris["bytes"] > 1048576:
            raise SystemExit(f"BERHENTI: ukuran berkas tidak cocok atau lebih dari 1 MB: {berkas}")
        hasil.append(baris | {"_berkas": berkas})
    return hasil


def unggah(gambar: list[dict]) -> None:
    with tempfile.TemporaryDirectory() as folder:
        for g in gambar:
            tujuan = Path(folder, g["storage_path"])
            tujuan.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(g["_berkas"], tujuan)
        subprocess.run([GCLOUD, "storage", "rsync", "--recursive", folder, f"gs://{EMBER}", f"--project={PROJECT}"], check=True)


def kirim_gambar(a: argparse.Namespace) -> None:
    gambar = [g for folder in a.folder for g in baca_gambar(folder)]
    if len({g["storage_path"] for g in gambar}) != len(gambar):
        raise SystemExit("BERHENTI: ada nama berkas yang kembar")
    print(f"{len(gambar)} gambar, {sum(g['bytes'] for g in gambar) / 1048576:.1f} MB")
    vektor = embed_semua([teks_gambar(g) for g in gambar])
    if not a.coba:
        unggah(gambar)
    isi = [{k: v for k, v in g.items() if k != "_berkas"} | {"embedding": v} for g, v in zip(gambar, vektor)]
    kolom = ", ".join([*KOLOM, "embedding"])
    ganti = ", ".join(f"{k} = excluded.{k}" for k in [*KOLOM, "embedding"] if k != "storage_path")
    matikan = """
update public.manual_figures g set enabled = false, updated_at = now()
where g.enabled and exists (select 1 from masuk where d->>'model' = g.model and d->>'kategori' = g.kategori and d->>'doc_name' = g.doc_name)
  and not exists (select 1 from masuk where d->>'storage_path' = g.storage_path);""" if a.gantikan else ""
    print(tulis(isi, f"""
with simpan as (
  insert into public.manual_figures ({kolom})
  select {', '.join('r.' + k for k in [*KOLOM, 'embedding'])} from masuk, jsonb_populate_record(null::public.manual_figures, d) r order by no
  on conflict (storage_path) do update set {ganti}, enabled = true, updated_at = now()
  returning xmax = 0 as baru)
select 'baru ' || count(*) filter (where baru) || ', diperbarui ' || count(*) filter (where not baru) from simpan;{matikan}""", a.coba))


def kirim_teks(a: argparse.Namespace) -> None:
    potongan = json.loads(a.berkas.read_text(encoding="utf-8"))
    if any(not str(p.get(k) or "").strip() for p in potongan for k in ("content", "model", "kategori")):
        raise SystemExit("BERHENTI: setiap potongan wajib berisi content, model, dan kategori")
    print(f"{len(potongan)} potongan teks")
    vektor = embed_semua([p["content"] for p in potongan])
    isi = [
        {"content": p["content"], "metadata": {"Model": p["model"], "Kategori": p["kategori"]}, "embedding": v}
        for p, v in zip(potongan, vektor)
    ]
    print(tulis(isi, """
with simpan as (
  insert into public.documents (content, metadata, embedding)
  select r.content, r.metadata, r.embedding from masuk, jsonb_populate_record(null::public.documents, d) r
  where not exists (select 1 from public.documents x where x.metadata @> r.metadata and x.content = r.content)
  order by no returning id)
select 'tersimpan ' || count(*) || ', id ' || coalesce(min(id) || ' sampai ' || max(id), '-') from simpan;""", a.coba))


def main() -> None:
    ap = argparse.ArgumentParser(description="Kirim gambar dan teks manual ke database Google. Jalankan lewat database/sambung.sh.")
    sub = ap.add_subparsers(required=True)
    g = sub.add_parser("gambar")
    g.add_argument("folder", type=Path, nargs="+")
    g.add_argument("--gantikan", action="store_true", help="nonaktifkan gambar lama dari dokumen yang sama")
    g.set_defaults(kerja=kirim_gambar)
    t = sub.add_parser("teks")
    t.add_argument("berkas", type=Path)
    t.set_defaults(kerja=kirim_teks)
    for p in (g, t):
        p.add_argument("--coba", action="store_true", help="jalankan semua pemeriksaan tanpa menyimpan")
    a = ap.parse_args()
    a.kerja(a)


if __name__ == "__main__":
    main()
