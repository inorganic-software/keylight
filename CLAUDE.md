# Key Light Control — GNOME Shell Extension

## What is this

A GNOME Shell extension that controls Elgato Key Light devices from Quick Settings (the panel where Wi-Fi, volume, and brightness live). No official Elgato app exists for Linux.

## Install

```bash
./install.sh
```

Then the user must:
1. Restart GNOME Shell (log out and back in, or `Alt+F2` → `r` → Enter on X11)
2. Run `gnome-extensions enable keylight@inorganic`

Check session type with `loginctl show-session $(loginctl list-sessions --no-legend | head -1 | awk '{print $1}') -p Type` — on X11 the user can restart GNOME Shell without logging out.

## Uninstall

```bash
./uninstall.sh
```

## Verify it works

- `gnome-extensions info keylight@inorganic` should show `Estado: ACTIVE` (or `State: ACTIVE`)
- `avahi-browse -d local _elg._tcp --resolve -t` should list Key Light devices on the network
- `curl -s http://<ip>:9123/elgato/lights` should return JSON with light state

## Troubleshooting

- If the extension doesn't appear after enabling: GNOME Shell needs a restart first
- If discovery fails: check that `avahi-daemon` is running (`systemctl status avahi-daemon`)
- Check GNOME Shell logs: `journalctl /usr/bin/gnome-shell | grep -i keylight`

## Architecture

Single-file extension (`extension.js`), no build step, no dependencies beyond GNOME platform libs:
- **Avahi D-Bus** for mDNS discovery of `_elg._tcp.local` services
- **libsoup3** (Soup) for HTTP GET/PUT to the Key Light REST API on port 9123
- **Quick Settings API** (GNOME 43+) for the toggle and sliders

## Key Light REST API

- `GET /elgato/lights` — current state
- `PUT /elgato/lights` — set state: `{"numberOfLights":1,"lights":[{"on":1,"brightness":50,"temperature":200}]}`
- Brightness: 0–100, Temperature: 143–344 mireds (143 ≈ 7000K cool, 344 ≈ 2900K warm)
- No authentication, port 9123
