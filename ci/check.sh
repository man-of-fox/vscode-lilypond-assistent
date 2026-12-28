#!/bin/sh
set -eu

find extension -name '*.js' -exec sh -c 'for file; do node --check "$file" || exit; done' sh {} +
node -e 'for (const file of process.argv.slice(1)) JSON.parse(require("node:fs").readFileSync(file, "utf8"))' \
  extension/package.json extension/snippets/lilypond.json profile/LilyPond.code-profile renovate.json
