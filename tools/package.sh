#!/usr/bin/env bash
# Run in a dedicated public checkout. Never upload, tag or push.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
name=${1:?usage: tools/package.sh NAME VERSION}
version=${2:?usage: tools/package.sh NAME VERSION}
[[ "$name" =~ ^[A-Za-z][A-Za-z0-9_.-]*$ && "$version" =~ ^[0-9][A-Za-z0-9_.-]*$ ]] || exit 2
[[ ! -L dist ]] || { echo "dist is a symlink" >&2; exit 1; }
if [[ -n $(git status --porcelain=v1 --untracked-files=normal) ]]; then
    echo "Commit reviewed changes or use a clean checkout." >&2
    exit 1
fi
if ! command -v gitleaks >/dev/null; then
    echo "Install Gitleaks 8.19+ before packaging." >&2
    exit 1
fi
ref=$(git rev-parse --verify HEAD)
python3 tools/check_public.py --ref "$ref"
gitleaks git . --log-opts="$ref" --redact=100 --no-banner --no-color
mkdir -p dist
stage=$(mktemp -d "dist/.stage.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
base="$name-$version"
zip="$base-source.zip"
git archive --format=zip --prefix="$base/" -o "$stage/$zip" "$ref"
(
    cd "$stage"
    shasum -a 256 "$zip" > "$zip.sha256"
    shasum -a 256 -c "$zip.sha256"
)
mv "$stage/$zip" "$stage/$zip.sha256" dist/
echo "Created dist/$zip from $ref"
