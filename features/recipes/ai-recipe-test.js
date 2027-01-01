(function () {
  var hostname = String(window.location && window.location.hostname || '').toLowerCase();
  var isLocalTest = window.KaPDB.isAiRecipeTest;
  var isDeveloperHost = hostname === 'kap-dev.ignyos.com';
  if (!isLocalTest && !isDeveloperHost) {
    return;
  }

  var names = window.KaPStores.STORE_NAMES;
  var mimeTypes = {
    txt: 'text/plain', pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    png: 'image/png', webp: 'image/webp', bmp: 'image/bmp'
  };
  var cancelled = {};

  function dialog(title, description, fields, confirmLabel, onConfirm, helpLink) {
    return new Promise(function (resolve) {
      var overlay = document.getElementById('modal-template').content.firstElementChild.cloneNode(true);
      var body = overlay.querySelector('.modal-body');
      var confirm = overlay.querySelector('.modal-confirm-button');
      var cancel = overlay.querySelector('.modal-cancel-button');
      var controls = {};
      var labels = {};
      overlay.querySelector('.modal-title').textContent = title;
      confirm.textContent = confirmLabel || 'Continue';
      confirm.classList.add('modal-button--primary');
      if (onConfirm) cancel.textContent = 'Skip';
      var message = document.createElement('p');
      message.textContent = description;
      body.appendChild(message);

      fields.forEach(function (field) {
        if (field.cards) {
          var group = document.createElement('fieldset');
          group.className = 'ai-recipe-choice-group';
          var legend = document.createElement('legend');
          legend.textContent = field.label;
          group.appendChild(legend);
          controls[field.name] = field.options.map(function (option, index) {
            var card = document.createElement('label');
            card.className = 'modal-choice-row';
            var radio = document.createElement('input');
            radio.type = 'radio';
            radio.name = field.name;
            radio.value = option.value;
            radio.checked = index === 0;
            radio.className = 'modal-choice-radio';
            card.appendChild(radio);
            var content = document.createElement('span');
            content.className = 'modal-choice-content';
            var title = document.createElement('span');
            title.className = 'modal-choice-title';
            title.textContent = option.label;
            var description = document.createElement('span');
            description.className = 'modal-choice-description';
            description.textContent = option.description;
            content.appendChild(title);
            content.appendChild(description);
            card.appendChild(content);
            group.appendChild(card);
            return radio;
          });
          body.appendChild(group);
          return;
        }
        var label = document.createElement('label');
        label.textContent = field.label;
        label.style.display = 'block';
        var control = document.createElement(field.options ? 'select' : 'input');
        control.className = 'modal-input';
        if (field.name === 'capture') {
          label.className = 'ai-recipe-capture-option';
          label.style.display = 'flex';
          control.className = '';
        }
        if (field.type === 'file') control.classList.add('ai-recipe-file-input');
        if (field.options) {
          field.options.forEach(function (option) {
            var entry = document.createElement('option');
            entry.value = option.value;
            entry.textContent = option.label;
            control.appendChild(entry);
          });
        } else {
          control.type = field.type || 'text';
          if (field.accept) control.accept = field.accept;
          if (field.type === 'password') control.autocomplete = 'off';
          if (field.type === 'checkbox') control.checked = !!field.value;
        }
        if (field.value != null && field.type !== 'checkbox') control.value = field.value;
        if (field.required) control.required = true;
        label.appendChild(control);
        body.appendChild(label);
        controls[field.name] = control;
        labels[field.name] = label;
      });

      if (helpLink) {
        var help = document.createElement('p');
        help.textContent = 'For key setup and privacy details, ';
        var settingsLink = document.createElement('a');
        settingsLink.href = '#kap/settings';
        settingsLink.textContent = 'open Gemini API Settings';
        settingsLink.addEventListener('click', function () { close(null); });
        help.appendChild(settingsLink);
        help.appendChild(document.createTextNode('.'));
        body.appendChild(help);
      }

      function updateVisibility() {
        fields.forEach(function (field) {
          if (field.whenSource) {
            var hidden = controls.source.value !== field.whenSource;
            labels[field.name].hidden = hidden;
            labels[field.name].style.display = hidden ? 'none' : 'block';
            controls[field.name].disabled = hidden;
          }
        });
      }
      if (controls.source) {
        controls.source.addEventListener('change', updateVisibility);
        updateVisibility();
      }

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
        var result = {};
        for (var i = 0; i < fields.length; i++) {
          var field = fields[i];
          var control = controls[field.name];
          if (field.cards) {
            result[field.name] = control.find(function (radio) { return radio.checked; }).value;
            continue;
          }
          if (!control.reportValidity()) return;
          result[field.name] = field.type === 'checkbox' ? control.checked
            : field.type === 'file' ? control.files[0] || null : control.value;
        }
        if (onConfirm) {
          try {
            onConfirm();
          } catch (error) {
            window.KaPUI.ShowAlert({ title: 'Diagnostic download failed',
              message: 'Could not prepare the diagnostic download. Try again or skip the download.' });
            return;
          }
        }
        close(result);
      });
      document.addEventListener('keydown', onKeyDown);
      document.body.appendChild(overlay);
      var first = body.querySelector('input, select');
      if (first) first.focus();
      else confirm.focus();
    });
  }

  async function ask(title, description, fields, confirmLabel, helpLink) {
    var result = await dialog(title, description, fields, confirmLabel, null, helpLink);
    if (!result) throw cancelled;
    return result;
  }

  function getSourceFields(includeKey) {
    var fields = [];
    if (includeKey) {
      fields.push({ name: 'key', label: 'Gemini API key', type: 'password', required: true });
    }
    fields.push(
      { name: 'model', label: 'Model ID', value: 'gemini-3.5-flash-lite', required: true },
      { name: 'source', label: 'Source', options: [
        { value: 'url', label: 'Website URL' }, { value: 'file', label: 'Local file' }
      ] },
      { name: 'url', label: 'Website URL', type: 'url', whenSource: 'url' },
      { name: 'file', label: 'File', type: 'file', accept: '.txt,.pdf,.jpg,.jpeg,.png,.webp,.bmp', whenSource: 'file' },
      { name: 'capture', label: 'Offer diagnostic download (includes the source, tags, units, and response; API key header is excluded)', type: 'checkbox' }
    );
    return fields;
  }

  async function getSourceInput() {
    var vault = window.KaPAiKeyVault;
    var title = isLocalTest ? 'AI recipe test' : 'Create with AI';
    var description = 'Use an original or authorized source. Your browser sends the website URL or entire file, existing tag names, and existing unit names and abbreviations directly to Google. Google terms and charges may apply.';
    if (vault.isUnlocked()) {
      var unlockedSource = await ask(title, description, getSourceFields(false), 'Send to Google');
      unlockedSource.key = vault.getSessionKey();
      return unlockedSource;
    }

    if (await vault.hasSavedKey()) {
      var choice = await ask('Gemini API key', 'Unlock your saved key or enter a key for this session only. The password is not stored.', [
        {
          name: 'method',
          label: 'How would you like to continue?',
          cards: true,
          options: [
            { value: 'unlock', label: 'Unlock saved key', description: 'Use the key encrypted in this browser.' },
            { value: 'one-session', label: 'Use a one-session key', description: 'Enter a key that will not be saved.' }
          ]
        }
      ], 'Continue', true);
      if (choice.method === 'unlock') {
        var password = await ask('Unlock saved Gemini key', 'Enter the password used when you saved this key. KAP does not retain the password.', [
          { name: 'password', label: 'Storage password', type: 'password', required: true }
        ], 'Unlock', true);
        await vault.unlock(password.password);
        var savedSource = await ask(title, description, getSourceFields(false), 'Send to Google');
        savedSource.key = vault.getSessionKey();
        return savedSource;
      }
      var oneSessionSource = await ask(title, description + ' The key remains in this tab memory until you lock it or close the tab; it is not saved.', getSourceFields(true), 'Send to Google', true);
      oneSessionSource.key = oneSessionSource.key.trim();
      await vault.useOneSessionKey(oneSessionSource.key);
      return oneSessionSource;
    }

    var firstSource = await ask(title, description + ' The key remains in this tab memory until you lock it or close the tab; it is not saved.', getSourceFields(true), 'Send to Google', true);
    firstSource.key = firstSource.key.trim();
    await vault.useOneSessionKey(firstSource.key);
    return firstSource;
  }

  function showProcessing() {
    var overlay = document.createElement('div');
    overlay.className = 'modal-overlay modal-overlay--compact';
    var status = document.createElement('div');
    status.className = 'modal-card modal-card--compact ai-recipe-processing';
    status.setAttribute('role', 'status');
    status.setAttribute('tabindex', '-1');
    status.textContent = 'Preparing and processing your request with Google. Please wait.';
    overlay.appendChild(status);
    document.body.appendChild(overlay);
    status.focus();
    return overlay;
  }

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        if (typeof reader.result !== 'string' || reader.result.indexOf(',') < 0) {
          reject(new Error('Could not read the selected file.'));
          return;
        }
        resolve(reader.result.slice(reader.result.indexOf(',') + 1));
      };
      reader.onerror = function () { reject(new Error('Could not read the selected file.')); };
      reader.onabort = function () { reject(new Error('Reading the selected file was cancelled.')); };
      reader.readAsDataURL(file);
    });
  }

  function redactDiagnostic(value, apiKey) {
    var secrets = [apiKey, encodeURIComponent(apiKey), JSON.stringify(apiKey).slice(1, -1)];
    return secrets.reduce(function (text, secret) {
      return secret ? text.split(secret).join('[redacted]') : text;
    }, String(value));
  }

  function downloadDiagnostic(capture, apiKey) {
    var diagnostic = {
      request: {
        url: redactDiagnostic(capture.request.url, apiKey),
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': '[redacted]' },
        body: redactDiagnostic(capture.request.body, apiKey)
      },
      response: capture.response && {
        status: capture.response.status,
        body: capture.response.body === null ? null : redactDiagnostic(capture.response.body, apiKey),
        error: capture.response.error ? redactDiagnostic(capture.response.error, apiKey) : null
      }
    };
    var blob = new Blob([JSON.stringify(diagnostic, null, 2)], { type: 'application/json' });
    var objectUrl = URL.createObjectURL(blob);
    try {
      var link = document.createElement('a');
      link.href = objectUrl;
      link.download = 'kap-ai-recipe-diagnostic.json';
      document.body.appendChild(link);
      try {
        link.click();
      } finally {
        link.remove();
      }
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  async function extract(input, tags, units, capture) {
    var url = null;
    var file = null;
    var mimeType = null;
    if (input.source === 'url') {
      try {
        var parsed = new URL(input.url);
        if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) {
          throw new Error('Invalid URL');
        }
        url = parsed.href;
      } catch (_error) {
        throw new Error('Enter a public HTTP or HTTPS URL without credentials.');
      }
    } else {
      file = input.file;
      var extension = file && file.name.indexOf('.') >= 0 ? file.name.split('.').pop().toLowerCase() : '';
      mimeType = Object.prototype.hasOwnProperty.call(mimeTypes, extension) ? mimeTypes[extension] : null;
      if (!file || !mimeType || file.size === 0 || file.size > 14 * 1024 * 1024) {
        throw new Error('Select a nonempty TXT, PDF, JPG, PNG, WEBP, or BMP file up to 14 MiB.');
      }
    }

    var parts = [{ text: window.RecipeExtraction.buildPrompt(url, tags, units) }];
    if (file) parts.push({ inlineData: { mimeType: mimeType, data: await readFile(file) } });
    var body = { contents: [{ parts: parts }] };
    if (url) body.tools = [{ url_context: {} }];
    var payload = JSON.stringify(body);
    if (file && new TextEncoder().encode(payload).length > 20000000) {
      throw new Error('The encoded request exceeds 20 MB. Choose a smaller file.');
    }
    var endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/'
      + encodeURIComponent(input.model) + ':generateContent';
    if (capture) capture.request = { url: endpoint, body: payload };
    var response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': input.key },
        body: payload
      });
    } catch (error) {
      if (capture) capture.response = { status: null, body: null, error: String(error && error.message || 'Request failed.') };
      throw new Error('Request to Google failed. Check your network connection and browser access to the Gemini API.');
    }
    var data;
    try {
      if (capture) {
        capture.response = { status: response.status, body: null, error: null };
        capture.response.body = await response.text();
        data = JSON.parse(capture.response.body);
      } else {
        data = await response.json();
      }
    } catch (error) {
      if (capture && capture.response.body === null) {
        capture.response.error = String(error && error.message || 'Could not read the response body.');
      }
      if (!response.ok) throw new Error(window.RecipeExtraction.formatApiError(response.status, null, input.key));
      throw new Error('Google returned an invalid JSON API response.');
    }
    if (!response.ok) throw new Error(window.RecipeExtraction.formatApiError(response.status, data, input.key));
    var result = window.RecipeExtraction.inspectResponse(data, url);
    if (result.errors.length) throw new Error(result.errors.join('\n'));
    return {
      draft: JSON.parse(result.text),
      source: url ? { type: 'url', value: url } : { type: 'file', value: file.name }
    };
  }

  function key(value) {
    return String(value || '').trim().toLowerCase();
  }

  async function chooseMatch(title, matches, label) {
    if (matches.length === 1) return matches[0];
    var answer = await ask(title, 'Multiple local records match. Choose one or cancel the import.', [{
      name: 'id', label: label, options: matches.map(function (entry) {
        return { value: entry.id, label: entry.name + (entry.abbreviation ? ' (' + entry.abbreviation + ')' : '') + ' [' + entry.id + ']' };
      })
    }]);
    return matches.find(function (entry) { return entry.id === answer.id; });
  }

  async function applyQuantity(ingredient, entered) {
    var text = entered.trim();
    var reviewed = false;
    while (true) {
      try {
        var quantity = window.KaPItemEntryRules.normalizeOptionalDecimalQuantity(text);
        ingredient.quantityValue = quantity;
        ingredient.quantityText = text;
        return reviewed;
      } catch (error) {
        if (!error || error.message !== 'Quantity must be a decimal number or fraction.') throw error;
      }

      reviewed = true;
      var choice = await ask('Non-numeric quantity: ' + ingredient.name,
        '"' + text + '" is not a numeric quantity. Is it a non-specific amount?', [{
          name: 'action', label: 'How should this amount be handled?', options: [
            { value: 'edit', label: 'Change the quantity' },
            { value: 'note', label: 'Yes, add it as an ingredient note' },
            { value: 'blank', label: 'Yes, leave the quantity blank' }
          ]
        }]);
      if (choice.action === 'edit') {
        var correction = await ask('Correct quantity: ' + ingredient.name,
          'Enter a number or fraction, or leave the quantity blank.', [
            { name: 'quantity', label: 'Quantity', value: text }
          ]);
        text = correction.quantity.trim();
        continue;
      }
      if (choice.action === 'note') {
        ingredient.description = [String(ingredient.description || '').trim(), text].filter(Boolean).join('; ');
      } else if (choice.action !== 'blank') {
        throw new Error('Choose how to handle the non-numeric quantity.');
      }
      ingredient.quantityValue = null;
      ingredient.quantityText = '';
      return reviewed;
    }
  }

  async function makeTree(draft, mainAuthor) {
    var node = {
      id: window.KaPIds.NewId(),
      recipe: draft.recipe,
      author: String(draft.recipe.author || mainAuthor || '').trim(),
      ingredients: draft.ingredients.map(function (ingredient) { return { data: Object.assign({}, ingredient) }; }),
      instructions: (draft.instructions || []).slice(),
      children: []
    };
    var originalIngredients = node.ingredients.slice();
    for (var i = 0; i < draft.subRecipes.length; i++) {
      var childDraft = draft.subRecipes[i];
      var parentEntry = childDraft.parentIngredientIndex == null ? null : originalIngredients[childDraft.parentIngredientIndex];
      if (parentEntry && node.ingredients.indexOf(parentEntry) < 0) {
        throw new Error('Multiple sub-recipes refer to an ingredient that was replaced. Start again and keep that ingredient.');
      }
      var choice = await ask('Detected sub-recipe: ' + childDraft.recipe.name,
        (parentEntry
          ? '"' + node.recipe.name + '" calls for "' + parentEntry.data.name + '", and the source also includes a recipe for "' + childDraft.recipe.name + '". How would you like to use it?'
          : 'The source also includes a recipe for "' + childDraft.recipe.name + '". We could not identify an ingredient in "' + node.recipe.name + '" to link it to. How would you like to use it?')
          + ' Cancel stops this import without saving.',
        [{ name: 'action', label: 'Choose an option', cards: true, options: [
          { value: 'separate', label: 'Save as a separate recipe', description: parentEntry
            ? 'Keep "' + parentEntry.data.name + '" in this recipe and save "' + childDraft.recipe.name + '" on its own. '
              + (parentEntry.linkedRecipeId ? 'This ingredient already links to another recipe.' : 'You can choose whether to link them.')
            : 'Save "' + childDraft.recipe.name + '" on its own without an ingredient link.' },
          { value: 'combine', label: 'Combine with this recipe', description: 'Add the ingredients to this recipe. You can choose which instructions to keep and adjust quantities.' }
        ].concat(parentEntry ? [{ value: 'prepared', label: 'Use the prepared ingredient',
          description: 'Keep "' + parentEntry.data.name + '" as an ingredient without saving the separate recipe.' }] : []) }]);
      if (choice.action === 'prepared') continue;
      var child = await makeTree(childDraft, mainAuthor);
      if (choice.action === 'separate') {
        node.children.push(child);
        if (parentEntry && !parentEntry.linkedRecipeId) {
          var linkChoice = await ask('Link separate recipe',
            'A link lets you open the separate recipe from this ingredient. It does not change grocery lists.',
            [{ name: 'link', label: 'Link "' + parentEntry.data.name + '" to "' + child.recipe.name + '"?', options: [
              { value: 'yes', label: 'Link the recipes' }, { value: 'no', label: 'Do not link' }
            ] }]);
          if (linkChoice.link === 'yes') parentEntry.linkedRecipeId = child.id;
        } else if (parentEntry && parentEntry.linkedRecipeId) {
          await window.KaPUI.ShowAlert({ title: 'Link unavailable', message: 'This ingredient already links to another sub-recipe. The additional recipe will be created without a link.' });
        }
      } else {
        var combineFields = [];
        if (parentEntry && node.ingredients.indexOf(parentEntry) >= 0) {
          var intermediateOptions = [
            { value: 'keep', label: 'Keep it as well (both may appear on grocery lists)' }
          ];
          if (!parentEntry.linkedRecipeId) {
            intermediateOptions.unshift({ value: 'replace', label: 'Replace it with the sub-recipe ingredients' });
          }
          combineFields.push({ name: 'intermediate', label: 'Original ingredient', options: intermediateOptions });
        }
        combineFields.push({ name: 'steps', label: 'Instructions to keep (they may overlap)', options: [
          { value: 'both', label: 'Keep both sets' },
          { value: 'parent', label: 'Keep parent instructions only' },
          { value: 'child', label: 'Keep sub-recipe instructions only' }
        ] });
        var combined = await ask('Combine ' + child.recipe.name,
          'Review the quantities next; the sub-recipe yield may differ from the amount used by the parent.', combineFields);
        for (var j = 0; j < child.ingredients.length; j++) {
          var item = child.ingredients[j].data;
          var originalText = item.quantityText || (item.quantityValue == null ? '' : String(item.quantityValue));
          var adjusted = await ask('Adjust quantity: ' + item.name,
            'Enter the amount to use in the parent recipe, or leave the original amount unchanged.',
            [{ name: 'quantity', label: 'Quantity (' + (item.unit || 'no unit') + ')', value: originalText }]);
          if (adjusted.quantity.trim() !== originalText) {
            child.ingredients[j].quantityReviewed = await applyQuantity(item, adjusted.quantity);
          }
        }
        if (combined.intermediate === 'replace') node.ingredients.splice(node.ingredients.indexOf(parentEntry), 1);
        node.ingredients = node.ingredients.concat(child.ingredients);
        node.children = node.children.concat(child.children);
        if (combined.steps === 'both') node.instructions = node.instructions.concat(child.instructions);
        if (combined.steps === 'child') node.instructions = child.instructions;
      }
    }
    return node;
  }

  async function resolveUnit(raw, pool, newUnits) {
    if (!key(raw)) return null;
    var matches = pool.filter(function (unit) { return key(unit.name) === key(raw) || key(unit.abbreviation) === key(raw); });
    if (matches.length) return (await chooseMatch('Choose unit', matches, 'Unit')).id;
    var choice = await ask('Unfamiliar unit: ' + raw,
      'Choose an existing unit, or confirm the details for a new one. No records are created until the import completes.',
      [{ name: 'unit', label: 'Unit', options: [{ value: '', label: 'Create a new unit' }].concat(pool.map(function (unit) {
        return { value: unit.id, label: unit.name + (unit.abbreviation ? ' (' + unit.abbreviation + ')' : '') + (unit.isActive === false ? ' (inactive)' : '') };
      })) }]);
    if (choice.unit) return choice.unit;
    var details = await ask('New unit', 'Confirm the unit details.', [
      { name: 'name', label: 'Name', value: raw, required: true },
      { name: 'abbreviation', label: 'Abbreviation' },
      { name: 'group', label: 'Group', value: 'Other' },
      { name: 'behavior', label: 'Quantity behavior', options: [
        { value: 'decimal', label: 'Decimal' }, { value: 'whole_or_half', label: 'Whole or half' },
        { value: 'user_defined', label: 'User defined' }
      ] }
    ]);
    var name = details.name.trim();
    if (!name || pool.some(function (unit) { return key(unit.name) === key(name); })) {
      throw new Error('The new unit name is empty or already exists. Start again and choose the existing unit.');
    }
    var timestamp = new Date().toISOString();
    var unit = {
      id: window.KaPIds.NewId(), key: null, name: name, abbreviation: details.abbreviation.trim(),
      group: details.group.trim() || 'Other', quantityBehavior: details.behavior, quantityStep: null,
      isSeeded: false, isActive: true, sortOrder: 1000, createdDate: timestamp, updatedDate: timestamp
    };
    pool.push(unit);
    newUnits.push(unit);
    return unit.id;
  }

  async function createRecords(root, source, expected) {
    var records = {};
    [names.LIST_RECORDS, names.LIST_RECORD_ITEMS, names.RECIPE_VERSIONS, names.RECIPE_INSTRUCTIONS,
      names.ITEMS, names.UNIT_OF_MEASURES, names.TAGS, names.RECIPE_TAG_MAP].forEach(function (name) { records[name] = []; });
    var itemPool = expected[names.ITEMS].slice();
    var unitPool = expected[names.UNIT_OF_MEASURES].slice();
    var tagPool = expected[names.TAGS].slice();
    var skipMissing = false;
    var timestamp = new Date().toISOString();
    var pending = [root];
    while (pending.length) {
      var node = pending.shift();
      pending.push.apply(pending, node.children);
      var info = node.recipe.information || {};
      var tags = [];
      var recipe = {
        id: node.id, name: node.recipe.name.trim(), description: source.type === 'url' ? source.value : '',
        author: node.author, source: source, tags: tags, infoPrepMinutes: info.prepMinutes == null ? null : info.prepMinutes,
        infoCookMinutes: info.cookMinutes == null ? null : info.cookMinutes,
        infoAdditionalMinutes: info.additionalMinutes == null ? null : info.additionalMinutes,
        infoServings: info.servings || '', infoYield: info.yield || '',
        type: 'Recipe', createdDate: timestamp, updatedDate: timestamp
      };
      records[names.LIST_RECORDS].push(recipe);
      var requestedTags = (node.recipe.tags || []).map(key).filter(function (tag, index, list) { return tag && list.indexOf(tag) === index; });
      for (var t = 0; t < requestedTags.length; t++) {
        var tagName = requestedTags[t];
        var tagMatches = tagPool.filter(function (tag) { return key(tag.name) === tagName; });
        var tag = tagMatches.length ? await chooseMatch('Choose tag', tagMatches, 'Tag') : null;
        if (!tag) {
          tag = { id: window.KaPIds.NewId(), name: tagName, createdDate: timestamp };
          tagPool.push(tag);
          records[names.TAGS].push(tag);
        }
        tags.push(tagName);
        records[names.RECIPE_TAG_MAP].push({ id: window.KaPIds.NewId(), recipeId: node.id, tagId: tag.id, createdDate: timestamp });
      }
      var snapshotItems = [];
      for (var i = 0; i < node.ingredients.length; i++) {
        var entry = node.ingredients[i];
        var ingredient = entry.data;
        var missingQuantity = !entry.quantityReviewed && ingredient.quantityValue == null && !key(ingredient.quantityText);
        var missingUnit = !key(ingredient.unit);
        if (!skipMissing && (missingQuantity || missingUnit)) {
          var fields = [];
          if (missingQuantity) fields.push({ name: 'quantity', label: 'Quantity (optional)' });
          if (missingUnit) fields.push({ name: 'unit', label: 'Unit (optional)' });
          fields.push({ name: 'skip', label: 'Skip remaining missing measurements', type: 'checkbox' });
          var missing = await ask('Missing measurement: ' + ingredient.name,
            'You can supply the missing information or leave it blank.', fields);
          if (missingQuantity && missing.quantity.trim()) {
            await applyQuantity(ingredient, missing.quantity);
          }
          if (missingUnit) ingredient.unit = missing.unit.trim();
          skipMissing = missing.skip;
        }
        var itemMatches = itemPool.filter(function (item) { return key(item.name) === key(ingredient.name); });
        var item = itemMatches.length ? await chooseMatch('Choose ingredient', itemMatches, 'Ingredient') : null;
        if (!item) {
          item = { id: window.KaPIds.NewId(), name: ingredient.name.trim(), description: '', categoryId: '', categoryName: '' };
          itemPool.push(item);
          records[names.ITEMS].push(item);
        }
        var unitId = await resolveUnit(ingredient.unit, unitPool, records[names.UNIT_OF_MEASURES]);
        var quantity = ingredient.quantityValue == null ? null : ingredient.quantityValue;
        var join = {
          id: window.KaPIds.NewId(), listRecordId: node.id, itemId: item.id, name: ingredient.name.trim(),
          quantity: quantity, quantityValue: quantity, quantityText: ingredient.quantityText || null,
          unitOfMeasureId: unitId, description: ingredient.description || '', isOptional: ingredient.isOptional === true,
          linkedRecipeId: entry.linkedRecipeId || ''
        };
        records[names.LIST_RECORD_ITEMS].push(join);
        snapshotItems.push({
          itemId: item.id, name: join.name, quantity: quantity, quantityValue: quantity,
          quantityText: join.quantityText, unitOfMeasureId: unitId, description: join.description,
          categoryId: item.categoryId || '', categoryName: item.categoryName || '',
          isOptional: join.isOptional, linkedRecipeId: join.linkedRecipeId
        });
      }
      var snapshotInstructions = node.instructions.map(function (step, index) {
        var instruction = {
          id: window.KaPIds.NewId(), recipeId: node.id, stepNumber: index + 1, text: step.text.trim(),
          ingredientRefs: [], timer: step.timer || null, createdDate: timestamp, updatedDate: timestamp
        };
        records[names.RECIPE_INSTRUCTIONS].push(instruction);
        return { instructionId: instruction.id, stepNumber: instruction.stepNumber, text: instruction.text,
          ingredientRefs: [], timer: instruction.timer };
      });
      records[names.RECIPE_VERSIONS].push({
        id: window.KaPIds.NewId(), recipeId: node.id, versionName: recipe.name, parentVersionId: '',
        createdDate: timestamp, updatedDate: timestamp, versionNote: '',
        snapshotItems: snapshotItems, snapshotInstructions: snapshotInstructions
      });
    }
    return records;
  }

  async function start() {
    var input;
    try {
      input = await getSourceInput();
      input.model = input.model.trim();
      if (!/^[a-zA-Z0-9._-]+$/.test(input.model)) throw new Error('Enter a valid model ID.');
      var expected = {};
      var processing = showProcessing();
      var extracted;
      var capture = input.capture ? {} : null;
      try {
        expected[names.ITEMS] = await window.KaPDB.readAll(names.ITEMS);
        expected[names.UNIT_OF_MEASURES] = await window.KaPDB.readAll(names.UNIT_OF_MEASURES);
        expected[names.TAGS] = await window.KaPDB.readAll(names.TAGS);
        extracted = await extract(input, expected[names.TAGS].map(function (tag) { return tag.name; }),
          expected[names.UNIT_OF_MEASURES].map(function (unit) {
            return { name: unit.name, abbreviation: unit.abbreviation || '' };
          }), capture);
      } finally {
        processing.remove();
        if (capture && capture.request) {
          await dialog('Download diagnostic?', 'The capture contains the complete request and response, including the source file or URL, existing tags, and unit names and abbreviations. The API key header is redacted. Review the file before sharing it.', [],
            'Download', function () { downloadDiagnostic(capture, input.key); });
        }
      }
      var author = String(extracted.draft.recipe.author || '').trim();
      if (!author) {
        var authorAnswer = await ask('Recipe author', 'The author was not identified. Enter a name or leave it blank.', [
          { name: 'author', label: 'Author (optional)' }
        ]);
        author = authorAnswer.author.trim();
      }
      var root = await makeTree(extracted.draft, author);
      var records = await createRecords(root, extracted.source, expected);
      await window.KaPDB.saveAiRecipeImport(expected, records);
      window.KaPRouter.navigate('/recipe/' + root.id);
    } catch (error) {
      if (error === cancelled) return;
      var message = error && error.message ? error.message : 'The AI recipe test failed.';
      if (input && input.key) {
        message = message.split(input.key).join('[redacted]').split(encodeURIComponent(input.key)).join('[redacted]');
      }
      await window.KaPUI.ShowAlert({ title: 'AI recipe test failed', message: message });
    } finally {
      if (input) input.key = '';
    }
  }

  window.KaPAiRecipeTest = { start: start };
})();
