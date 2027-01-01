(function () {
  var THEME_OPTIONS = [
    { value: 'dark', label: 'Dark' },
    { value: 'spring', label: 'Spring' },
    { value: 'summer', label: 'Summer' },
    { value: 'autumn', label: 'Autumn' },
    { value: 'winter', label: 'Winter' }
  ];

  var TEXT_SIZE_OPTIONS = [
    { value: 'small', label: 'Small' },
    { value: 'medium', label: 'Medium' },
    { value: 'large', label: 'Large' }
  ];
  var refreshGeminiKeyStatusOnShow = null;

  window.addEventListener('pageshow', function () {
    if (refreshGeminiKeyStatusOnShow) {
      refreshGeminiKeyStatusOnShow().catch(function (error) {
        window.KaPUI.ShowAlert({
          title: 'Gemini key status unavailable',
          message: error && error.message ? error.message : 'Could not read the Gemini key storage status.'
        });
      });
    }
  });

  async function renderInto(container, hooks) {
    var section = document.createElement('section');
    section.className = 'settings-shell';

    var header = document.createElement('div');
    header.className = 'detail-header settings-header';

    if (hooks && typeof hooks.onBack === 'function') {
      var backButton = document.createElement('button');
      backButton.type = 'button';
      backButton.className = 'detail-back-button';
      backButton.textContent = '\u2190 Back';
      backButton.addEventListener('click', hooks.onBack);
      header.appendChild(backButton);
    }

    var heading = document.createElement('h2');
    heading.className = 'detail-title';
    heading.textContent = 'Settings';
    header.appendChild(heading);

    var rightSpacer = document.createElement('div');
    rightSpacer.className = 'detail-actions settings-header-spacer';
    rightSpacer.setAttribute('aria-hidden', 'true');
    header.appendChild(rightSpacer);

    section.appendChild(header);

    var body = document.createElement('div');
    body.className = 'settings-body';
    body.appendChild(buildThemeRow());
    body.appendChild(buildTextSizeRow());
    if (isGeminiPreviewEnabled()) {
      body.appendChild(await buildGeminiKeyRow());
      body.appendChild(buildGeminiGuidance());
    }
    body.appendChild(buildImportExportRow());

    section.appendChild(body);

    container.replaceChildren(section);
  }

  function isGeminiPreviewEnabled() {
    var hostname = String(window.location && window.location.hostname || '').toLowerCase();
    return window.KaPDB.isAiRecipeTest || hostname === 'kap-dev.ignyos.com';
  }

  async function buildGeminiKeyRow() {
    var row = document.createElement('div');
    row.className = 'settings-row settings-ai-key-row';

    var info = document.createElement('div');
    var label = document.createElement('span');
    label.className = 'settings-row-label';
    label.textContent = 'Gemini API key';
    info.appendChild(label);
    var status = document.createElement('p');
    status.className = 'settings-ai-key-status';
    info.appendChild(status);
    row.appendChild(info);

    var actions = document.createElement('div');
    actions.className = 'settings-inline-actions';
    var saveButton = makeKeyActionButton('Save encrypted key');
    var unlockButton = makeKeyActionButton('Unlock saved key');
    var removeButton = makeKeyActionButton('Remove saved key', 'settings-action-button settings-action-button--danger');
    actions.appendChild(saveButton);
    actions.appendChild(unlockButton);
    actions.appendChild(removeButton);
    row.appendChild(actions);

    async function refreshStatus() {
      var hasSaved = await window.KaPAiKeyVault.hasSavedKey();
      var unlocked = window.KaPAiKeyVault.isUnlocked();
      status.textContent = hasSaved
        ? (window.KaPAiKeyVault.isSavedKeyUnlocked()
          ? 'Saved key is unlocked for this tab.'
          : (unlocked ? 'A one-session key is active; the saved key is locked.' : 'Saved key is locked.'))
        : (unlocked ? 'A one-session key is active for this tab.' : 'No saved key.');
      saveButton.textContent = hasSaved ? 'Replace saved key' : 'Save encrypted key';
      unlockButton.textContent = unlocked ? 'Lock key' : 'Unlock saved key';
      unlockButton.disabled = !hasSaved && !unlocked;
      removeButton.hidden = !hasSaved;
    }
    refreshGeminiKeyStatusOnShow = refreshStatus;

    saveButton.addEventListener('click', function () {
      runKeyAction(saveButton, async function () {
        var values = await showKeyForm('Save Gemini API key', 'The key will be encrypted in this browser using a password you choose. KAP does not store the password. Replacing a saved key overwrites it.', [
          { name: 'apiKey', label: 'Gemini API key', type: 'password', autocomplete: 'off' },
          { name: 'password', label: 'Storage password', type: 'password', autocomplete: 'new-password' },
          { name: 'confirmation', label: 'Confirm storage password', type: 'password', autocomplete: 'new-password' }
        ], 'Save encrypted key');
        if (!values) return;
        try {
          if (!values.apiKey.trim()) throw new Error('Enter a Gemini API key.');
          if (!values.password) throw new Error('Enter a password to protect the saved key.');
          if (values.password !== values.confirmation) throw new Error('The passwords do not match. Try again.');
          await window.KaPAiKeyVault.saveEncryptedKey(values.apiKey, values.password);
          await refreshStatus();
          await window.KaPUI.ShowAlert({
            title: 'Gemini key saved',
            message: 'The key is encrypted in this browser and is now unlocked for this tab. The password is not retained. If you forget it, remove the saved key and enter your API key again.'
          });
        } finally {
          values.apiKey = '';
          values.password = '';
          values.confirmation = '';
        }
      });
    });

    unlockButton.addEventListener('click', function () {
      runKeyAction(unlockButton, async function () {
        if (window.KaPAiKeyVault.isUnlocked()) {
          window.KaPAiKeyVault.lock();
          await refreshStatus();
          return;
        }
        var values = await showKeyForm('Unlock saved Gemini key', 'Enter the password used when you saved the key. KAP does not retain the password.', [
          { name: 'password', label: 'Storage password', type: 'password', autocomplete: 'current-password' }
        ], 'Unlock');
        if (!values) return;
        try {
          await window.KaPAiKeyVault.unlock(values.password);
          await refreshStatus();
        } finally {
          values.password = '';
        }
      });
    });

    removeButton.addEventListener('click', function () {
      runKeyAction(removeButton, async function () {
        var confirmed = await window.KaPUI.ShowConfirm({
          title: 'Remove saved Gemini key?',
          message: 'This removes the encrypted key and locks any key currently active in this tab. You can enter your API key again afterward.',
          confirmLabel: 'Remove key',
          isDanger: true
        });
        if (!confirmed) return;
        await window.KaPAiKeyVault.removeSavedKey();
        await refreshStatus();
      });
    });

    await refreshStatus();
    return row;
  }

  function makeKeyActionButton(text, className) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = className || 'settings-action-button';
    button.textContent = text;
    return button;
  }

  async function runKeyAction(button, action) {
    button.disabled = true;
    try {
      await action();
    } catch (error) {
      await window.KaPUI.ShowAlert({
        title: 'Gemini key action failed',
        message: error && error.message ? error.message : 'Could not update the Gemini API key. Check browser storage and try again.'
      });
    } finally {
      button.disabled = false;
    }
  }

  function showKeyForm(title, description, fields, confirmLabel) {
    return new Promise(function (resolve) {
      var overlay = document.getElementById('modal-template').content.firstElementChild.cloneNode(true);
      var body = overlay.querySelector('.modal-body');
      var confirm = overlay.querySelector('.modal-confirm-button');
      var cancel = overlay.querySelector('.modal-cancel-button');
      var inputs = {};
      overlay.querySelector('.modal-title').textContent = title;
      confirm.textContent = confirmLabel;
      confirm.classList.add('modal-button--primary');
      var message = document.createElement('p');
      message.textContent = description;
      body.appendChild(message);

      fields.forEach(function (field) {
        var label = document.createElement('label');
        label.className = 'modal-field-label';
        label.textContent = field.label;
        var input = document.createElement('input');
        input.className = 'modal-input';
        input.type = field.type;
        input.autocomplete = field.autocomplete;
        input.required = true;
        label.appendChild(input);
        body.appendChild(label);
        inputs[field.name] = input;
      });

      function close(value) {
        document.removeEventListener('keydown', onKeyDown);
        overlay.remove();
        resolve(value);
      }
      function onKeyDown(event) {
        if (event.key === 'Escape') close(null);
      }
      cancel.addEventListener('click', function () { close(null); });
      confirm.addEventListener('click', function () {
        if (!fields.every(function (field) { return inputs[field.name].reportValidity(); })) return;
        var values = {};
        fields.forEach(function (field) { values[field.name] = inputs[field.name].value; });
        close(values);
      });
      document.addEventListener('keydown', onKeyDown);
      document.body.appendChild(overlay);
      inputs[fields[0].name].focus();
    });
  }

  function buildGeminiGuidance() {
    var section = document.createElement('section');
    section.className = 'settings-ai-guidance';
    var heading = document.createElement('h3');
    heading.textContent = 'Gemini API setup and privacy';
    section.appendChild(heading);

    var setup = document.createElement('p');
    setup.textContent = 'Create and manage your own Gemini API key in Google AI Studio, then save it encrypted here or enter it for one session when creating a recipe. Use a strong, unique storage password and keep your API key private.';
    section.appendChild(setup);

    var privacy = document.createElement('p');
    privacy.textContent = 'KAP runs in your browser and sends your selected website URL or entire file, existing tag names, unit names and abbreviations, and your API key directly to Google for the request. Encryption protects an optional saved key at rest; when unlocked, the key is available to page scripts and the browser. This does not protect against malicious same-origin code, browser extensions, or a compromised device. Gemini usage is separate from the free KAP application. Google offers free and paid usage; availability, quotas, and charges depend on the model and current terms. Google terms distinguish data use by service tier: content submitted to unpaid services may be used to improve Google products and may be reviewed by people; paid-tier content is not used for product improvement under the published terms. Do not send sensitive information to unpaid services. Review Google terms and pricing before using the API.';
    section.appendChild(privacy);

    var links = document.createElement('ul');
    [
      { href: 'https://aistudio.google.com/apikey', text: 'Google AI Studio API key setup' },
      { href: 'https://ai.google.dev/gemini-api/docs/pricing', text: 'Gemini API pricing and free-tier details' },
      { href: 'https://ai.google.dev/gemini-api/terms', text: 'Gemini API terms and data-use details' }
    ].forEach(function (item) {
      var entry = document.createElement('li');
      var link = document.createElement('a');
      link.href = item.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = item.text;
      entry.appendChild(link);
      links.appendChild(entry);
    });
    section.appendChild(links);
    return section;
  }

  function buildTextSizeRow() {
    var row = document.createElement('div');
    row.className = 'settings-row';

    var label = document.createElement('span');
    label.className = 'settings-row-label';
    label.textContent = 'Text Size';
    row.appendChild(label);

    var control = document.createElement('div');
    control.className = 'settings-segment-control';
    control.setAttribute('role', 'group');
    control.setAttribute('aria-label', 'Text Size');

    var currentSize = window.KaPSettings.get(window.KaPSettings.KEYS.TEXT_SIZE);

    TEXT_SIZE_OPTIONS.forEach(function (option) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'settings-segment-button';
      if (option.value === currentSize) {
        button.classList.add('settings-segment-button--active');
      }
      button.textContent = option.label;
      button.dataset.size = option.value;

      button.addEventListener('click', function () {
        control.querySelectorAll('.settings-segment-button').forEach(function (b) {
          b.classList.toggle('settings-segment-button--active', b.dataset.size === option.value);
        });
        window.KaPSettings.set(window.KaPSettings.KEYS.TEXT_SIZE, option.value);
        window.KaPSettings.applyTextSize(option.value);
      });

      control.appendChild(button);
    });

    row.appendChild(control);
    return row;
  }

  function buildThemeRow() {
    var row = document.createElement('div');
    row.className = 'settings-row';

    var label = document.createElement('span');
    label.className = 'settings-row-label';
    label.textContent = 'Theme';
    row.appendChild(label);

    var control = document.createElement('div');
    control.className = 'settings-segment-control';
    control.setAttribute('role', 'group');
    control.setAttribute('aria-label', 'Theme');

    var currentTheme = window.KaPSettings.get(window.KaPSettings.KEYS.THEME);

    THEME_OPTIONS.forEach(function (option) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'settings-segment-button';
      if (option.value === currentTheme) {
        button.classList.add('settings-segment-button--active');
      }
      button.textContent = option.label;
      button.dataset.theme = option.value;

      button.addEventListener('click', function () {
        control.querySelectorAll('.settings-segment-button').forEach(function (b) {
          b.classList.toggle('settings-segment-button--active', b.dataset.theme === option.value);
        });
        window.KaPSettings.set(window.KaPSettings.KEYS.THEME, option.value);
        window.KaPSettings.applyTheme(option.value);
      });

      control.appendChild(button);
    });

    row.appendChild(control);
    return row;
  }

  function buildImportExportRow() {
    var row = document.createElement('div');
    row.className = 'settings-row';

    var label = document.createElement('span');
    label.className = 'settings-row-label';
    label.textContent = 'Data';
    row.appendChild(label);

    var actions = document.createElement('div');
    actions.className = 'settings-inline-actions';

    var exportButton = document.createElement('button');
    exportButton.type = 'button';
    exportButton.className = 'settings-action-button';
    exportButton.textContent = 'Export';
    exportButton.addEventListener('click', function () {
      handleExportClick(exportButton);
    });

    var importButton = document.createElement('button');
    importButton.type = 'button';
    importButton.className = 'settings-action-button settings-action-button--danger';
    importButton.textContent = 'Import';
    importButton.addEventListener('click', function () {
      handleImportClick(importButton);
    });

    actions.appendChild(exportButton);
    actions.appendChild(importButton);
    row.appendChild(actions);

    return row;
  }

  async function handleExportClick(button) {
    if (!window.KaPImportExportService) {
      await window.KaPUI.ShowAlert({
        title: 'Export Not Available',
        message: 'Import/export service is not loaded.'
      });
      return;
    }

    button.disabled = true;
    try {
      await window.KaPImportExportService.downloadExportFile();
      await window.KaPUI.ShowAlert({
        title: 'Export Complete',
        message: 'Your data was exported successfully.'
      });
    } catch (error) {
      await window.KaPUI.ShowAlert({
        title: 'Export Failed',
        message: error && error.message ? error.message : 'Unable to export data.'
      });
    } finally {
      button.disabled = false;
    }
  }

  async function handleImportClick(button) {
    if (!window.KaPImportExportService) {
      await window.KaPUI.ShowAlert({
        title: 'Import Not Available',
        message: 'Import/export service is not loaded.'
      });
      return;
    }

    var mode = await chooseImportMode();
    if (!mode) {
      return;
    }

    button.disabled = true;
    try {
      var file = await window.KaPImportExportService.openFilePicker();
      if (!file) {
        return;
      }

      var payload = await window.KaPImportExportService.parseJsonFile(file);
      if (mode === 'merge' && payload && payload.stores
        && Array.isArray(payload.stores.itemPriceHistory) && payload.stores.itemPriceHistory.length > 0) {
        var proceed = await window.KaPUI.ShowConfirm({
          title: 'Price History Not Imported',
          message: 'Price history in this file will not be imported when merging. Continue without it?',
          confirmLabel: 'Continue'
        });
        if (!proceed) {
          return;
        }
      }
      var result = await window.KaPImportExportService.importData(payload, mode);

      await window.KaPUI.ShowAlert({
        title: 'Import Complete',
        message: buildImportSummaryMessage(result)
      });

      window.location.reload();
    } catch (error) {
      await window.KaPUI.ShowAlert({
        title: 'Import Failed',
        message: error && error.message ? error.message : 'Unable to import data.'
      });
    } finally {
      button.disabled = false;
    }
  }

  async function chooseImportMode() {
    var mode = await window.KaPUI.ShowImportModeModal();
    if (!mode) {
      return null;
    }

    if (mode === 'merge') {
      return 'merge';
    }

    var useReplace = await window.KaPUI.ShowConfirm({
      title: 'Replace Existing Data?',
      message: 'Replace deletes all current local data and restores only the imported file.',
      confirmLabel: 'Replace',
      isDanger: true
    });

    return useReplace ? 'replace' : null;
  }

  function buildImportSummaryMessage(result) {
    var modeLabel = String(result && result.mode || 'replace').toUpperCase();
    var stores = result && result.storeSummaries ? result.storeSummaries : {};
    var storeNames = Object.keys(stores);
    var inserted = 0;
    var updated = 0;
    var skippedOlder = 0;
    var skippedInvalid = 0;
    var tombstoneDeleted = Number(result && result.tombstoneApplication && result.tombstoneApplication.deleted || 0);
    var tombstonePurged = Number(result && result.tombstoneRetention && result.tombstoneRetention.purged || 0);

    for (var i = 0; i < storeNames.length; i++) {
      var summary = stores[storeNames[i]] || {};
      inserted += Number(summary.inserted || 0);
      updated += Number(summary.updated || 0);
      skippedOlder += Number(summary.skippedOlder || 0);
      skippedInvalid += Number(summary.skippedInvalid || 0);
    }

    return modeLabel + ' import complete. '
      + 'Inserted: ' + inserted + '. '
      + 'Updated: ' + updated + '. '
      + 'Deleted by tombstones: ' + tombstoneDeleted + '. '
        + 'Purged tombstones (365d): ' + tombstonePurged + '. '
      + 'Skipped older: ' + skippedOlder + '. '
      + 'Skipped invalid: ' + skippedInvalid + '. '
      + 'The app will now reload.';
  }

  window.KaPSettingsPage = {
    renderInto: renderInto
  };
})();

