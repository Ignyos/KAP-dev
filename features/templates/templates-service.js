(function () {
  var TEMPLATE_TYPE = 'Template';
  var LIST_TYPE = 'List';

  function nowIso() {
    return new Date().toISOString();
  }

  function ensureValidTemplateName(name) {
    var trimmed = (name || '').trim();
    if (!trimmed) {
      throw new Error('Template name is required.');
    }

    return trimmed;
  }

  function normalizeOptionalString(value) {
    return String(value || '').trim();
  }

  function normalizeNameKey(name) {
    return String(name || '').trim().toLowerCase();
  }

  async function requireTemplateById(templateId, database) {
    var record = await (database || window.KaPDB).readByKey(window.KaPStores.STORE_NAMES.LIST_RECORDS, templateId);
    if (!record || record.type !== TEMPLATE_TYPE) {
      throw new Error('Template not found.');
    }

    return record;
  }

  async function requireItemById(itemId, database) {
    var item = await (database || window.KaPDB).readByKey(window.KaPStores.STORE_NAMES.ITEMS, itemId);
    if (!item) {
      throw new Error('Item not found.');
    }

    return item;
  }

  async function readJoinRecordsByTemplateId(templateId, database) {
    return (database || window.KaPDB).readAllFromIndex(
      window.KaPStores.STORE_NAMES.LIST_RECORD_ITEMS,
      window.KaPStores.INDEX_NAMES.LIST_RECORD_ITEMS_BY_LIST_RECORD_ID,
      templateId
    );
  }

  async function findJoinRecordById(templateId, templateItemId) {
    var joinRecords = await readJoinRecordsByTemplateId(templateId);
    return joinRecords.find(function (record) {
      return record.id === templateItemId;
    }) || null;
  }

  async function getAllListRecords() {
    return window.KaPDB.readAllFromIndex(
      window.KaPStores.STORE_NAMES.LIST_RECORDS,
      window.KaPStores.INDEX_NAMES.LIST_RECORDS_BY_TYPE,
      LIST_TYPE
    );
  }

  function sortByNameAscending(records) {
    return records.sort(function (a, b) {
      return String(a.name || '').localeCompare(String(b.name || ''), undefined, {
        sensitivity: 'base'
      });
    });
  }

  async function getAllTemplates() {
    var records = await window.KaPDB.readAllFromIndex(
      window.KaPStores.STORE_NAMES.LIST_RECORDS,
      window.KaPStores.INDEX_NAMES.LIST_RECORDS_BY_TYPE,
      TEMPLATE_TYPE
    );

    return sortByNameAscending(records);
  }

  async function createTemplate(name) {
    var safeName = ensureValidTemplateName(name);
    var timestamp = nowIso();

    var record = {
      id: window.KaPIds.NewId(),
      name: safeName,
      description: '',
      type: TEMPLATE_TYPE,
      targetListId: '',
      targetListName: '',
      createdDate: timestamp,
      updatedDate: timestamp
    };

    await window.KaPDB.upsert(window.KaPStores.STORE_NAMES.LIST_RECORDS, record);
    return record;
  }

  async function renameTemplate(id, nextName) {
    var safeName = ensureValidTemplateName(nextName);
    var record = await window.KaPDB.readByKey(window.KaPStores.STORE_NAMES.LIST_RECORDS, id);

    if (!record || record.type !== TEMPLATE_TYPE) {
      throw new Error('Template not found.');
    }

    record.name = safeName;
    record.updatedDate = nowIso();

    await window.KaPDB.upsert(window.KaPStores.STORE_NAMES.LIST_RECORDS, record);
    return record;
  }

  async function updateTemplateConfig(id, nextName, targetListId, targetListName) {
    var safeName = ensureValidTemplateName(nextName);
    var record = await window.KaPDB.readByKey(window.KaPStores.STORE_NAMES.LIST_RECORDS, id);

    if (!record || record.type !== TEMPLATE_TYPE) {
      throw new Error('Template not found.');
    }

    record.name = safeName;
    record.targetListId = normalizeOptionalString(targetListId);
    record.targetListName = normalizeOptionalString(targetListName);
    record.updatedDate = nowIso();

    await window.KaPDB.upsert(window.KaPStores.STORE_NAMES.LIST_RECORDS, record);
    return record;
  }

  async function deleteTemplate(id) {
    await window.KaPDB.remove(window.KaPStores.STORE_NAMES.LIST_RECORDS, id);
  }

  async function getTemplateItems(templateId) {
    await requireTemplateById(templateId);
    var units = await window.KaPDB.readAll(window.KaPStores.STORE_NAMES.UNIT_OF_MEASURES);
    var unitsById = {};
    units.forEach(function (unit) { unitsById[unit.id] = unit; });
    var listRecords = await getAllListRecords();
    var listNamesById = {};
    listRecords.forEach(function (listRecord) {
      listNamesById[listRecord.id] = listRecord.name || 'List';
    });

    var usageByItemId = {};
    var usageByName = {};

    var usageGroups = await Promise.all(listRecords.map(function (listRecord) {
      return readJoinRecordsByTemplateId(listRecord.id).then(function (joinRecords) {
        return {
          listRecord: listRecord,
          joinRecords: joinRecords || []
        };
      });
    }));

    usageGroups.forEach(function (usageGroup) {
      usageGroup.joinRecords.forEach(function (joinRecord) {
        var usageEntry = {
          listId: usageGroup.listRecord.id,
          listName: usageGroup.listRecord.name || 'List',
          quantity: joinRecord.quantity == null ? 1 : joinRecord.quantity
        };

        if (joinRecord.itemId) {
          if (!usageByItemId[joinRecord.itemId]) {
            usageByItemId[joinRecord.itemId] = [];
          }
          usageByItemId[joinRecord.itemId].push(usageEntry);
        }

        var nameKey = normalizeNameKey(joinRecord.name);
        if (nameKey) {
          if (!usageByName[nameKey]) {
            usageByName[nameKey] = [];
          }
          usageByName[nameKey].push(usageEntry);
        }
      });
    });

    var joinRecords = await readJoinRecordsByTemplateId(templateId);
    var detailItems = await Promise.all(
      joinRecords.map(async function (joinRecord) {
        var item = joinRecord.itemId
          ? await window.KaPDB.readByKey(window.KaPStores.STORE_NAMES.ITEMS, joinRecord.itemId)
          : null;
        if (!joinRecord.name && item && item.name) {
          joinRecord.name = item.name;
          await window.KaPDB.upsert(window.KaPStores.STORE_NAMES.LIST_RECORD_ITEMS, joinRecord);
        }

        var itemName = joinRecord.name || (item && item.name) || 'Unknown Item';
        var usageList = usageByItemId[joinRecord.itemId] || usageByName[normalizeNameKey(itemName)] || [];
        var usageListUniqueById = {};
        usageList.forEach(function (usageEntry) {
          usageListUniqueById[usageEntry.listId] = {
            listId: usageEntry.listId,
            listName: listNamesById[usageEntry.listId] || usageEntry.listName,
            quantity: usageEntry.quantity
          };
        });

        var listUsages = Object.keys(usageListUniqueById).map(function (listId) {
          return usageListUniqueById[listId];
        }).sort(function (left, right) {
          return String(left.listName || '').localeCompare(String(right.listName || ''), undefined, {
            sensitivity: 'base'
          });
        });

        return {
          id: joinRecord.id,
          listRecordId: joinRecord.listRecordId,
          itemId: joinRecord.itemId,
          name: itemName,
          quantity: joinRecord.quantity,
          quantityValue: joinRecord.quantityValue == null ? joinRecord.quantity : joinRecord.quantityValue,
          quantityText: joinRecord.quantityText || null,
          unitOfMeasureId: joinRecord.unitOfMeasureId || null,
          uomAbbreviation: joinRecord.unitOfMeasureId && unitsById[joinRecord.unitOfMeasureId]
            ? (unitsById[joinRecord.unitOfMeasureId].abbreviation || unitsById[joinRecord.unitOfMeasureId].name)
            : null,
          description: joinRecord.description,
          categoryId: (item && item.categoryId) || '',
          categoryName: (item && item.categoryName) || '',
          listUsages: listUsages,
          item: item || null
        };
      })
    );

    return sortByNameAscending(detailItems);
  }

  async function addItemToTemplate(templateId, itemId, name, quantity, description, unitOfMeasureId, quantityText, database) {
    var db = database || window.KaPDB;
    await requireTemplateById(templateId, db);
    var safeName = window.KaPItemEntryRules.ensureValidItemEntryName(name);

    var joinRecords = await readJoinRecordsByTemplateId(templateId, db);
    var existingByName = window.KaPItemEntryRules.findJoinRecordByName(joinRecords, safeName);

    if (existingByName) {
      if (database) {
        throw new Error('This item is already on this template.');
      }
      existingByName.quantity = window.KaPItemEntryRules.incrementQuantity(existingByName.quantity);
      existingByName.quantityValue = existingByName.quantity;
      existingByName.quantityText = String(existingByName.quantity);
      await db.upsert(window.KaPStores.STORE_NAMES.LIST_RECORD_ITEMS, existingByName);
      return existingByName;
    }

    await requireItemById(itemId, db);
    var joinRecord = {
      id: window.KaPIds.NewId(),
      listRecordId: templateId,
      itemId: itemId,
      name: safeName,
      quantity: window.KaPItemEntryRules.normalizeOptionalDecimalQuantity(quantity),
      quantityValue: window.KaPItemEntryRules.normalizeOptionalDecimalQuantity(quantity),
      quantityText: quantityText || null,
      unitOfMeasureId: unitOfMeasureId || null,
      description: window.KaPItemEntryRules.normalizeDescription(description)
    };

    await db.upsert(window.KaPStores.STORE_NAMES.LIST_RECORD_ITEMS, joinRecord);
    return joinRecord;
  }

  async function updateTemplateItem(templateId, templateItemId, name, quantity, description) {
    await requireTemplateById(templateId);
    var existing = await findJoinRecordById(templateId, templateItemId);
    if (!existing) {
      throw new Error('Template item not found.');
    }

    existing.name = window.KaPItemEntryRules.ensureValidItemEntryName(name);
    existing.quantity = window.KaPItemEntryRules.normalizeOptionalDecimalQuantity(quantity);
    existing.quantityValue = existing.quantity;
    existing.quantityText = quantity == null ? null : String(quantity);
    existing.description = window.KaPItemEntryRules.normalizeDescription(description);

    await window.KaPDB.upsert(window.KaPStores.STORE_NAMES.LIST_RECORD_ITEMS, existing);
    return existing;
  }

  async function removeItemFromTemplate(templateId, templateItemId) {
    await requireTemplateById(templateId);
    var existing = await findJoinRecordById(templateId, templateItemId);
    if (!existing) {
      return;
    }

    await window.KaPDB.remove(window.KaPStores.STORE_NAMES.LIST_RECORD_ITEMS, existing.id);
  }

  async function incrementTemplateItemQuantity(templateId, templateItemId) {
    await requireTemplateById(templateId);
    var existing = await findJoinRecordById(templateId, templateItemId);
    if (!existing) {
      throw new Error('Template item not found.');
    }

    var current = existing.quantity == null ? 1 : existing.quantity;
    existing.quantity = current + 1;
    existing.quantityValue = existing.quantity;
    existing.quantityText = String(existing.quantity);
    await window.KaPDB.upsert(window.KaPStores.STORE_NAMES.LIST_RECORD_ITEMS, existing);
    return existing;
  }

  async function decrementTemplateItemQuantity(templateId, templateItemId) {
    await requireTemplateById(templateId);
    var existing = await findJoinRecordById(templateId, templateItemId);
    if (!existing) {
      throw new Error('Template item not found.');
    }

    var current = existing.quantity == null ? 1 : existing.quantity;
    existing.quantity = current > 1 ? current - 1 : current;
    existing.quantityValue = existing.quantity;
    existing.quantityText = String(existing.quantity);
    await window.KaPDB.upsert(window.KaPStores.STORE_NAMES.LIST_RECORD_ITEMS, existing);
    return existing;
  }

  window.KaPTemplatesService = {
    getAllTemplates: getAllTemplates,
    createTemplate: createTemplate,
    renameTemplate: renameTemplate,
    updateTemplateConfig: updateTemplateConfig,
    deleteTemplate: deleteTemplate,
    getTemplateItems: getTemplateItems,
    addItemToTemplate: addItemToTemplate,
    updateTemplateItem: updateTemplateItem,
    removeItemFromTemplate: removeItemFromTemplate,
    incrementTemplateItemQuantity: incrementTemplateItemQuantity,
    decrementTemplateItemQuantity: decrementTemplateItemQuantity
  };
})();
