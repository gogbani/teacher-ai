#!/usr/bin/env bash
# Full Arabic curriculum reindex → Vectorize lessons-vectors (@cf/baai/bge-m3, 1024).
# Processes ONE subject at a time. Archives + clears progress files at EVERY run start.
# Never use English-only embedding models for this curriculum.
set -euo pipefail

ROOT_URL="${BACKEND_URL:-https://ai-teacher-backend.ahmedsafaa5599.workers.dev}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
MIND_MIRROR="${MIND_MIRROR:-${REPO_ROOT}/data-optimization/mind}"
REQUIRED_EMBEDDING_MODEL="${REQUIRED_EMBEDDING_MODEL:-@cf/baai/bge-m3}"
REQUIRED_EMBEDDING_DIMS="${REQUIRED_EMBEDDING_DIMS:-1024}"
TOTAL=124

LOG="${VZ_LOG:-/tmp/vz-reindex-full.log}"
DONE="${VZ_DONE:-/tmp/vz-done-subjects.txt}"
FAIL="${VZ_FAIL:-/tmp/vz-fail-subjects.txt}"
DETAIL="${VZ_DETAIL:-/tmp/vz-reindex-detail.jsonl}"
SUBJECTS="${VZ_SUBJECTS:-/tmp/vz-subjects.txt}"
COOKIE_FILE="${COOKIE_FILE:-/tmp/vz-cj3}"

# --- Archive old progress files, then clear at START of every run ---
mkdir -p /tmp/vz-archive
TS=$(date +%Y%m%d-%H%M%S)
for f in "$LOG" "$DONE" "$FAIL" "$DETAIL"; do
  if [ -e "$f" ] && [ -s "$f" ]; then
    mv "$f" "/tmp/vz-archive/$(basename "$f").${TS}.bak" || true
  fi
done
: > "$LOG"
: > "$DONE"
: > "$FAIL"
: > "$DETAIL"

count_lines() {
  local f="$1"
  if [ ! -f "$f" ] || [ ! -s "$f" ]; then
    echo 0
    return
  fi
  wc -l < "$f" | tr -d ' '
}

progress_line() {
  local done_n fail_n pct
  done_n=$(count_lines "$DONE")
  fail_n=$(count_lines "$FAIL")
  pct=$(python3 -c "print(f'{100.0 * int(${done_n}) / ${TOTAL}:.1f}')")
  echo "Progress: ${pct}% (${done_n}/${TOTAL}) fails=${fail_n}"
}

get_auth_args() {
  if [ -n "${BACKEND_API_KEY:-}" ]; then
    printf '%s\n' -H "x-api-key: ${BACKEND_API_KEY}"
    return
  fi
  local cookie
  cookie=$(awk -F'\t' '$6=="lysna_session"{print $6"="$7}' "$COOKIE_FILE" 2>/dev/null | tail -1)
  if [ -z "$cookie" ]; then
    echo "ABORT: set BACKEND_API_KEY or COOKIE_FILE with lysna_session" >&2
    exit 1
  fi
  printf '%s\n' -H "Cookie: ${cookie}"
}

echo "=== Pre-index language / model check ===" | tee -a "$LOG"

# Require bge-m3; refuse English-only models
case "${REQUIRED_EMBEDDING_MODEL}" in
  *bge-base-en*|*bge-small-en*|*bge-large-en*|*bge-*-en-*)
    echo "ABORT: English-only model refused: ${REQUIRED_EMBEDDING_MODEL}" | tee -a "$LOG" >&2
    exit 1
    ;;
esac
if ! echo "${REQUIRED_EMBEDDING_MODEL}" | grep -Eiq 'bge-m3'; then
  echo "ABORT: require @cf/baai/bge-m3 (got ${REQUIRED_EMBEDDING_MODEL})" | tee -a "$LOG" >&2
  exit 1
fi
echo "OK required model ${REQUIRED_EMBEDDING_MODEL} dims=${REQUIRED_EMBEDDING_DIMS}" | tee -a "$LOG"

# Live /api/health: embeddingModel + dims=1024
HEALTH=$(curl -sS --max-time 20 "${ROOT_URL}/api/health" || true)
python3 -c "
import json, sys
raw = '''${HEALTH}'''
want_m = '${REQUIRED_EMBEDDING_MODEL}'
want_d = int('${REQUIRED_EMBEDDING_DIMS}')
try:
    d = json.loads(raw)
