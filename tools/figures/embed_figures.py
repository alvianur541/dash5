#!/usr/bin/env python3
"""Backfill gemini-embedding-001 (3072-dim) vectors for public.manual_figures."""
import argparse, json, os, re, subprocess, sys, time, urllib.request
from pathlib import Path

sys.path.insert(0, os.path.expanduser("~/notes/dash5"))
from sbq import PROJECT, token as sb_token  # noqa: E402

GCP_PROJECT = os.environ.get("GOOGLE_CLOUD_PROJECT", "project-12c1135d-8b33-4198-a7e")
VERTEX_URL = (
    "https://us-central1-aiplatform.googleapis.com/v1/"
    f"projects/{GCP_PROJECT}/locations/us-central1/"
    "publishers/google/models/gemini-embedding-001:predict"
)


def sb_query(sql: str):
    req = urllib.request.Request(
        f"https://api.supabase.com/v1/projects/{PROJECT}/database/query",
        data=json.dumps({"query": sql}).encode(),
        headers={"Authorization": "Bearer " + sb_token(), "Content-Type": "application/json", "User-Agent": "aisy"},
    )
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def embed_batch(texts: list[str], tok: str) -> list[list[float]]:
    body = json.dumps({"instances": [{"content": t, "task_type": "RETRIEVAL_DOCUMENT"} for t in texts]}).encode()
    req = urllib.request.Request(VERTEX_URL, data=body, headers={"Authorization": f"Bearer {tok}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        d = json.load(r)
    return [[round(float(v), 6) for v in p["embeddings"]["values"]] for p in d["predictions"]]


def doc_text(row: dict) -> str:
    cap = re.sub(r"Label di gambar:[^.]*\.", "", row.get("caption") or "").strip()
    kw = ", ".join(row.get("keywords") or [])
    pns = ", ".join(row.get("part_numbers") or [])
    parts = [f"{row['model']} {row['kind']}: {row['title']}"]
    if kw:
        parts.append(f"Kata kunci: {kw}")
    if pns:
        parts.append(f"Part no: {pns}")
    if cap:
        parts.append(cap[:500])
    return " | ".join(parts)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--all", action="store_true", help="Re-embed all rows, not only NULL")
    ap.add_argument("--batch", type=int, default=5)
    a = ap.parse_args()

    where = "" if a.all else "WHERE embedding IS NULL"
    rows = sb_query(f"SELECT id, model, kind, title, keywords, part_numbers, caption FROM public.manual_figures {where} ORDER BY page_num, kind, title;")
    print(f"Found {len(rows)} rows to embed")
    if not rows:
        return 0

    tok = subprocess.check_output(["gcloud", "auth", "print-access-token"]).decode().strip()
    done = 0
    for i in range(0, len(rows), a.batch):
        chunk = rows[i : i + a.batch]
        texts = [doc_text(r) for r in chunk]
        for attempt in range(3):
            try:
                vecs = embed_batch(texts, tok)
                break
            except Exception as e:
                if attempt == 2:
                    raise
                time.sleep(2 * (attempt + 1))
                tok = subprocess.check_output(["gcloud", "auth", "print-access-token"]).decode().strip()
        stmts = []
        for r, vec in zip(chunk, vecs):
            vstr = "[" + ",".join(f"{x:.6f}" for x in vec) + "]"
            stmts.append(f"UPDATE public.manual_figures SET embedding = '{vstr}'::vector WHERE id = '{r['id']}';")
        sb_query("BEGIN;\n" + "\n".join(stmts) + "\nCOMMIT;")
        done += len(chunk)
        if done % 25 == 0 or done == len(rows):
            print(f"Embedded {done}/{len(rows)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
