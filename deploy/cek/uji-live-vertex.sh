#!/usr/bin/env bash
set -u
PROJECT="${PROJECT:-$(gcloud config get-value project 2>/dev/null)}"
MODELS="${MODELS:-gemini-4-live gemini-3.8-live}"
LOCATIONS="${LOCATIONS:-us-central1 global}"
[ -n "$PROJECT" ] || { echo "Project kosong: gcloud config set project <ID> atau PROJECT=<ID> bash $0"; exit 1; }
TOKEN=$(gcloud auth print-access-token) || exit 1
python3 -c "import websockets" 2>/dev/null || python3 -m pip install --user -q websockets
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
cat > "$TMP/uji.py" <<'PY'
import asyncio, json, os, sys, time, urllib.request, urllib.error
import websockets

PROJECT, TOKEN = os.environ["PROJECT"], os.environ["TOKEN"]
MODELS, LOCATIONS = os.environ["MODELS"].split(), os.environ["LOCATIONS"].split()

def host(loc):
    return "aiplatform.googleapis.com" if loc == "global" else f"{loc}-aiplatform.googleapis.com"

def katalog(model, loc):
    url = f"https://{host(loc)}/v1beta1/publishers/google/models/{model}"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {TOKEN}", "x-goog-user-project": PROJECT})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            j = json.loads(r.read())
            return f"{r.status} ada ({j.get('launchStage', '-')})"
    except urllib.error.HTTPError as e:
        return f"{e.code} tidak ada"
    except Exception as e:
        return f"gagal {type(e).__name__}"

async def sesi(model, loc):
    url = f"wss://{host(loc)}/ws/google.cloud.aiplatform.v1beta1.LlmBidiService/BidiGenerateContent"
    hdr = {"Authorization": f"Bearer {TOKEN}"}
    try:
        ws = await websockets.connect(url, additional_headers=hdr, open_timeout=10, max_size=None)
    except TypeError:
        ws = await websockets.connect(url, extra_headers=hdr, open_timeout=10, max_size=None)
    t0 = time.time()
    async with ws:
        await ws.send(json.dumps({"setup": {
            "model": f"projects/{PROJECT}/locations/{loc}/publishers/google/models/{model}",
            "generationConfig": {"responseModalities": ["AUDIO"]}}}))
        siap = None
        while True:
            try:
                m = json.loads(await asyncio.wait_for(ws.recv(), 20))
            except websockets.ConnectionClosed as e:
                return f"DITOLAK saat setup: {e.code} {(e.reason or '')[:160]}"
            except asyncio.TimeoutError:
                return "TIMEOUT menunggu setup (20 dtk)"
            if "setupComplete" in m:
                siap = time.time() - t0
                break
        t1 = time.time()
        await ws.send(json.dumps({"realtimeInput": {"text": "Halo, jawab satu kalimat singkat: tes suara."}}))
        while True:
            try:
                m = json.loads(await asyncio.wait_for(ws.recv(), 30))
            except websockets.ConnectionClosed as e:
                return f"setup OK {siap:.1f} dtk, lalu ditutup: {e.code} {(e.reason or '')[:160]}"
            except asyncio.TimeoutError:
                return f"setup OK {siap:.1f} dtk, tapi tanpa suara 30 dtk"
            parts = (m.get("serverContent") or {}).get("modelTurn", {}).get("parts", [])
            if any("inlineData" in p for p in parts):
                return f"BISA: setup {siap:.1f} dtk, suara pertama {time.time() - t1:.2f} dtk"

async def main():
    print(f"Project: {PROJECT}")
    for model in MODELS:
        for loc in LOCATIONS:
            try:
                hasil = await sesi(model, loc)
            except Exception as e:
                hasil = f"gagal konek: {type(e).__name__} {str(e)[:160]}"
            print(f"{model:22} {loc:12} katalog={katalog(model, loc):24} sesi={hasil}")

asyncio.run(main())
PY
PROJECT="$PROJECT" TOKEN="$TOKEN" MODELS="$MODELS" LOCATIONS="$LOCATIONS" python3 "$TMP/uji.py"
