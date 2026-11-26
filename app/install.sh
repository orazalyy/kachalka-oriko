#!/bin/sh
# Adds Oriko's Personal Gym to the application menu. Run again after moving the folder; `--remove` takes it out.
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
ID=local.oriko.gym
APPS=${XDG_DATA_HOME:-$HOME/.local/share}/applications
ICONS=${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/scalable/apps
if [ "$1" = "--remove" ]; then
  rm -f "$APPS/$ID.desktop" "$ICONS/$ID.svg"
  echo "Removed from the menu"
else
  mkdir -p "$APPS" "$ICONS"
  cp "$ROOT/public/icon.svg" "$ICONS/$ID.svg"
  cat > "$APPS/$ID.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Oriko's Personal Gym
GenericName=C and C++ trainer
Comment=Lectures, quizzes and judged problems in C and C++
Exec=/usr/bin/python3 "$ROOT/app/oriko-gym.py"
Icon=$ID
Terminal=false
Categories=Education;ComputerScience;
Keywords=C;C++;programming;study;
StartupNotify=true
StartupWMClass=$ID
DESKTOP
  echo "Added to the menu: Oriko's Personal Gym"
fi
command -v update-desktop-database >/dev/null && update-desktop-database -q "$APPS" || true
command -v kbuildsycoca6 >/dev/null && kbuildsycoca6 >/dev/null 2>&1 || true
