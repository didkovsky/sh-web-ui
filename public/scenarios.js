const scenariosState = {
  actions: [],
  editing: null,
};

function deviceOptions(selectedId = '') {
  const list = [...window.devicesMap.values()];
  if (!list.length) {
    return '<option value="">— нет устройств —</option>';
  }
  return list
    .map((d) => {
      const label = d.displayName || d.name || `${d.typeLabel} · ${d.devId.split('-')[0]}`;
      const selected = d.devId === selectedId ? ' selected' : '';
      return `<option value="${escapeHtml(d.devId)}"${selected}>${escapeHtml(label)}</option>`;
    })
    .join('');
}

function fieldsForDevice(devId) {
  const device = window.devicesMap.get(devId);
  if (!device?.status || typeof device.status !== 'object') {
    return ['temperature', 'humidity', 'level', 'presence'];
  }
  return Object.keys(device.status);
}

function fieldOptions(devId, selected = '') {
  const fields = fieldsForDevice(devId);
  return fields
    .map((f) => `<option value="${escapeHtml(f)}"${f === selected ? ' selected' : ''}>${escapeHtml(f)}</option>`)
    .join('');
}

function blankAction() {
  const all = [...window.devicesMap.values()];
  const sensor = all.find((d) => d.devType === 'HRR') || all.find((d) => d.devType === 'DHT11') || all[0];
  const actuator = all.find((d) => d.devType === 'PWM') || all[0];

  return {
    id: `action-${Date.now().toString(36)}`,
    name: 'Свет при присутствии',
    enabled: true,
    version: 1,
    trigger: {
      type: 'field_change',
      ref: {
        deviceId: sensor?.devId || '',
        field: sensor?.devType === 'HRR' ? 'presence' : sensor?.status?.temperature !== undefined ? 'temperature' : 'level',
      },
      edge: 'false_to_true',
    },
    conditions: { all: [] },
    then: [
      {
        type: 'device.command',
        deviceId: actuator?.devId || '',
        command: 'setLevel',
        params: { level: 200, fadeMs: 500 },
      },
    ],
    cooldownMs: 5000,
    debounceMs: null,
  };
}

function initScenarios() {
  const createBtn = document.getElementById('scenario-create-btn');
  const dialog = document.getElementById('scenario-dialog');
  const form = document.getElementById('scenario-form');
  const cancelBtn = document.getElementById('scenario-cancel-btn');
  const jsonToggle = document.getElementById('scenario-json-toggle');
  const jsonArea = document.getElementById('scenario-json');
  const formFields = document.getElementById('scenario-form-fields');

  createBtn.addEventListener('click', () => openScenarioEditor(blankAction()));
  cancelBtn.addEventListener('click', () => dialog.close());
  form.addEventListener('submit', onScenarioSubmit);

  jsonToggle.addEventListener('click', () => {
    const showJson = jsonArea.hidden;
    jsonArea.hidden = !showJson;
    formFields.hidden = showJson;
    jsonToggle.textContent = showJson ? 'Форма' : 'JSON';
    if (showJson && scenariosState.editing) {
      jsonArea.value = JSON.stringify(scenariosState.editing, null, 2);
    }
  });

  dialog.addEventListener('close', () => {
    scenariosState.editing = null;
    jsonArea.hidden = true;
    formFields.hidden = false;
    jsonToggle.textContent = 'JSON';
  });

  document.getElementById('scenario-add-condition').addEventListener('click', () => {
    const container = document.getElementById('scenario-conditions');
    const hint = container.querySelector('.conditions-hint');
    if (hint) {
      hint.remove();
    }
    addConditionRow();
  });

  document.getElementById('scenario-trigger-device').addEventListener('change', (e) => {
    const fieldSelect = document.getElementById('scenario-trigger-field');
    fieldSelect.innerHTML = fieldOptions(e.target.value);
  });
}

