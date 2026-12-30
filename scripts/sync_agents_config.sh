#!/bin/bash
# Publish the agent setup page at /agents-config/ (unlisted: no nav or sitemap entry)
# and the blog post with the same text, /blog/20261230_agent_setup/.
#
# The page is built in the private agents repo (overview/index.html). This copies
# the pushed version here, shows the diff, and on a yes commits and pushes main,
# which deploys the site.
set -euo pipefail
cd "$(dirname "$0")/.."

page=public/agents-config/index.html
post=(
  src/blog/content/sources_md/20261230_agent_setup.md
  src/blog/content/converted_html/20261230_agent_setup.html
  src/blog/blog_posts_content.json
)

if [ "$(git branch --show-current)" != main ]; then
  echo "Switch to main first." >&2
  exit 1
fi
git pull --ff-only

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
git clone --quiet --depth 1 "${AGENTS_REPO:-git@github.com:brombaut/agents.git}" "$tmp/agents"

mkdir -p "$(dirname "$page")"
cp -f "$tmp/agents/overview/index.html" "$page"
python3 scripts/agents_config_post.py
npm run --silent sync-articles
git add "$page" "${post[@]}"

if git diff --cached --quiet -- "$page" "${post[@]}"; then
  echo "Already up to date."
  exit 0
fi

git diff --cached -- "$page"
read -r -p "Publish this to the public site? [y/N] " answer
if [ "$answer" != y ]; then
  git reset --quiet -- "$page" "${post[@]}"
  echo "Not published. The changes are still in the working folder."
  exit 0
fi

git commit -m "Update the agent setup page and post" -- "$page" "${post[@]}"
git push origin main
