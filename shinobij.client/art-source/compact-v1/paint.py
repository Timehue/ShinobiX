"""Paint one Compact artwork through the OpenAI image API (owner-approved 2026-12-16).

    python -I paint.py NAME PROMPT_FILE [--ref IMAGE ...] [--size 1024x1024] [--transparent] [--out DIR]

With --ref the request goes to /v1/images/edits with the references in order (the prompt calls them image 1, 2...);
without, to /v1/images/generations. The model is the one the NPC kit and the Make Model worker paint with, so the
Compact art comes from the same hand. The result is saved as OUT/NAME.png (NAME-2.png and so on if that exists) and
every request is logged with its prompt, references, request id and usage in OUT/log.jsonl, so the cost can be
added up afterwards.

The key is read from SHINOBIX_OPENAI_KEY_FILE (default: the NPC kit's openai-key.txt). It is never printed.
"""
import argparse
import base64
import json
import os
import sys
import time
import uuid
from http.client import HTTPSConnection
from pathlib import Path

MODEL = "gpt-image-2.5-sunburst-2026-09-08"
KEY_FILE = Path(os.environ.get("SHINOBIX_OPENAI_KEY_FILE", Path.home() / "shinobix-npc-remake" / "openai-key.txt"))
DEFAULT_OUT = Path.home() / "shinobix-compact-art"


def key():
    text = KEY_FILE.read_text(encoding="utf-8").strip()
    if not text.startswith("sk-"):
        sys.exit("the key file does not hold an API key")
    return text


def data_url(path):
    raw = Path(path).read_bytes()
    kind = "png" if raw[:8] == b"\x89PNG\r\n\x1a\n" else "webp" if raw[8:12] == b"WEBP" else "jpeg"
    return {"image_url": f"data:image/{kind};base64," + base64.b64encode(raw).decode()}


def request(prompt, refs, size, transparent):
    body = dict(model=MODEL, size=size, quality="high", output_format="png", n=1, prompt=prompt,
                background="transparent" if transparent else "opaque")
    if refs:
        body["images"] = [data_url(r) for r in refs]
    path = "/v1/images/edits" if refs else "/v1/images/generations"
    connection = HTTPSConnection("api.openai.com", timeout=400)
    try:
        connection.request("POST", path, json.dumps(body).encode(), {
            "Authorization": "Bearer " + key(), "Content-Type": "application/json",
            "X-Client-Request-Id": str(uuid.uuid4())})
        response = connection.getresponse()
        raw = response.read()
        if response.status != 200:
            # Only the provider's error message, never the request (it carries no key, but keep logs small).
            try:
                detail = json.loads(raw).get("error", {}).get("message", "")
            except ValueError:
                detail = raw[:300].decode(errors="replace")
            raise RuntimeError(f"HTTP {response.status}: {detail}")
        return response.getheader("x-request-id"), json.loads(raw)
    finally:
        connection.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("name")
    parser.add_argument("prompt_file")
    parser.add_argument("--ref", action="append", default=[])
    parser.add_argument("--size", default="1024x1024")
    parser.add_argument("--transparent", action="store_true")
    parser.add_argument("--out", default=str(DEFAULT_OUT))
    args = parser.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    prompt = Path(args.prompt_file).read_text(encoding="utf-8").strip()
    started = time.time()
    request_id, result = request(prompt, args.ref, args.size, args.transparent)
    pixels = base64.b64decode(result["data"][0]["b64_json"])
    target = out / f"{args.name}.png"
    n = 2
    while target.exists():
        target = out / f"{args.name}-{n}.png"
        n += 1
    target.write_bytes(pixels)
    with (out / "log.jsonl").open("a", encoding="utf-8") as log:
        log.write(json.dumps(dict(file=target.name, at=time.strftime("%Y-%m-%d %H:%M:%S"),
                                  seconds=round(time.time() - started), model=MODEL, size=args.size,
                                  refs=[str(r) for r in args.ref], prompt=prompt, requestId=request_id,
                                  usage=result.get("usage"))) + "\n")
    print(target, round(time.time() - started), "s", json.dumps(result.get("usage")))


if __name__ == "__main__":
    main()