function openScenarioEditor(action) {
  scenariosState.editing = structuredClone(action);
  const isNew = !scenariosState.actions.find((a) => a.id === action.id);
  const dialog = document.getElementById('scenario-dialog');
  fillScenarioForm(scenariosState.editing, isNew);
  document.getElementById('scenario-dialog-title').textContent = isNew
    ? 'Новый сценарий'
    : 'Редактировать сценарий';
  dialog.showModal();
}

function fillScenarioForm(action, isNew = false) {
  const idInput = document.getElementById('scenario-id');
  idInput.value = action.id || '';
  idInput.readOnly = !isNew;
  document.getElementById('scenario-name').value = action.name || '';
  document.getElementById('scenario-enabled').checked = action.enabled !== false;
  document.getElementById('scenario-cooldown').value = action.cooldownMs ?? '';
  document.getElementById('scenario-debounce').value = action.debounceMs ?? '';

  const triggerType = action.trigger?.type || 'field_change';
  document.getElementById('scenario-trigger-type').value = triggerType;

  const triggerDevice = document.getElementById('scenario-trigger-device');
  triggerDevice.innerHTML = deviceOptions(action.trigger?.ref?.deviceId || action.trigger?.deviceId || '');
  triggerDevice.value = action.trigger?.ref?.deviceId || action.trigger?.deviceId || '';

  const fieldSelect = document.getElementById('scenario-trigger-field');
  const devId = triggerDevice.value;
  fieldSelect.innerHTML = fieldOptions(devId, action.trigger?.ref?.field || '');
  fieldSelect.value = action.trigger?.ref?.field || '';

  document.getElementById('scenario-trigger-edge').value = action.trigger?.edge || 'any';

  const thenStep = action.then?.[0] || {};
  const thenDevice = document.getElementById('scenario-then-device');
  thenDevice.innerHTML = deviceOptions(thenStep.deviceId || '');
  thenDevice.value = thenStep.deviceId || '';
  document.getElementById('scenario-then-command').value = thenStep.command || 'setLevel';
  document.getElementById('scenario-then-level').value = thenStep.params?.level ?? 200;

  renderConditionRows(action.conditions);

  toggleTriggerFields(triggerType);
  document.getElementById('scenario-trigger-type').onchange = (e) => toggleTriggerFields(e.target.value);
}

function toggleTriggerFields(type) {
  const fieldBlock = document.getElementById('scenario-trigger-field-block');
  const edgeBlock = document.getElementById('scenario-trigger-edge-block');
  const showField = type === 'field_change';
  fieldBlock.hidden = !showField;
  edgeBlock.hidden = !showField;
}

function renderConditionRows(conditions) {
  const container = document.getElementById('scenario-conditions');
  container.innerHTML = '';

  const items = conditions?.all || conditions?.any || [];
  if (!items.length) {
    container.innerHTML = '<p class="conditions-hint">Нет дополнительных условий — сценарий сработает только по триггеру.</p>';
    return;
  }

  for (const item of items) {
    addConditionRow(item);
  }
}