except Exception as e:
    print(f'ABORT: /api/health not JSON: {e}', file=sys.stderr)
    sys.exit(1)
vz = d.get('vectorize') or {}
gm = vz.get('embeddingModel') or d.get('embeddingModel') or ''
gd = vz.get('dimensions') if vz.get('dimensions') is not None else d.get('dimensions')
if not gm:
    print('ABORT: /api/health missing embeddingModel', file=sys.stderr)
    sys.exit(1)
if gm != want_m:
    print(f'ABORT: Worker embeddingModel {gm!r} != {want_m!r}', file=sys.stderr)
    sys.exit(1)
if '/bge-' in gm and '-en' in gm.split('/')[-1]:
    print(f'ABORT: English-only live model refused: {gm}', file=sys.stderr)
    sys.exit(1)
if gd is None or int(gd) != want_d:
    print(f'ABORT: Worker dims {gd!r} != {want_d}', file=sys.stderr)
    sys.exit(1)
print(f'OK health embeddingModel={gm} dims={gd}')
" | tee -a "$LOG" || exit 1

[ -d "$MIND_MIRROR" ] || { echo "ABORT: missing mind mirror $MIND_MIRROR" | tee -a "$LOG" >&2; exit 1; }

# Global Arabic sample from mind/ before any reindex calls
python3 - "$MIND_MIRROR" <<'PY' | tee -a "$LOG"
import re, sys
from pathlib import Path
root = Path(sys.argv[1])
arabic_re = re.compile(r"[\u0600-\u06FF]")
samples = []
for p in sorted(root.rglob("*.md")):
    if "_shared" in p.parts or "imgs" in p.parts:
        continue
    samples.append(p)
    if len(samples) >= 6:
        break
if len(samples) < 3:
    # fall back to prompt json
    for p in sorted(root.rglob("prompt_*.json")):
        if "_shared" in p.parts:
            continue
        samples.append(p)
        if len(samples) >= 6:
            break
ok = 0
for p in samples:
    try:
        text = p.read_text(encoding="utf-8", errors="ignore")
    except Exception:
        continue
    letters = [c for c in text if c.isalpha() or arabic_re.match(c)]
    if len(letters) < 40:
        continue
    if sum(1 for c in letters if arabic_re.match(c)) / len(letters) >= 0.25:
        ok += 1
        print(f"  sample OK Arabic: {p.relative_to(root)}")
if ok < 2:
    print("ABORT: mind/ samples are not substantively Arabic — refusing index build", file=sys.stderr)
    raise SystemExit(1)
print(f"OK global Arabic preflight samples_ok={ok}/{len(samples)}")
PY

# Subject list: parents of prompt_*.json under mind/, exclude _shared
python3 - "$MIND_MIRROR" "$SUBJECTS" <<'PY'
from pathlib import Path
import sys
root, out = Path(sys.argv[1]), Path(sys.argv[2])
paths = sorted({
    str(p.relative_to(root).parent).replace("\\", "/")
    for p in root.rglob("prompt_*.json")
    if "_shared" not in p.parts
})
out.write_text("\n".join(paths) + ("\n" if paths else ""), encoding="utf-8")
print(f"subjects={len(paths)}", file=sys.stderr)
PY

N=$(count_lines "$SUBJECTS")
echo "Starting per-subject reindex of ${N} (expected ${TOTAL}) at $(date -Is)" | tee -a "$LOG"
progress_line | tee -a "$LOG"

i=0
while IFS= read -r PREFIX; do
  [ -z "$PREFIX" ] && continue
  i=$((i + 1))
  echo "[$i/$N] $PREFIX" | tee -a "$LOG"

  # Per-subject Arabic language pre-check — skip subject on mismatch
  if ! python3 - "$MIND_MIRROR" "$PREFIX" <<'PY'
import sys, re
from pathlib import Path
root, prefix = Path(sys.argv[1]), sys.argv[2]
d = root / prefix
arabic_re = re.compile(r"[\u0600-\u06FF]")
if not d.is_dir():
    print(f"missing {d}", file=sys.stderr)
    raise SystemExit(2)
