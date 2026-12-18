"""Paint many Compact artworks at once: batch.py JOBS.json [name ...]

JOBS.json is a list of {"name", "prompt", "refs": [...], "size", "transparent"}; refs are paths relative to the
repository root. With names, only those jobs run. Each job goes through paint.py's request (same model, log).
"""
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT = Path.home() / "shinobix-compact-art"


def run(job):
    prompt = OUT / "prompts" / f"{job['name']}.txt"
    prompt.parent.mkdir(parents=True, exist_ok=True)
    prompt.write_text(job["prompt"], encoding="utf-8")
    cmd = [sys.executable, "-I", str(HERE / "paint.py"), job["name"], str(prompt), "--size", job.get("size", "1536x1024")]
    for ref in job.get("refs", []):
        cmd += ["--ref", str(ROOT / ref)]
    if job.get("transparent"):
        cmd.append("--transparent")
    for attempt in (1, 2):
        done = subprocess.run(cmd, capture_output=True, text=True)
        if done.returncode == 0:
            return job["name"], done.stdout.strip().splitlines()[-1].split(" {")[0]
        last = (done.stderr.strip().splitlines() or ["?"])[-1]
        if "HTTP 400" in last:
            break
    return job["name"], "FAILED: " + last


def main():
    jobs = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    only = set(sys.argv[2:])
    jobs = [j for j in jobs if not only or j["name"] in only]
    with ThreadPoolExecutor(6) as pool:
        for name, result in pool.map(run, jobs):
            print(name, "->", result, flush=True)


if __name__ == "__main__":
    main()