function addConditionRow(condition = null) {
  const container = document.getElementById('scenario-conditions');
  const row = document.createElement('div');
  row.className = 'condition-row';

  const leftType = condition?.left?.system ? 'system' : 'device';
  const leftDevice = condition?.left?.device || '';
  const leftField = condition?.left?.field || 'temperature';
  const leftSystem = condition?.left?.system || 'hour';
  const op = condition?.op || 'gte';
  const literal = condition?.right?.literal ?? 0;

  row.innerHTML = `
    <select class="cond-left-type" aria-label="Тип источника">
      <option value="device"${leftType === 'device' ? ' selected' : ''}>Устройство</option>
      <option value="system"${leftType === 'system' ? ' selected' : ''}>Система</option>
    </select>
    <select class="cond-device" aria-label="Устройство"${leftType === 'system' ? ' hidden' : ''}>
      ${deviceOptions(leftDevice)}
    </select>
    <select class="cond-field" aria-label="Поле"${leftType === 'system' ? ' hidden' : ''}>
      ${fieldOptions(leftDevice, leftField)}
    </select>
    <select class="cond-system" aria-label="Система"${leftType === 'device' ? ' hidden' : ''}>
      <option value="hour"${leftSystem === 'hour' ? ' selected' : ''}>Час</option>
      <option value="minute"${leftSystem === 'minute' ? ' selected' : ''}>Минута</option>
    </select>
    <select class="cond-op" aria-label="Оператор">
      <option value="eq"${op === 'eq' ? ' selected' : ''}>=</option>
      <option value="ne"${op === 'ne' ? ' selected' : ''}>≠</option>
      <option value="lt"${op === 'lt' ? ' selected' : ''}>&lt;</option>
      <option value="lte"${op === 'lte' ? ' selected' : ''}>≤</option>
      <option value="gt"${op === 'gt' ? ' selected' : ''}>&gt;</option>
      <option value="gte"${op === 'gte' ? ' selected' : ''}>≥</option>
    </select>
    <input class="cond-value" type="number" value="${literal}" aria-label="Значение" />
    <button type="button" class="cond-remove" title="Удалить">×</button>
  `;

  const leftTypeSelect = row.querySelector('.cond-left-type');
  leftTypeSelect.addEventListener('change', () => {
    const isDevice = leftTypeSelect.value === 'device';
    row.querySelector('.cond-device').hidden = !isDevice;
    row.querySelector('.cond-field').hidden = !isDevice;
    row.querySelector('.cond-system').hidden = isDevice;
  });

  row.querySelector('.cond-device').addEventListener('change', (e) => {
    row.querySelector('.cond-field').innerHTML = fieldOptions(e.target.value);
  });

  row.querySelector('.cond-remove').addEventListener('click', () => {
    row.remove();
    if (!container.querySelector('.condition-row')) {
      container.innerHTML = '<p class="conditions-hint">Нет дополнительных условий — сценарий сработает только по триггеру.</p>';
    }
  });

  container.append(row);
}

function readScenarioFromForm() {
  const jsonArea = document.getElementById('scenario-json');
  if (!jsonArea.hidden) {
    return JSON.parse(jsonArea.value);
  }

  const triggerType = document.getElementById('scenario-trigger-type').value;
  const triggerDevice = document.getElementById('scenario-trigger-device').value;

  let trigger;
  if (triggerType === 'device_online') {
    trigger = { type: 'device_online', deviceId: triggerDevice };
  } else {
    trigger = {
      type: 'field_change',
      ref: {
        deviceId: triggerDevice,
        field: document.getElementById('scenario-trigger-field').value,
      },
      edge: document.getElementById('scenario-trigger-edge').value,
    };
  }

  const conditionRows = [...document.querySelectorAll('#scenario-conditions .condition-row')];
  const conditions = {
    all: conditionRows.map((row) => {
      const isDevice = row.querySelector('.cond-left-type').value === 'device';
      const left = isDevice
        ? {
            device: row.querySelector('.cond-device').value,
            field: row.querySelector('.cond-field').value,
          }
        : { system: row.querySelector('.cond-system').value };

      return {
        op: row.querySelector('.cond-op').value,
        left,
        right: { literal: Number(row.querySelector('.cond-value').value) },
      };
    }),
  };

  const thenDevice = document.getElementById('scenario-then-device').value;
  const command = document.getElementById('scenario-then-command').value;
  const level = Number(document.getElementById('scenario-then-level').value);

  const action = {
    id: document.getElementById('scenario-id').value.trim(),
    name: document.getElementById('scenario-name').value.trim(),
    enabled: document.getElementById('scenario-enabled').checked,
    version: 1,
    trigger,
    conditions,
    then: [
      {
        type: 'device.command',
        deviceId: thenDevice,
        command,
        params: command === 'setLevel' ? { level, fadeMs: 500 } : {},
      },
    ],
  };

  const cooldown = document.getElementById('scenario-cooldown').value;
  const debounce = document.getElementById('scenario-debounce').value;
  if (cooldown !== '') action.cooldownMs = Number(cooldown);
  if (debounce !== '') action.debounceMs = Number(debounce);

  return action;
}