files = list(d.glob("*.md")) + list(d.glob("prompt_*.json"))
if not files:
    files = list(d.rglob("*.md"))[:5]
ok = 0
for p in files[:8]:
    try:
        text = p.read_text(encoding="utf-8", errors="ignore")
    except Exception:
        continue
    letters = [c for c in text if c.isalpha() or arabic_re.match(c)]
    if len(letters) < 40:
        continue
    if sum(1 for c in letters if arabic_re.match(c)) / len(letters) >= 0.25:
        ok += 1
if ok < 1:
    print(f"Arabic check fail {prefix}", file=sys.stderr)
    raise SystemExit(3)
print(f"OK Arabic {prefix} samples_ok={ok}")
PY
  then
    echo "  ARABIC_CHECK_FAIL — skip subject" | tee -a "$LOG"
    echo "$PREFIX" >> "$FAIL"
    progress_line | tee -a "$LOG"
    continue
  fi

  python3 -c 'import json,sys; json.dump({"maxFiles":0,"subjectPathPrefix":sys.argv[1]}, open(sys.argv[2],"w"), ensure_ascii=False)' \
    "$PREFIX" /tmp/vz-req-body.json

  OK=0
  mapfile -t AUTH < <(get_auth_args)
  for attempt in 1 2 3 4; do
    HTTP=$(curl -sS -o /tmp/vz-resp-current.json -w '%{http_code}' --max-time 550 \
      "${AUTH[@]}" -H 'content-type: application/json' \
      -X POST "${ROOT_URL}/api/admin/vectorize/reindex" \
      --data-binary @/tmp/vz-req-body.json || echo 000)
    if [ "$HTTP" != "200" ]; then
      echo "  HTTP $HTTP attempt $attempt: $(head -c 120 /tmp/vz-resp-current.json 2>/dev/null || true)" | tee -a "$LOG"
      sleep $((attempt * 3))
      continue
    fi
    if python3 - /tmp/vz-resp-current.json "$PREFIX" "$DETAIL" "$DONE" "$FAIL" <<'PY'
import json, sys
path, prefix, detail, done, fail = sys.argv[1:6]
d = json.loads(open(path, encoding="utf-8").read())
rec = {
    "subjectPath": prefix,
    "ok": d.get("ok"),
    "files": d.get("files"),
    "chunks": d.get("chunks"),
    "upserted": d.get("upserted"),
    "errors": d.get("errors") or [],
}
open(detail, "a", encoding="utf-8").write(json.dumps(rec, ensure_ascii=False) + "\n")
print(
    "  files=%s chunks=%s upserted=%s ok=%s errs=%s"
    % (rec["files"], rec["chunks"], rec["upserted"], rec["ok"], rec["errors"][:2])
)
if (rec.get("upserted") or 0) > 0 or (rec.get("ok") and not rec["errors"]):
    open(done, "a", encoding="utf-8").write(prefix + "\n")
    raise SystemExit(0)
open(fail, "a", encoding="utf-8").write(prefix + "\n")
raise SystemExit(2)
PY
    then
      OK=1
      break
    fi
    sleep $((attempt * 2))
  done
  if [ "$OK" != "1" ]; then
    echo "  FAILED $PREFIX" | tee -a "$LOG"
    grep -qxF "$PREFIX" "$FAIL" 2>/dev/null || echo "$PREFIX" >> "$FAIL"
  fi
  progress_line | tee -a "$LOG"
  sleep 0.35
done < "$SUBJECTS"

echo "=== TOTALS ===" | tee -a "$LOG"
progress_line | tee -a "$LOG"
python3 - "$DETAIL" <<'PY' | tee -a "$LOG"
import json, sys
from pathlib import Path
from collections import OrderedDict
rows = OrderedDict()
p = Path(sys.argv[1])
if p.exists():
    for line in p.read_text(encoding="utf-8").splitlines():
        if line.strip():
            d = json.loads(line)
            rows[d["subjectPath"]] = d
print(
    "unique",
    len(rows),
    "chunks",
    sum(int(d.get("chunks") or 0) for d in rows.values()),
    "upserted",
    sum(int(d.get("upserted") or 0) for d in rows.values()),
)
PY
echo "Finished at $(date -Is)" | tee -a "$LOG"
echo "Failures listed separately in: $FAIL" | tee -a "$LOG"
