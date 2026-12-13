#!/usr/bin/env bash
# algorithm-lab 프로토타입 — JupyterLite 미니 사이트를 다시 빌드한다.
#
#   scripts/build.sh            # jupyter-lite/files/*.ipynb -> prototype/notebooks/
#
# 빌드 환경: JUPYTERLITE_ENV (기본 ~/.cache/lab-kit-scratch/jupyterlite-env,
#            uv venv + "jupyterlite[lab]" + jupyterlite-pyodide-kernel)
# prototype/notebooks/ 는 생성물이다. 손으로 고치지 않는다.
set -euo pipefail

SITE=$(cd "$(dirname "$0")/.." && pwd)
ENV=${JUPYTERLITE_ENV:-$HOME/.cache/lab-kit-scratch/jupyterlite-env}

# `exec -a` 로 argv[0]을 맞춰 준다. ZCode의 도구 셸은 argv[0]을 바꿔 놓아서
# 파이썬이 가상 환경을 못 찾기 때문이다 (일반 터미널에서는 없어도 된다).
#
# 빌드 상태 파일은 임시 작업 디렉터리에 둔다.
ENV=$(cd "$ENV" && pwd)
WORK=$(mktemp -d)
trap 'rm -rf -- "$WORK"' EXIT
cd "$WORK"
(
exec -a "$ENV/bin/jupyter-lite" "$ENV/bin/jupyter-lite" build \
  --lite-dir "$SITE/jupyter-lite" \
  --output-dir "$SITE/prototype/notebooks" \
  --apps lab \
  --settings-overrides "$SITE/jupyter-lite/overrides.json" \
  --no-sourcemaps \
  --no-unused-shared-packages \
  "$@"
)
