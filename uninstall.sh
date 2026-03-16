#!/bin/bash
set -e

UUID="keylight@inorganic"
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"

echo "Disabling extension..."
gnome-extensions disable "$UUID" 2>/dev/null || true

echo "Removing $DEST..."
rm -rf "$DEST"

echo "Done. Restart GNOME Shell to complete removal."
