import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import St from 'gi://St';
import Soup from 'gi://Soup?version=3.0';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

// Avahi constants
const AVAHI_IF_UNSPEC = -1;
const AVAHI_PROTO_UNSPEC = -1;
const AVAHI_PROTO_INET = 0;
const ELG_SERVICE_TYPE = '_elg._tcp';
const ELG_DOMAIN = 'local';
const ELG_PORT = 9123;

// Temperature range in mireds (143 = ~7000K cool, 344 = ~2900K warm)
const TEMP_MIN = 143;
const TEMP_MAX = 344;

// Avahi D-Bus interface XMLs
const AvahiServerIface = `<node>
  <interface name="org.freedesktop.Avahi.Server">
    <method name="ServiceBrowserNew">
      <arg name="interface" type="i" direction="in"/>
      <arg name="protocol" type="i" direction="in"/>
      <arg name="type" type="s" direction="in"/>
      <arg name="domain" type="s" direction="in"/>
      <arg name="flags" type="u" direction="in"/>
      <arg name="path" type="o" direction="out"/>
    </method>
    <method name="ResolveService">
      <arg name="interface" type="i" direction="in"/>
      <arg name="protocol" type="i" direction="in"/>
      <arg name="name" type="s" direction="in"/>
      <arg name="type" type="s" direction="in"/>
      <arg name="domain" type="s" direction="in"/>
      <arg name="aprotocol" type="i" direction="in"/>
      <arg name="flags" type="u" direction="in"/>
      <arg name="interface" type="i" direction="out"/>
      <arg name="protocol" type="i" direction="out"/>
      <arg name="name" type="s" direction="out"/>
      <arg name="type" type="s" direction="out"/>
      <arg name="domain" type="s" direction="out"/>
      <arg name="host" type="s" direction="out"/>
      <arg name="aprotocol" type="i" direction="out"/>
      <arg name="address" type="s" direction="out"/>
      <arg name="port" type="q" direction="out"/>
      <arg name="txt" type="aay" direction="out"/>
      <arg name="flags" type="u" direction="out"/>
    </method>
  </interface>
</node>`;

const AvahiServerProxy = Gio.DBusProxy.makeProxyWrapper(AvahiServerIface);

// ── HTTP helper ─────────────────────────────────────────────────────
class KeyLightClient {
    constructor() {
        this._session = new Soup.Session({timeout: 3});
        this._lights = new Map(); // id -> {name, address, port}
    }

    _url(light, path) {
        return `http://${light.address}:${light.port}${path}`;
    }

    addLight(id, name, address, port) {
        this._lights.set(id, {name, address, port});
    }

    removeLight(id) {
        this._lights.delete(id);
    }

    get lights() {
        return this._lights;
    }

    getState(light, callback) {
        const msg = Soup.Message.new('GET', this._url(light, '/elgato/lights'));
        this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null, (_session, result) => {
            try {
                const bytes = this._session.send_and_read_finish(result);
                if (msg.get_status() === Soup.Status.OK) {
                    const text = new TextDecoder().decode(bytes.get_data());
                    const data = JSON.parse(text);
                    if (data.lights && data.lights.length > 0)
                        callback(data.lights[0], null);
                    else
                        callback(null, new Error('No lights in response'));
                } else {
                    callback(null, new Error(`HTTP ${msg.get_status()}`));
                }
            } catch (e) {
                callback(null, e);
            }
        });
    }

    setState(light, state, callback) {
        const msg = Soup.Message.new('PUT', this._url(light, '/elgato/lights'));
        const payload = JSON.stringify({
            numberOfLights: 1,
            lights: [state],
        });
        const bytes = GLib.Bytes.new(new TextEncoder().encode(payload));
        msg.set_request_body_from_bytes('application/json', bytes);

        this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null, (_session, result) => {
            try {
                this._session.send_and_read_finish(result);
                if (callback) callback(null);
            } catch (e) {
                if (callback) callback(e);
            }
        });
    }

    destroy() {
        this._session = null;
        this._lights.clear();
    }
}

