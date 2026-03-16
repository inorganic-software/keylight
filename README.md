# Key Light Control

GNOME Shell extension to control [Elgato Key Light](https://www.elgato.com/key-light) devices directly from Quick Settings. No official Elgato app exists for Linux — this fills that gap.

![GNOME 45+](https://img.shields.io/badge/GNOME-45%20%7C%2046%20%7C%2047-blue)
![License](https://img.shields.io/badge/license-MIT-green)

## Features

- **Quick Settings integration** — toggle, brightness slider, and color temperature slider right next to your volume and Wi-Fi controls
- **Auto-discovery** — finds Key Light devices on your network automatically via Avahi/mDNS (no manual IP configuration)
- **Multi-light support** — controls all discovered lights simultaneously
- **Live sync** — polls light state every 5s, so changes from other apps or the light's physical button are reflected in the UI
- **Zero dependencies** — pure GJS, uses only GNOME platform libraries (libsoup3, Avahi via D-Bus)

## Supported Devices

Any Elgato light that exposes the `_elg._tcp` mDNS service:

- Key Light
- Key Light Air
- Key Light MK.2
- Key Light Mini
- Ring Light

## Requirements

- GNOME Shell 45, 46, or 47
- Avahi daemon running (default on most Linux distros)

## Install

```bash
git clone https://github.com/inorganic/keylight.git
cd keylight
./install.sh
```

Then:

1. Restart GNOME Shell (log out and back in, or `Alt+F2` → `r` → `Enter` on X11)
2. Enable the extension:

```bash
gnome-extensions enable keylight@inorganic
```

### Manual install

```bash
mkdir -p ~/.local/share/gnome-shell/extensions/keylight@inorganic
cp extension.js metadata.json ~/.local/share/gnome-shell/extensions/keylight@inorganic/
```

## Uninstall

```bash
./uninstall.sh
```

## How It Works

The extension uses three pieces of the GNOME/Linux platform:

1. **Avahi D-Bus API** — browses for `_elg._tcp.local` services to discover lights on the network, and watches for devices appearing/disappearing
2. **libsoup3** — sends HTTP requests to the Key Light REST API (`GET/PUT http://<ip>:9123/elgato/lights`)
3. **GNOME Quick Settings API** — renders a `QuickMenuToggle` (on/off with device list) and two `QuickSlider` widgets (brightness and color temperature)

## Key Light REST API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/elgato/lights` | Current light state |
| `PUT` | `/elgato/lights` | Set light state |
| `GET` | `/elgato/accessory-info` | Device info (model, firmware, serial) |

### PUT payload

```json
{
  "numberOfLights": 1,
  "lights": [{
    "on": 1,
    "brightness": 50,
    "temperature": 200
  }]
}
```

| Parameter | Range | Description |
|-----------|-------|-------------|
| `on` | `0` / `1` | Off / On |
| `brightness` | `0–100` | Brightness percentage |
| `temperature` | `143–344` | Color temperature in mireds (143 ≈ 7000K cool, 344 ≈ 2900K warm) |

## Contributing

Issues and pull requests welcome. The entire extension is a single `extension.js` file — easy to hack on.

## License

[MIT](LICENSE)
