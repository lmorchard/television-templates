#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Resolve Television home directory
if [[ -n "${TV_HOME:-}" ]]; then
  TARGET_HOME="$TV_HOME"
elif [[ -f "$HOME/.tv-home" ]]; then
  TARGET_HOME="$(cat "$HOME/.tv-home")"
elif [[ -d "$HOME/.decafclaw/decafclaw/workspace/television" ]]; then
  TARGET_HOME="$HOME/.decafclaw/decafclaw/workspace/television"
else
  TARGET_HOME="$HOME/.television"
fi

TEMPLATES_DEST="$TARGET_HOME/templates"
mkdir -p "$TEMPLATES_DEST"

echo "Syncing templates from $SCRIPT_DIR/templates to $TEMPLATES_DEST..."
for template_dir in "$SCRIPT_DIR/templates"/*; do
  if [[ -d "$template_dir" ]]; then
    template_id="$(basename "$template_dir")"
    echo "  → Installing template: $template_id"
    mkdir -p "$TEMPLATES_DEST/$template_id"
    cp -r "$template_dir"/* "$TEMPLATES_DEST/$template_id/"
  fi
done

echo "Done! Verifying installed templates with 'tv templates list':"
if command -v tv >/dev/null 2>&1; then
  tv templates list
else
  echo "Note: 'tv' command not found in PATH."
fi