async function onScenarioSubmit(event) {
  event.preventDefault();
  try {
    const action = readScenarioFromForm();
    const { action: saved } = await window.appRpc('actions.upsert', action);
    upsertScenario(saved);
    document.getElementById('scenario-dialog').close();
  } catch (err) {
    alert(err.message);
  }
}

function upsertScenario(action) {
  const idx = scenariosState.actions.findIndex((a) => a.id === action.id);
  if (idx >= 0) {
    scenariosState.actions[idx] = action;
  } else {
    scenariosState.actions.push(action);
  }
  renderScenarioList(scenariosState.actions);
}

function renderScenarioList(actions) {
  scenariosState.actions = actions;
  const section = document.getElementById('actions-section');
  const list = document.getElementById('actions-list');
  section.hidden = false;

  if (!actions.length) {
    list.innerHTML = '<p class="empty">Сценариев пока нет. Нажмите «Новый сценарий».</p>';
    return;
  }

  list.innerHTML = '';
  for (const action of actions) {
    const card = document.createElement('article');
    card.className = `action-card${action.enabled ? '' : ' disabled'}`;

    const trigger = action.trigger?.type || 'unknown';
    const triggerLabel =
      trigger === 'field_change'
        ? `${action.trigger.ref?.field || '?'} (${action.trigger.edge || 'any'})`
        : 'device online';

    card.innerHTML = `
      <div class="action-card-head">
        <div>
          <h3 class="action-name">${escapeHtml(action.name)}</h3>
          <p class="action-meta">${escapeHtml(action.id)} · ${action.enabled ? 'вкл' : 'выкл'} · ${escapeHtml(triggerLabel)}</p>
        </div>
        <label class="toggle" title="${action.enabled ? 'Выключить' : 'Включить'}">
          <input type="checkbox" ${action.enabled ? 'checked' : ''} data-action-id="${escapeHtml(action.id)}" />
          <span class="toggle-track"></span>
        </label>
      </div>
      <div class="action-card-buttons">
        <button type="button" class="primary" data-edit="${escapeHtml(action.id)}">Изменить</button>
        <button type="button" data-test="${escapeHtml(action.id)}">Проверить</button>
        <button type="button" class="danger" data-delete="${escapeHtml(action.id)}">Удалить</button>
      </div>
    `;

    card.querySelector('[data-edit]').addEventListener('click', () => openScenarioEditor(action));

    card.querySelector('[data-test]').addEventListener('click', async () => {
      try {
        const { result } = await window.appRpc('actions.test', { id: action.id });
        const msg = result.conditionsMet
          ? 'Условия выполняются — сценарий сработал бы сейчас.'
          : `Условия не выполняются: ${result.skipReason || 'проверьте настройки'}`;
        alert(msg);
      } catch (err) {
        alert(err.message);
      }
    });

    card.querySelector('[data-delete]').addEventListener('click', async () => {
      if (!confirm(`Удалить сценарий «${action.name}»?`)) return;
      try {
        await window.appRpc('actions.delete', { id: action.id });
        scenariosState.actions = scenariosState.actions.filter((a) => a.id !== action.id);
        renderScenarioList(scenariosState.actions);
      } catch (err) {
        alert(err.message);
      }
    });

    card.querySelector('input[type="checkbox"]').addEventListener('change', async (e) => {
      const method = e.target.checked ? 'actions.enable' : 'actions.disable';
      try {
        const { action: updated } = await window.appRpc(method, { id: action.id });
        upsertScenario(updated);
      } catch (err) {
        e.target.checked = !e.target.checked;
        alert(err.message);
      }
    });

    list.append(card);
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

window.initScenarios = initScenarios;
window.renderScenarioList = renderScenarioList;
