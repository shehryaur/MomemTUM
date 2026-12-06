"""Upload the picked drone splats to Cesium ion as Gaussian-splat 3D Tiles assets.

Token: read from $CESIUM_ION_TOKEN or ~/.cesium_ion_token (scopes assets:read, assets:write). Never printed.
Run:   uv run --with requests --with boto3 python splat/ion_upload.py [shotNN ...]
Writes splat/ion_assets.json: {shot: {id, name, status}}. Re-running skips shots already uploaded.
ion's REST form for splats: type 3DTILES, sourceType POINT_CLOUD, gaussianSplats true (Cesium team, community.cesium.com/t/42003).
"""
import json, os, sys, time
from pathlib import Path

import boto3, requests

API = "https://api.cesium.com/v1"
ROOT = Path(__file__).resolve().parent
WEB = Path.home() / "code/MomemTUM-assets/splats/web"
INDEX = ROOT.parent / "twin/public/splats/index.json"
OUT = ROOT / "ion_assets.json"


def token():
    t = os.environ.get("CESIUM_ION_TOKEN") or (Path.home() / ".cesium_ion_token").read_text().strip()
    if not t:
        sys.exit("no ion token: set CESIUM_ION_TOKEN or write ~/.cesium_ion_token")
    return t


def spots():
    data = json.loads(INDEX.read_text())
    items = data["spots"] if isinstance(data, dict) else data
    return {s["id"]: s for s in items}


def upload(shot, spot, auth):
    src = WEB / f"{shot}.spz"
    body = {
        "name": f"Valparaíso – {spot.get('title', shot)} ({shot})",
        "description": "Drone Gaussian splat (nerfstudio splatfacto-big), MomenTUM 'Utopia vs the Earth'. Location is approximate (assumption).",
        "type": "3DTILES",
        "options": {"sourceType": "POINT_CLOUD", "gaussianSplats": True},
    }
    r = requests.post(f"{API}/assets", json=body, headers=auth, timeout=60)
    r.raise_for_status()
    res = r.json()
    loc = res["uploadLocation"]
    s3 = boto3.client("s3", region_name="us-east-1", endpoint_url=loc.get("endpoint"),
                      aws_access_key_id=loc["accessKey"], aws_secret_access_key=loc["secretAccessKey"],
                      aws_session_token=loc["sessionToken"])
    s3.upload_file(str(src), loc["bucket"], f"{loc['prefix']}{src.name}")
    done = res["onComplete"]
    requests.request(done["method"], done["url"], json=done["fields"], headers=auth, timeout=60).raise_for_status()
    return res["assetMetadata"]["id"], body["name"]


def main():
    auth = {"Authorization": f"Bearer {token()}"}
    table = spots()
    want = sys.argv[1:] or list(table)
    out = json.loads(OUT.read_text()) if OUT.exists() else {}
    for shot in want:
        if shot in out:
            continue
        aid, name = upload(shot, table[shot], auth)
        out[shot] = {"id": aid, "name": name, "status": "UPLOADED"}
        OUT.write_text(json.dumps(out, indent=2, ensure_ascii=False))
        print(shot, aid, flush=True)
    # wait for tiling
    for _ in range(90):
        pending = 0
        for shot, a in out.items():
            if a["status"] in ("COMPLETE", "DATA_ERROR", "ERROR"):
                continue
            m = requests.get(f"{API}/assets/{a['id']}", headers=auth, timeout=30).json()
            a["status"] = m["status"]
            pending += m["status"] not in ("COMPLETE", "DATA_ERROR", "ERROR")
        OUT.write_text(json.dumps(out, indent=2, ensure_ascii=False))
        if not pending:
            break
        time.sleep(20)
    for shot, a in out.items():
        print(shot, a["id"], a["status"])


if __name__ == "__main__":
    main()