// ── Brightness slider ───────────────────────────────────────────────
const BrightnessSlider = GObject.registerClass(
class KeyLightBrightnessSlider extends QuickSettings.QuickSlider {
    constructor() {
        super({iconName: 'display-brightness-symbolic'});
        this.slider.accessible_name = 'Key Light Brightness';
        this._value = 0;
        this._blocked = false;
    }

    get value() {
        return this._value;
    }

    setValueSilent(v) {
        if (this._blocked) return;
        this._value = v;
        this._blocked = true;
        this.slider.value = v / 100.0;
        this._blocked = false;
    }

    connectChanged(callback) {
        this.slider.connect('notify::value', () => {
            if (this._blocked) return;
            this._value = Math.round(this.slider.value * 100);
            callback(this._value);
        });
    }
});

// ── Temperature slider ──────────────────────────────────────────────
const TemperatureSlider = GObject.registerClass(
class KeyLightTemperatureSlider extends QuickSettings.QuickSlider {
    constructor() {
        super({iconName: 'weather-clear-symbolic'});
        this.slider.accessible_name = 'Key Light Temperature';
        this._mired = TEMP_MIN;
        this._blocked = false;
    }

    get mired() {
        return this._mired;
    }

    setMiredSilent(m) {
        if (this._blocked) return;
        this._mired = m;
        this._blocked = true;
        // Slider 0=cool(low mired) 1=warm(high mired)
        this.slider.value = (m - TEMP_MIN) / (TEMP_MAX - TEMP_MIN);
        this._blocked = false;
    }

    connectChanged(callback) {
        this.slider.connect('notify::value', () => {
            if (this._blocked) return;
            this._mired = Math.round(TEMP_MIN + this.slider.value * (TEMP_MAX - TEMP_MIN));
            callback(this._mired);
        });
    }
});

// ── Toggle (on/off + device menu) ───────────────────────────────────
const KeyLightToggle = GObject.registerClass(
class KeyLightToggle extends QuickSettings.QuickMenuToggle {
    constructor() {
        super({
            title: 'Key Light',
            subtitle: 'Searching…',
            iconName: 'video-display-symbolic',
            toggleMode: true,
        });
        this._deviceSection = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._deviceSection);
    }

    setDevices(lights) {
        this._deviceSection.removeAll();
        if (lights.size === 0) {
            this.subtitle = 'No lights found';
            return;
        }
        const names = [];
        for (const [, light] of lights) {
            names.push(light.name);
            this._deviceSection.addAction(
                `${light.name} (${light.address})`,
                () => {}
            );
        }
        this.subtitle = names.join(', ');
    }
});

