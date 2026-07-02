# Smart Home Web UI

Open web interface for the [sh-device-hub](../sh-device-hub) server. Plain HTML/CSS/JS — no build step, no npm.

The UI is served by the Rust core as static files from `sh-web-ui/public/`.

## Requirements

- [sh-device-hub](../sh-device-hub) running on the same machine or network
- Modern browser (Chrome, Safari, Firefox, mobile)

## Project layout

```
sh-web-ui/
└── public/
    ├── index.html    # page structure, scenario editor dialog
    ├── app.js        # devices, WebSocket, controls
    ├── scenarios.js  # scenario list and editor
    └── styles.css    # dark theme UI
```

## Run

The UI is **not** a standalone server. Start the core — it serves these files automatically:

```bash
cd ../sh-device-hub
cargo run
```

Default web root: `../sh-web-ui/public` (relative to `sh-device-hub/`).

Custom path:

```bash
WEB_DIR=/opt/smart-home/sh-web-ui/public ./target/release/smart-home-core
```

Open **http://\<server-ip\>:8080** from a phone or browser on the local network.

## Configuration

All settings are controlled by the core server, not the web app itself.

| Core variable | Default | Effect on UI |
|---------------|---------|--------------|
| `HTTP_PORT` | `8080` | URL port |
| `WEB_DIR` | `../sh-web-ui/public` | Which files are served |

The UI connects to the same host automatically:

- JSON-RPC → `POST /rpc`
- WebSocket → `ws://<host>/ws`

No extra config files in `web/`.

## Features

### Devices

- Live device list via WebSocket (no polling)
- Connection status indicator: **Live · connected**
- Rename device (✎ button) — saved on server in `data/device_meta.json`
- Per-type controls:
  - **PWM** — brightness slider, restart, factory reset
  - **DHT11** — temperature and humidity
  - **HRR** — presence (Detected / Clear)

### Scenarios

- Section **Сценарии** below the device list
- Create, edit, enable/disable, test, and delete scenarios
- Form editor + optional JSON mode
- Activity log for `action.fired` / `action.skipped` events

Typical presence → light scenario:

| Setting | Value |
|---------|-------|
| Trigger | `field_change`, device HRR, field `presence`, edge **Стало true** |
| Conditions | none (optional) |
| Action | PWM `setLevel`, level 255 |

Turn-off scenario: same trigger field, edge **Стало false**, level 0.

## API used by the UI

The frontend talks only to the core server:

```javascript
// JSON-RPC
fetch('/rpc', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'devices.list',
    params: {},
  }),
});

// WebSocket
const ws = new WebSocket(`ws://${location.host}/ws`);
```

Methods used: `devices.list`, `devices.setName`, `device.command`, `actions.*`.

Full API reference: [sh-device-hub/README.md](../sh-device-hub/README.md#api).

## Deploy to another machine

Copy the `sh-web-ui/public/` folder together with the core binary:

```
/opt/smart-home/
├── sh-device-hub/target/release/smart-home-core
├── sh-web-ui/public/
└── data/
```

Start core with:

```bash
WEB_DIR=/opt/smart-home/sh-web-ui/public \
DATA_DIR=/opt/smart-home/data \
./smart-home-core
```

No separate web server (nginx, etc.) is required unless you want HTTPS or a reverse proxy.

### Optional: nginx in front

```nginx
server {
    listen 80;
    server_name smart-home.local;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
```

WebSocket upgrades must be forwarded for live updates to work.

## Development

Edit files in `public/` directly. Refresh the browser to see changes — no bundler.

After editing, restart core only if you changed server-side code; static files are read from disk on each request.

Use browser DevTools → Network / Console for RPC and WebSocket debugging.

## Verify

1. Core is running: `curl -s http://127.0.0.1:8080/ | head -3`
2. Open UI in browser — header shows **Live · connected**
3. Devices appear within a few seconds if ESP modules report to the server UDP port

If the page loads but shows no devices, check that ESP devices send status to the core UDP port (`3000` by default). See [sh-device-hub/README.md](../sh-device-hub/README.md#device-setup).

## Related

- [sh-device-hub](../sh-device-hub) — Rust server, API, scenario engine
- [sh-dht-11](../sh-dht-11) — temperature/humidity sensor firmware
- [sh-pwm-01](../sh-pwm-01) — dimmer firmware
- [sh-hrr-01](../sh-hrr-01) — presence sensor firmware
