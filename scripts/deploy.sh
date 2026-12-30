#!/usr/bin/env bash
echo "Deployment script executed at $(date)" >> "$HOME/deployment.log"

set -euo pipefail

if [[ $# != 1 || -z ${1:-} || $1 == -* ]]; then
  echo "Usage: bash scripts/deploy.sh <target-directory>" >&2
  exit 1
fi

scripts=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
source_dir=$(realpath "$scripts/../public")
target=$(realpath -m -- "$1")
if [[ $target == "$source_dir" || $target == "$source_dir/"* ]]; then
  echo "Deployment directory must be outside public/." >&2
  exit 1
fi

bash "$scripts/cache-assets.sh"
mkdir -p -- "$target"
cp -R -- "$source_dir/." "$target/"
printf 'Deployed to %s\n' "$target"
