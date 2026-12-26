#!/bin/sh
# Publishes the version in package.json to npm, unless it is already there. Dokploy runs this when a tag is pushed.
set -eu

name=$(node -p 'require("./package.json").name')
version=$(node -p 'require("./package.json").version')
: "${NPM_TOKEN:?is not set in Dokploy}"

if ! grep -q "^## $version " CHANGELOG.md; then
  echo "CHANGELOG.md has no entry for $version" >&2
  exit 1
fi
if npm view "$name@$version" version >/dev/null 2>&1; then
  echo "$name@$version is already on npm"
  exit 0
fi

case $version in *-*) tag=next ;; *) tag=latest ;; esac
# npm reads the variable itself, so the token is not written to a file.
npm config set '//registry.npmjs.org/:_authToken=${NPM_TOKEN}'
# For a bad token, `npm publish` only says that the package was not found.
npm whoami >/dev/null 2>&1 || echo "npm does not know NPM_TOKEN: it is wrong, expired or revoked" >&2
npm publish --access public --tag "$tag" "$@"
