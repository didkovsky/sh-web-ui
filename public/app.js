const app = document.getElementById('app');
const connectionStatus = document.getElementById('connection-status');
const template = document.getElementById('device-card-template');

let requestId = 1;
let ws = null;
let reconnectTimer = null;

const STATUS_SYNC_DELAY_MS = 900;
const COMMAND_THROTTLE_MS = 50;
const SLIDER_FADE_MS = 300;
const RECONNECT_MS = 2000;

const devices = new Map();
window.devicesMap = devices;
const deviceUi = new Map();
const actionLog = [];
const MAX_ACTION_LOG = 20;

const actionLogEl = document.getElementById('action-log');

function wsUrl() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${location.host}/ws`;
}

async function rpc(method, params = {}) {
  const response = await fetch('/rpc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: requestId++,
      method,
      params,
    }),
  });

  const data = await response.json();
  if (data.error) {
    throw new Error(data.error.message);
  }
  return data.result;
}

window.appRpc = rpc;

async function sendCommand(devId, command, params) {
  return rpc('device.command', { devId, command, params });
}

function shortId(devId) {
  return devId.split('-')[0];
}

function setConnectionState(state) {
  connectionStatus.classList.remove('connected', 'disconnected');
  if (state === 'connected') {
    connectionStatus.textContent = 'Live · connected';
    connectionStatus.classList.add('connected');
  } else if (state === 'connecting') {
    connectionStatus.textContent = 'Connecting…';
  } else {
    connectionStatus.textContent = 'Disconnected · retrying…';
    connectionStatus.classList.add('disconnected');
  }
}

function connectWebSocket() {
  if (ws) {
    ws.onclose = null;
    ws.close();
  }

  setConnectionState('connecting');
  ws = new WebSocket(wsUrl());

  ws.onopen = () => {
    setConnectionState('connected');
  };

  ws.onmessage = ({ data }) => {
    let msg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    handleWsMessage(msg);
  };

  ws.onclose = () => {
    setConnectionState('disconnected');
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connectWebSocket, RECONNECT_MS);
  };

  ws.onerror = () => {
    ws.close();
  };
}

function handleWsMessage(msg) {
  switch (msg.type) {
    case 'snapshot':
      renderAllDevices(msg.payload.devices || []);
      renderScenarioList(msg.payload.actions || []);
      break;
    case 'device.state':
    case 'device.online':
      upsertDevice(msg.payload);
      break;
    case 'device.offline':
      markDeviceOffline(msg.payload);
      break;
    case 'device.meta':
      updateDeviceMeta(msg.payload);
      break;
    case 'action.fired':
      pushActionLog('fired', msg.payload);
      break;
    case 'action.skipped':
      pushActionLog('skipped', msg.payload);
      break;
    default:
      break;
  }
}

function pushActionLog(kind, payload) {
  actionLog.unshift({
    kind,
    payload,
    at: new Date(),
  });
  if (actionLog.length > MAX_ACTION_LOG) {
    actionLog.length = MAX_ACTION_LOG;
  }
  renderActionLog();
}

function renderActionLog() {
  if (!actionLog.length) {
    actionLogEl.innerHTML = '<p class="empty">No scenario activity yet.</p>';
    return;
  }

  actionLogEl.innerHTML = '';
  for (const entry of actionLog) {
    const el = document.createElement('div');
    el.className = `action-log-entry ${entry.kind}`;

    const time = entry.at.toLocaleTimeString();
    if (entry.kind === 'fired') {
      const cmds = (entry.payload.commands || [])
        .map((c) => `${shortId(c.deviceId)}.${c.command}`)
        .join(', ');
      el.innerHTML = `
        <span class="action-log-time">${time}</span>
        <strong>${escapeHtml(entry.payload.actionName || entry.payload.actionId)}</strong> fired
        ${cmds ? `→ ${escapeHtml(cmds)}` : ''}
      `;
    } else {
      el.innerHTML = `
        <span class="action-log-time">${time}</span>
        <strong>${escapeHtml(entry.payload.actionName || entry.payload.actionId)}</strong> skipped: ${escapeHtml(entry.payload.reason || '')}
      `;
    }
    actionLogEl.append(el);
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderAllDevices(list) {
  devices.clear();

  if (!list.length) {
    deviceUi.clear();
    app.innerHTML = '<p class="empty">No devices yet. Power on a device configured to report to this server.</p>';
    return;
  }

  for (const device of list) {
    devices.set(device.devId, device);
  }

  const empty = app.querySelector('.empty');
  if (empty) {
    app.innerHTML = '';
  }

  const seen = new Set();
  for (const device of list) {
    seen.add(device.devId);
    getOrCreateCard(device);
  }

  for (const card of app.querySelectorAll('.device-card')) {
    if (!seen.has(card.dataset.devId)) {
      deviceUi.delete(card.dataset.devId);
      card.remove();
    }
  }
}

function upsertDevice(device) {
  devices.set(device.devId, device);
  getOrCreateCard(device);
}

function markDeviceOffline(payload) {
  const device = devices.get(payload.devId);
  if (!device) {
    return;
  }

  device.online = false;
  device.displayName = payload.displayName || device.displayName;
  device.name = payload.name ?? device.name;
  updateDeviceCard(getOrCreateCard(device), device);
}

function updateDeviceMeta(payload) {
  const device = devices.get(payload.devId);
  if (!device) {
    return;
  }

  device.name = payload.meta?.name ?? device.name;
  device.displayName = payload.displayName || device.displayName;

  const card = app.querySelector(`[data-dev-id="${payload.devId}"]`);
  if (card) {
    updateDeviceCard(card, device);
  }
}

async function renameDevice(devId, currentName) {
  const next = prompt('Device name:', currentName || '');
  if (next === null) {
    return;
  }

  try {
    await rpc('devices.setName', { devId, name: next });
  } catch (err) {
    alert(err.message);
  }
}

function canSyncSlider(ui) {
  return !ui.dragging && Date.now() >= ui.syncAfter;
}

function scheduleStatusSync(devId) {
  const ui = deviceUi.get(devId);
  if (!ui) {
    return;
  }
  ui.syncAfter = Date.now() + STATUS_SYNC_DELAY_MS;
}

function queueSliderCommand(devId, level) {
  const ui = deviceUi.get(devId);
  if (!ui) {
    return;
  }

  scheduleStatusSync(devId);
  clearTimeout(ui.sendTimer);
  ui.sendTimer = setTimeout(async () => {
    try {
      await sendCommand(devId, 'setLevel', { level, fadeMs: SLIDER_FADE_MS });
    } catch (err) {
      console.error(err);
    }
  }, COMMAND_THROTTLE_MS);
}

function flushSliderCommand(devId) {
  const ui = deviceUi.get(devId);
  if (!ui) {
    return;
  }

  clearTimeout(ui.sendTimer);
  const level = Number(ui.slider.value);
  scheduleStatusSync(devId);
  sendCommand(devId, 'setLevel', { level, fadeMs: SLIDER_FADE_MS }).catch((err) => {
    console.error(err);
  });
}

function updateSliderFromStatus(devId, serverLevel) {
  const ui = deviceUi.get(devId);
  if (!ui || !canSyncSlider(ui)) {
    return;
  }

  ui.slider.value = String(serverLevel);
  ui.valueLabel.textContent = String(serverLevel);
}

function bindSlider(devId, slider, valueLabel) {
  const ui = {
    slider,
    valueLabel,
    dragging: false,
    syncAfter: 0,
    sendTimer: null,
  };
  deviceUi.set(devId, ui);

  const onStart = () => {
    ui.dragging = true;
    scheduleStatusSync(devId);
  };

  const onEnd = () => {
    ui.dragging = false;
    flushSliderCommand(devId);
  };

  slider.addEventListener('pointerdown', onStart);
  slider.addEventListener('pointerup', onEnd);
  slider.addEventListener('pointercancel', onEnd);
  slider.addEventListener('lostpointercapture', onEnd);

  slider.addEventListener('input', () => {
    valueLabel.textContent = slider.value;
    queueSliderCommand(devId, Number(slider.value));
  });
}

function createPwmControls(card, device) {
  const controls = card.querySelector('.device-controls');
  controls.innerHTML = '';

  const block = document.createElement('div');
  block.className = 'control-block';

  const label = document.createElement('div');
  label.className = 'control-label';
  label.innerHTML = '<span>Brightness</span><span class="control-value"></span>';

  const valueLabel = label.querySelector('.control-value');
  valueLabel.textContent = String(device.status.level);

  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '255';
  slider.value = String(device.status.level);
  slider.disabled = !device.online;

  block.append(label, slider);
  controls.append(block);
  bindSlider(device.devId, slider, valueLabel);
}

function updatePwmControls(device) {
  const ui = deviceUi.get(device.devId);
  if (!ui) {
    return;
  }

  ui.slider.disabled = !device.online;
  updateSliderFromStatus(device.devId, device.status.level);
}

function createDhtControls(card, device) {
  const controls = card.querySelector('.device-controls');
  controls.innerHTML = `
    <div class="sensor-grid">
      <div class="sensor-reading">
        <span class="sensor-label">Temperature</span>
        <span class="sensor-value" data-field="temperature">—</span>
      </div>
      <div class="sensor-reading">
        <span class="sensor-label">Humidity</span>
        <span class="sensor-value" data-field="humidity">—</span>
      </div>
    </div>
  `;
  updateDhtControls(card, device);
}

function updateDhtControls(card, device) {
  const temp = card.querySelector('[data-field="temperature"]');
  const hum = card.querySelector('[data-field="humidity"]');
  if (!temp || !hum) {
    return;
  }

  if (device.online && Number.isFinite(device.status.temperature)) {
    temp.textContent = `${device.status.temperature.toFixed(1)} °C`;
  } else {
    temp.textContent = '—';
  }

  if (device.online && Number.isFinite(device.status.humidity)) {
    hum.textContent = `${device.status.humidity.toFixed(1)} %`;
  } else {
    hum.textContent = '—';
  }
}

function createHrrControls(card, device) {
  const controls = card.querySelector('.device-controls');
  controls.innerHTML = `
    <div class="sensor-reading presence-reading">
      <span class="sensor-label">Presence</span>
      <span class="sensor-value presence-value" data-field="presence">—</span>
    </div>
  `;
  updateHrrControls(card, device);
}

function updateHrrControls(card, device) {
  const el = card.querySelector('[data-field="presence"]');
  if (!el) {
    return;
  }

  if (!device.online) {
    el.textContent = '—';
    el.classList.remove('present', 'absent');
    return;
  }

  const present = Boolean(device.status.presence);
  el.textContent = present ? 'Detected' : 'Clear';
  el.classList.toggle('present', present);
  el.classList.toggle('absent', !present);
}

function renderDeviceControls(card, device) {
  if (device.devType === 'PWM') {
    if (!deviceUi.has(device.devId)) {
      createPwmControls(card, device);
    } else {
      updatePwmControls(device);
    }
    return;
  }

  if (device.devType === 'DHT11') {
    if (!card.querySelector('.sensor-grid')) {
      createDhtControls(card, device);
    } else {
      updateDhtControls(card, device);
    }
    return;
  }

  if (device.devType === 'HRR') {
    if (!card.querySelector('.presence-reading')) {
      createHrrControls(card, device);
    } else {
      updateHrrControls(card, device);
    }
  }
}

function renderDeviceActions(card, device) {
  const actions = card.querySelector('.device-actions');
  if (actions.dataset.bound === device.devId) {
    return;
  }

  actions.innerHTML = '';
  actions.dataset.bound = device.devId;

  const restartBtn = document.createElement('button');
  restartBtn.className = 'primary';
  restartBtn.textContent = 'Restart';
  restartBtn.disabled = !device.online;
  restartBtn.addEventListener('click', async () => {
    if (!confirm('Restart the device?')) return;
    try {
      await sendCommand(device.devId, 'restart');
    } catch (err) {
      alert(err.message);
    }
  });

  const resetBtn = document.createElement('button');
  resetBtn.className = 'danger';
  resetBtn.textContent = 'Factory reset';
  resetBtn.disabled = !device.online;
  resetBtn.addEventListener('click', async () => {
    if (!confirm('Reset WiFi settings and enter setup mode?')) return;
    try {
      await sendCommand(device.devId, 'resetConfig');
    } catch (err) {
      alert(err.message);
    }
  });

  actions.append(restartBtn, resetBtn);
}

function updateDeviceCard(card, device) {
  card.dataset.devId = device.devId;
  card.querySelector('.device-title').textContent = device.displayName || device.name || `${device.typeLabel} · ${shortId(device.devId)}`;
  card.querySelector('.device-subtitle').textContent = `${device.typeLabel} · ${shortId(device.devId)}`;
  card.querySelector('.device-meta').textContent = `${device.address}:${device.port} · ${device.devId}`;

  const badge = card.querySelector('.status-badge');
  badge.textContent = device.online ? 'Online' : 'Offline';
  badge.classList.remove('online', 'offline');
  badge.classList.add(device.online ? 'online' : 'offline');

  renderDeviceControls(card, device);
  renderDeviceActions(card, device);

  for (const btn of card.querySelectorAll('.device-actions button')) {
    btn.disabled = !device.online;
  }
}

function getOrCreateCard(device) {
  let card = app.querySelector(`[data-dev-id="${device.devId}"]`);
  if (!card) {
    card = template.content.firstElementChild.cloneNode(true);
    card.querySelector('.rename-btn').addEventListener('click', () => {
      const current = devices.get(device.devId);
      renameDevice(device.devId, current?.name || current?.displayName || '');
    });
    renderDeviceActions(card, device);
    app.append(card);
  }
  updateDeviceCard(card, device);
  return card;
}

connectWebSocket();
initScenarios();
loadScenariosFallback();

async function loadScenariosFallback() {
  try {
    const { actions } = await rpc('actions.list');
    renderScenarioList(actions || []);
  } catch {
    renderScenarioList([]);
  }
}
