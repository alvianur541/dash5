#!/usr/bin/env python3
import argparse, getpass, json, os, subprocess, sys, time, urllib.error, urllib.request

SB_PROJECT = "ipoxxshvtkragylisogv"
GCP_PROJECT = os.environ.get("GOOGLE_CLOUD_PROJECT", "project-12c1135d-8b33-4198-a7e")
LOC = os.environ.get("VERTEX_LOCATION", "asia-southeast1")
VERTEX_URL = (
    f"https://{LOC}-aiplatform.googleapis.com/v1/projects/{GCP_PROJECT}/locations/{LOC}/"
    "publishers/google/models/gemini-embedding-001:predict"
)
UA = "dash5-embed"


def sb_token() -> str:
    tok = os.environ.get("SUPABASE_ACCESS_TOKEN", "").strip()
    if not tok:
        tok = getpass.getpass("Token Supabase (sbp_..., tidak ditampilkan): ").strip()
        os.environ["SUPABASE_ACCESS_TOKEN"] = tok
    return tok


def sb_query(sql: str):
    req = urllib.request.Request(
        f"https://api.supabase.com/v1/projects/{SB_PROJECT}/database/query",
        data=json.dumps({"query": sql}).encode(),
        headers={"Authorization": "Bearer " + sb_token(), "Content-Type": "application/json", "User-Agent": UA},
    )
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.load(r)


def gcp_token() -> str:
    return subprocess.check_output(["gcloud", "auth", "print-access-token"]).decode().strip()


def embed_one(text: str, tok: str) -> list[float]:
    body = json.dumps({"instances": [{"content": text, "task_type": "RETRIEVAL_DOCUMENT"}]}).encode()
    req = urllib.request.Request(VERTEX_URL, data=body, headers={"Authorization": f"Bearer {tok}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        d = json.load(r)
    vec = d["predictions"][0]["embeddings"]["values"]
    if len(vec) != 3072:
        raise RuntimeError(f"dimensi {len(vec)}, harus 3072")
    return vec


def doc_text(row: dict) -> str:
    kw = ", ".join(row.get("keywords") or [])
    return f"{row['model']} {row['kategori']}: {row['title']}\n{row.get('caption') or ''}\nKata kunci: {kw}"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", help="Hanya unit ini, mis. ZX65USB-5A")
    ap.add_argument("--batch", type=int, default=20)
    a = ap.parse_args()

    where = "embedding IS NULL"
    if a.model:
        where += " AND model = '" + a.model.replace("'", "''") + "'"
    rows = sb_query(f"SELECT id, model, kategori, title, caption, keywords FROM public.manual_figures WHERE {where} ORDER BY created_at, id;")
    print(f"{len(rows)} gambar belum ber-embedding")
    if not rows:
        return 0

    tok = gcp_token()
    done = 0
    for i in range(0, len(rows), a.batch):
        chunk = rows[i : i + a.batch]
        stmts = []
        for r in chunk:
            for attempt in range(6):
                try:
                    vec = embed_one(doc_text(r), tok)
                    break
                except urllib.error.HTTPError as e:
                    if e.code == 401:
                        tok = gcp_token()
                    elif e.code not in (429, 500, 503) or attempt == 5:
                        raise
                    time.sleep(min(30, 2 ** attempt))
            vstr = "[" + ",".join(f"{x:.6f}" for x in vec) + "]"
            stmts.append(f"UPDATE public.manual_figures SET embedding = '{vstr}'::halfvec(3072) WHERE id = '{r['id']}' AND embedding IS NULL;")
        sb_query("BEGIN;\n" + "\n".join(stmts) + "\nCOMMIT;")
        done += len(chunk)
        print(f"{done}/{len(rows)}")
    left = sb_query(f"SELECT count(*) n FROM public.manual_figures WHERE {where};")
    print("Sisa tanpa embedding:", left[0]["n"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
