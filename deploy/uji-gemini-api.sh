#!/usr/bin/env bash
set -u
RUNS="${1:-3}"
read -rsp "Tempel API key Gemini (tidak tampil di layar): " KEY; echo
[ -n "$KEY" ] || { echo "Kunci kosong"; exit 1; }
python3 -c "import websockets" 2>/dev/null || python3 -m pip install --user -q websockets
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
cat > "$TMP/uji.py" <<'PY'
import asyncio, json, os, sys, time, urllib.request, urllib.error
KEY = os.environ["KEY"]
RUNS = int(sys.argv[1])
TEKS = os.environ.get("MODELS", "gemini-helium gemini-3.8-flash").split()
BASE = "https://generativelanguage.googleapis.com/v1beta"

def sembunyi(s):
    return str(s).replace(KEY, "***")

def panggil(url, body=None):
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body else None,
                                 headers={"x-goog-api-key": KEY, "Content-Type": "application/json"})
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read()), time.time() - t0
    except urllib.error.HTTPError as e:
        try:
            j = json.loads(e.read())
        except Exception:
            j = {}
        return e.code, j, time.time() - t0
    except Exception as e:
        return 0, {"error": {"status": type(e).__name__, "message": sembunyi(e)}}, time.time() - t0

print("== Model terdaftar untuk kunci ini ==")
for m in TEKS + ["gemini-4-live"]:
    code, j, _ = panggil(f"{BASE}/models/{m}")
    print(f"{m}: HTTP {code}" + ("" if code == 200 else f"  {j.get('error', {}).get('status')} {sembunyi(j.get('error', {}).get('message', ''))[:120]}"))

print("\n== Tanya teks (generateContent) ==")
for m in TEKS:
    for i in range(1, RUNS + 1):
        body = {"contents": [{"role": "user", "parts": [{"text": "Jawab satu kata saja: OK"}]}],
                "generationConfig": {"maxOutputTokens": 256, "thinkingConfig": {"thinkingLevel": "low"}}}
        code, j, dt = panggil(f"{BASE}/models/{m}:generateContent", body)
        if code == 200:
            c = (j.get("candidates") or [{}])[0]
            teks = "".join(p.get("text", "") for p in c.get("content", {}).get("parts", [])).strip()
            ket = f"jawab: {teks[:30]!r} | finish: {c.get('finishReason')}"
        else:
            e = j.get("error", {})
            ket = f"{e.get('status')} {sembunyi(e.get('message', ''))[:140]}"
        print(f"{m} #{i}: HTTP {code} {dt:.1f} dtk  {ket}")
        time.sleep(2)

async def live():
    import websockets
    url = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=" + KEY
    t0 = time.time()
    try:
        async with websockets.connect(url, max_size=None, open_timeout=10) as ws:
            await ws.send(json.dumps({"setup": {"model": "models/gemini-4-live",
                                                "generationConfig": {"responseModalities": ["AUDIO"]}}}))
            msg = json.loads(await asyncio.wait_for(ws.recv(), 15))
            if "setupComplete" not in msg:
                print("setup gagal:", sembunyi(msg)[:200]); return
            print(f"setup OK ({time.time() - t0:.1f} dtk)")
            t1 = time.time()
            await ws.send(json.dumps({"clientContent": {"turns": [{"role": "user", "parts": [{"text": "Halo, jawab singkat: tes suara."}]}], "turnComplete": True}}))
            pertama, nbyte = None, 0
            while True:
                m = json.loads(await asyncio.wait_for(ws.recv(), 30))
                sc = m.get("serverContent", {})
                for p in sc.get("modelTurn", {}).get("parts", []):
                    d = p.get("inlineData", {}).get("data")
                    if d:
                        if pertama is None:
                            pertama = time.time() - t1
                        nbyte += len(d) * 3 // 4
                if sc.get("turnComplete"):
                    break
            if pertama is None:
                print("gemini-4-live: tersambung tapi tidak ada suara")
            else:
                print(f"gemini-4-live: suara pertama {pertama:.2f} dtk, panjang suara {nbyte / 48000:.1f} dtk")
    except Exception as e:
        print("gemini-4-live gagal:", type(e).__name__, sembunyi(e)[:200])

print("\n== Suara (Live API) ==")
asyncio.run(live())
PY
KEY="$KEY" MODELS="${MODELS:-gemini-helium gemini-3.8-flash}" python3 "$TMP/uji.py" "$RUNS"
