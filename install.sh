#!/bin/bash
set -e

UUID="keylight@inorganic"
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"

echo "Installing Key Light Control extension..."

mkdir -p "$DEST"
cp extension.js metadata.json "$DEST/"

echo "Installed to $DEST"
echo ""
echo "To activate:"
echo "  1. Restart GNOME Shell (log out and back in, or Alt+F2 → r → Enter on X11)"
echo "  2. Run: gnome-extensions enable $UUID"
