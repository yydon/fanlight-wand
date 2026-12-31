#!/usr/bin/env bash
set -euo pipefail
: "${HOME:?HOME must be set}"
echo "Deployment script executed at $(date)" >> "$HOME/deployment.log"

if [[ $# != 0 ]]; then
  echo "Usage: bash scripts/deploy.sh" >&2
  exit 1
fi

scripts=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
source_dir=$(realpath "$scripts/../public")
target="$(realpath -- "$HOME")/sites/fanlight-wand"
if [[ $target == "$source_dir" || $target == "$source_dir/"* || $source_dir == "$target/"* ]]; then
  set -euo pipefail
: "${HOME:?HOME must be set}"
echo "Deployment directory must not overlap public/." >&2
  exit 1
fi

bash "$scripts/cache-assets.sh"
mkdir -p -- "$target"
(
  cd -P -- "$target"
  if [[ $PWD != "$target" ]]; then
    echo "Refusing to clear a redirected deployment directory." >&2
    exit 1
  fi
  shopt -s dotglob nullglob
  rm -rf -- ./*
  cp -R -- "$source_dir/." .
)
printf 'Deployed to %s\n' "$target"
