#!/usr/bin/env bash
# Commit every change and push it. Pushing to main starts the GitHub Actions
# workflow (.github/workflows/deploy.yml), which publishes the site to
# GitHub Pages.
#
# Usage: ./deploy.sh
set -euo pipefail

# Run from the project folder, wherever the script is called from.
cd "$(dirname "$0")"

if [ -z "$(git status --porcelain)" ]; then
  echo "Nothing to commit: no changes."
  exit 0
fi

# Build first, so a broken site is never pushed.
echo "Building the site..."
if ! npm run build >/tmp/deploy-build.log 2>&1; then
  echo "Build failed, nothing was committed. Last lines of the log:"
  tail -n 20 /tmp/deploy-build.log
  exit 1
fi
echo "Build OK."
echo

echo "Changes to commit:"
git status --short
echo

read -r -p "Commit message: " message
if [ -z "${message// }" ]; then
  echo "Empty message, cancelled."
  exit 1
fi

branch="$(git branch --show-current)"
read -r -p "Commit and push to '$branch'? [y/N] " answer
case "$answer" in
  [yY]|[yY][eE][sS]) ;;
  *) echo "Cancelled, nothing was committed."; exit 1 ;;
esac

git add -A
git commit -m "$message"
git push origin "$branch"

echo
echo "Pushed. The site updates once the GitHub Actions run finishes:"
echo "https://github.com/YardenMiz/mavoda-mockup/actions"