// ── System Indicator ────────────────────────────────────────────────
const KeyLightIndicator = GObject.registerClass(
class KeyLightIndicator extends QuickSettings.SystemIndicator {
    constructor(extensionObject) {
        super();

        this._client = new KeyLightClient();
        this._pollTimerId = null;
        this._userInteracting = false;
        this._interactionTimeout = null;
        this._debounceTimers = {};
        this._signalIds = [];

        // Panel icon
        this._indicator = this._addIndicator();
        this._indicator.iconName = 'video-display-symbolic';
        this._indicator.visible = false;

        // Quick settings items
        this._toggle = new KeyLightToggle();
        this._brightnessSlider = new BrightnessSlider();
        this._temperatureSlider = new TemperatureSlider();

        this.quickSettingsItems.push(this._toggle);
        this.quickSettingsItems.push(this._brightnessSlider);
        this.quickSettingsItems.push(this._temperatureSlider);

        // Wire up toggle
        this._toggle.connect('clicked', () => {
            const on = this._toggle.checked ? 1 : 0;
            this._sendToLights({on});
            this._indicator.visible = !!on;
        });

        // Wire up sliders with debounce
        this._brightnessSlider.connectChanged((brightness) => {
            this._debounceSend('brightness', {brightness}, 100);
        });

        this._temperatureSlider.connectChanged((temperature) => {
            this._debounceSend('temperature', {temperature}, 100);
        });

        // Start discovery
        this._startDiscovery();

        // Poll state every 5 seconds
        this._pollTimerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 5, () => {
            this._pollState();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _markInteracting() {
        this._userInteracting = true;
        if (this._interactionTimeout) {
            GLib.source_remove(this._interactionTimeout);
            this._interactionTimeout = null;
        }
        this._interactionTimeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2000, () => {
            this._userInteracting = false;
            this._interactionTimeout = null;
            return GLib.SOURCE_REMOVE;
        });
    }

    _debounceSend(key, state, delayMs) {
        this._markInteracting();
        if (this._debounceTimers[key]) {
            GLib.source_remove(this._debounceTimers[key]);
            this._debounceTimers[key] = null;
        }
        this._debounceTimers[key] = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delayMs, () => {
            this._debounceTimers[key] = null;
            this._sendToLights(state);
            return GLib.SOURCE_REMOVE;
        });
    }

    _sendToLights(state) {
        for (const [, light] of this._client.lights)
            this._client.setState(light, state, null);
    }

    _pollState() {
        if (this._userInteracting) return;
        const first = this._client.lights.values().next().value;
        if (!first) return;

        this._client.getState(first, (state, err) => {
            if (err || !state || this._userInteracting) return;
            this._toggle.checked = !!state.on;
            this._indicator.visible = !!state.on;
            this._brightnessSlider.setValueSilent(state.brightness);
            this._temperatureSlider.setMiredSilent(state.temperature);
        });
    }

    _startDiscovery() {
        try {
            this._avahiServer = AvahiServerProxy(
                Gio.DBus.system,
                'org.freedesktop.Avahi',
                '/'
            );

            const [browserPath] = this._avahiServer.ServiceBrowserNewSync(
                AVAHI_IF_UNSPEC,
                AVAHI_PROTO_INET,
                ELG_SERVICE_TYPE,
                ELG_DOMAIN,
                0
            );

            // Listen for new services
            const newId = Gio.DBus.system.signal_subscribe(
                'org.freedesktop.Avahi',
                'org.freedesktop.Avahi.ServiceBrowser',
                'ItemNew',
                browserPath,
                null,
                Gio.DBusSignalFlags.NONE,
                (_conn, _sender, _path, _iface, _signal, params) => {
                    const [ifaceIdx, protocol, name, type, domain] =
                        params.recursiveUnpack();
                    this._resolveService(ifaceIdx, protocol, name, type, domain);
                }
            );
            this._signalIds.push(newId);

            // Listen for removed services
            const removeId = Gio.DBus.system.signal_subscribe(
                'org.freedesktop.Avahi',
                'org.freedesktop.Avahi.ServiceBrowser',
                'ItemRemove',
                browserPath,
                null,
                Gio.DBusSignalFlags.NONE,
                (_conn, _sender, _path, _iface, _signal, params) => {
                    const [, , name] = params.recursiveUnpack();
                    this._client.removeLight(name);
                    this._toggle.setDevices(this._client.lights);
                    if (this._client.lights.size === 0)
                        this._indicator.visible = false;
                }
            );
            this._signalIds.push(removeId);

            this._browserPath = browserPath;
        } catch (e) {
            log(`[KeyLight] Discovery error: ${e.message}`);
            this._toggle.subtitle = 'Discovery failed';
        }
    }

    _resolveService(ifaceIdx, protocol, name, type, domain) {
        try {
            const [, , , , , host, , address, port] =
                this._avahiServer.ResolveServiceSync(
                    ifaceIdx, protocol, name, type, domain,
                    AVAHI_PROTO_INET, 0
                );

            this._client.addLight(name, name, address, port);
            this._toggle.setDevices(this._client.lights);

            // Fetch initial state
            this._pollState();
        } catch (e) {
            log(`[KeyLight] Resolve error for ${name}: ${e.message}`);
        }
    }

    destroy() {
        if (this._pollTimerId) {
            GLib.source_remove(this._pollTimerId);
            this._pollTimerId = null;
        }

        if (this._interactionTimeout) {
            GLib.source_remove(this._interactionTimeout);
            this._interactionTimeout = null;
        }

        for (const key of Object.keys(this._debounceTimers)) {
            if (this._debounceTimers[key])
                GLib.source_remove(this._debounceTimers[key]);
        }
        this._debounceTimers = {};

        for (const id of this._signalIds)
            Gio.DBus.system.signal_unsubscribe(id);
        this._signalIds = [];

        this._client.destroy();

        this.quickSettingsItems.forEach(item => item.destroy());
        super.destroy();
    }
});

// ── Extension entry point ───────────────────────────────────────────
export default class KeyLightExtension extends Extension {
    enable() {
        this._indicator = new KeyLightIndicator(this);
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
    }

    disable() {
        this._indicator.destroy();
        this._indicator = null;
    }
}
