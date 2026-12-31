#!/usr/bin/env bash
set -euo pipefail
: "${HOME:?HOME must be set}"
echo "[Fanlight] Deployment script executed at $(date)" >> "$HOME/deployment.log"

if [[ $# != 0 ]]; then
  echo "Usage: bash scripts/deploy.sh" >&2
  exit 1
fi

scripts=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
source_dir=$(realpath "$scripts/../public")
unset TARGET
source "$scripts/deployment.env"
if [[ ${TARGET:-} != /* ]]; then
  echo "Set TARGET to an absolute path in scripts/deployment.env." >&2
  exit 1
fi

target=$(realpath -ms -- "$TARGET")
home=$(realpath -- "$HOME")
if [[ $target == / || $home == "$target" || $home == "$target/"* ||
      $source_dir == "$target" || $source_dir == "$target/"* || $target == "$source_dir/"* ||
      $target == "$scripts" || $target == "$scripts/"* || $target == "${scripts%/*}/.git" || $target == "${scripts%/*}/.git/"* ]]; then
  echo "Unsafe deployment directory: $target" >&2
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
