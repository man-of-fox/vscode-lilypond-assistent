#!/bin/sh
set -eu

case "${1:-}" in
  --oidc) unset VSCE_PAT ;;
  "") : "${VSCE_PAT:?Set the protected, masked VSCE_PAT variable for the vscode-marketplace environment}" ;;
  *) echo "Usage: $0 [--oidc]" >&2; exit 2 ;;
esac

tag=${CI_COMMIT_TAG:-${GITHUB_REF_NAME:-}}
version=${tag#v}
archive="dist/lilypond-assistent-$version.vsix"
test -s "$archive"

tools_dir=$(mktemp -d)
trap 'rm -rf "$tools_dir"' EXIT
if [ -n "${CI_SERVER_TLS_CA_FILE:-}" ]; then
  export NODE_EXTRA_CA_CERTS="$CI_SERVER_TLS_CA_FILE"
fi

# The upload token is needed by vsce, not by the package installer.
env -u VSCE_PAT -u ACTIONS_ID_TOKEN_REQUEST_TOKEN -u ACTIONS_ID_TOKEN_REQUEST_URL \
  npm install --prefix "$tools_dir" --no-save --package-lock=false \
  --ignore-scripts --no-audit --no-fund @vscode/vsce@4.1.1

"$tools_dir/node_modules/.bin/vsce" publish --packagePath "$archive" "$@"
