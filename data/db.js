(function () {
  var hostname = String(window.location && window.location.hostname || '').toLowerCase();
  var isAiRecipeTest = (hostname === 'localhost' || hostname === '127.0.0.1')
    && new URLSearchParams(window.location.search).get('kap-ai-test') === '1';
  var DATABASE_NAME = isAiRecipeTest ? 'ignyos.kap.ai-recipe-test' : 'ignyos.kap';
  var DATABASE_VERSION = 12;

  var state = {
    db: null,
    openingPromise: null
  };

  function clearOpenState(db) {
    if (!db || state.db === db) {
      state.db = null;
    }
    state.openingPromise = null;
  }

  function isConnectionClosingError(error) {
    if (!error) {
      return false;
    }

    if (error.name === 'InvalidStateError') {
      return true;
    }

    return String(error.message || '').toLowerCase().indexOf('connection is closing') >= 0;
  }

  function requestToPromise(request) {
    return new Promise(function (resolve, reject) {
      request.onsuccess = function () {
        resolve(request.result);
      };
      request.onerror = function () {
        reject(request.error);
      };
    });
  }

  function transactionDone(transaction) {
    return new Promise(function (resolve, reject) {
      transaction.oncomplete = function () {
        resolve();
      };
      transaction.onabort = function () {
        reject(transaction.error || new Error('Transaction aborted.'));
      };
      transaction.onerror = function () {
        reject(transaction.error || new Error('Transaction failed.'));
      };
    });
  }

  async function withDatabase(action) {
    var attempts = 0;

    while (attempts < 2) {
      var db = await open();

      try {
        return await action(db);
      } catch (error) {
        if (attempts === 0 && isConnectionClosingError(error)) {
          try {
            db.close();
          } catch (_closeError) {
            // Ignore close failures while recovering from an invalid connection.
          }
          clearOpenState(db);
          attempts += 1;
          continue;
        }

        throw error;
      }
    }
  }

  async function readAll(storeName) {
    return withDatabase(async function (db) {
      var tx = db.transaction(storeName, 'readonly');
      var store = tx.objectStore(storeName);
      var records = await requestToPromise(store.getAll());
      await transactionDone(tx);
      return records;
    });
  }

  async function readAllFromIndex(storeName, indexName, indexKey) {
    return withDatabase(async function (db) {
      var tx = db.transaction(storeName, 'readonly');
      var store = tx.objectStore(storeName);
      var index = store.index(indexName);
      var records = await requestToPromise(index.getAll(indexKey));
      await transactionDone(tx);
      return records;
    });
  }

  async function readByKey(storeName, key) {
    return withDatabase(async function (db) {
      var tx = db.transaction(storeName, 'readonly');
      var store = tx.objectStore(storeName);
      var record = await requestToPromise(store.get(key));
      await transactionDone(tx);
      return record;
    });
  }

  function sortPriceHistory(records) {
    return records.sort(function (left, right) {
      return Date.parse(right.changedAt) - Date.parse(left.changedAt)
        || String(right.id).localeCompare(String(left.id));
    });
  }

  async function readItemPriceHistory(itemId) {
    if (!itemId) {
      return [];
    }

    return sortPriceHistory(await readAllFromIndex(
      window.KaPStores.STORE_NAMES.ITEM_PRICE_HISTORY,
      window.KaPStores.INDEX_NAMES.ITEM_PRICE_HISTORY_BY_ITEM_ID,
      itemId
    ));
  }

  async function saveAddedItem(selectedItem, values, addToRecord) {
    return withDatabase(async function (db) {
      var names = window.KaPStores.STORE_NAMES;
      var tx = db.transaction([
        names.LIST_RECORDS, names.LIST_RECORD_ITEMS, names.ITEMS, names.ITEM_PRICE_HISTORY,
        names.RECIPE_VERSIONS, names.RECIPE_INSTRUCTIONS, names.UNIT_OF_MEASURES
      ], 'readwrite');
      var transactionDb = {
        readByKey: function (storeName, key) {
          return requestToPromise(tx.objectStore(storeName).get(key));
        },
        readAllFromIndex: function (storeName, indexName, key) {
          return requestToPromise(tx.objectStore(storeName).index(indexName).getAll(key));
        },
        upsert: function (storeName, value) {
          return requestToPromise(tx.objectStore(storeName).put(value));
        }
      };
      try {
        var itemStore = tx.objectStore(names.ITEMS);
        var item;
        if (selectedItem) {
          item = await requestToPromise(itemStore.get(selectedItem.id));
          if (!item) {
            throw new Error('The selected item no longer exists. Search again.');
          }
        } else {
          var allItems = await requestToPromise(itemStore.getAll());
          if (allItems.some(function (candidate) {
            return String(candidate.name || '').trim().toLowerCase() === values.name.toLowerCase();
          })) {
            throw new Error('An item with this name now exists. Search again to review its price.');
          }
          item = { id: window.KaPIds.NewId(), name: values.name, description: '' };
        }

        var historyStore = tx.objectStore(names.ITEM_PRICE_HISTORY);
        if (values.priceChanged) {
          var records = await requestToPromise(historyStore.index(window.KaPStores.INDEX_NAMES.ITEM_PRICE_HISTORY_BY_ITEM_ID).getAll(item.id));
          var latest = sortPriceHistory(records)[0] || null;
          if ((latest ? latest.id : null) !== values.priceRevision) {
            throw new Error('The price changed while this editor was open. Reopen the item and try again.');
          }
          var timestamp = latest ? Math.max(Date.now(), Date.parse(latest.changedAt) + 1) : Date.now();
          await requestToPromise(historyStore.put({
            id: window.KaPIds.NewId(),
            itemId: item.id,
            changedAt: new Date(timestamp).toISOString(),
            price: values.price
          }));
        }

        item.categoryId = values.categoryId;
        item.categoryName = values.categoryName;
        await requestToPromise(itemStore.put(item));
        await addToRecord(item.id, values, transactionDb);
        await transactionDone(tx);
      } catch (error) {
        try {
          tx.abort();
        } catch (abortError) {
          if (abortError.name !== 'InvalidStateError') {
            throw abortError;
          }
        }
        throw error;
      }
    });
  }

  async function saveListItemEdit(listId, listType, listItemId, values) {
    return withDatabase(async function (db) {
      var names = window.KaPStores.STORE_NAMES;
      var tx = db.transaction([names.LIST_RECORDS, names.LIST_RECORD_ITEMS, names.ITEMS, names.ITEM_PRICE_HISTORY], 'readwrite');
      try {
        var list = await requestToPromise(tx.objectStore(names.LIST_RECORDS).get(listId));
        var joinStore = tx.objectStore(names.LIST_RECORD_ITEMS);
        var joinRecord = await requestToPromise(joinStore.get(listItemId));
        if (!list || list.type !== listType || !joinRecord || joinRecord.listRecordId !== listId) {
          throw new Error('List item not found.');
        }

        var itemStore = tx.objectStore(names.ITEMS);
        var itemId = joinRecord.itemId || window.KaPIds.NewId();
        var item = await requestToPromise(itemStore.get(itemId));
        if (!item) {
          item = { id: itemId, name: values.name, description: '' };
        }

        var historyStore = tx.objectStore(names.ITEM_PRICE_HISTORY);
        if (values.priceChanged) {
          var records = await requestToPromise(historyStore.index(window.KaPStores.INDEX_NAMES.ITEM_PRICE_HISTORY_BY_ITEM_ID).getAll(itemId));
          var latest = sortPriceHistory(records)[0] || null;
          if ((latest ? latest.id : null) !== values.priceRevision) {
            throw new Error('The price changed while this editor was open. Reopen the item and try again.');
          }

          var timestamp = Date.now();
          if (latest) {
            timestamp = Math.max(timestamp, Date.parse(latest.changedAt) + 1);
          }
          await requestToPromise(historyStore.put({
            id: window.KaPIds.NewId(),
            itemId: itemId,
            changedAt: new Date(timestamp).toISOString(),
            price: values.price
          }));
        }

        joinRecord.itemId = itemId;
        joinRecord.name = values.name;
        joinRecord.quantity = values.quantity;
        joinRecord.quantityValue = values.quantity;
        joinRecord.quantityText = values.quantityText;
        joinRecord.unitOfMeasureId = values.unitOfMeasureId;
        joinRecord.description = values.description;
        item.categoryId = values.categoryId;
        item.categoryName = values.categoryName;
        await requestToPromise(joinStore.put(joinRecord));
        await requestToPromise(itemStore.put(item));
        await transactionDone(tx);
        return joinRecord;
      } catch (error) {
        try {
          tx.abort();
        } catch (abortError) {
          if (abortError.name !== 'InvalidStateError') {
            throw abortError;
          }
        }
        throw error;
      }
    });
  }

  async function upsert(storeName, value) {
    return withDatabase(async function (db) {
      var tx = db.transaction(storeName, 'readwrite');
      var store = tx.objectStore(storeName);
      await requestToPromise(store.put(value));
      await transactionDone(tx);
      return value;
    });
  }

  function canTrackTombstone(db, storeName, key) {
    var tombstoneStoreName = window.KaPStores && window.KaPStores.STORE_NAMES
      ? window.KaPStores.STORE_NAMES.SYNC_TOMBSTONES
      : 'syncTombstones';
    if (!db.objectStoreNames.contains(tombstoneStoreName)) {
      return false;
    }

    if (storeName === tombstoneStoreName || key === null || key === undefined || key === '') {
      return false;
    }

    return true;
  }

  function buildTombstone(storeName, key) {
    var timestamp = new Date().toISOString();
    return {
      id: String(storeName) + '::' + String(key),
      storeName: String(storeName),
      recordId: String(key),
      deletedDate: timestamp,
      updatedDate: timestamp,
      createdDate: timestamp
    };
  }

  async function remove(storeName, key, options) {
    return withDatabase(async function (db) {
      var skipTombstone = options && options.skipTombstone === true;
      var includeTombstone = !skipTombstone && canTrackTombstone(db, storeName, key);
      var tombstoneStoreName = window.KaPStores && window.KaPStores.STORE_NAMES
        ? window.KaPStores.STORE_NAMES.SYNC_TOMBSTONES
        : 'syncTombstones';
      var txStores = includeTombstone ? [storeName, tombstoneStoreName] : [storeName];
      var tx = db.transaction(txStores, 'readwrite');
      var store = tx.objectStore(storeName);

      await requestToPromise(store.delete(key));

      if (includeTombstone) {
        var tombstoneStore = tx.objectStore(tombstoneStoreName);
        await requestToPromise(tombstoneStore.put(buildTombstone(storeName, key)));
      }

      await transactionDone(tx);
    });
  }

  async function removeHard(storeName, key) {
    await remove(storeName, key, { skipTombstone: true });
  }

  async function clearStore(storeName) {
    return withDatabase(async function (db) {
      var tx = db.transaction(storeName, 'readwrite');
      var store = tx.objectStore(storeName);
      await requestToPromise(store.clear());
      await transactionDone(tx);
    });
  }

  async function replaceStores(recordsByStore) {
    return withDatabase(async function (db) {
      var storeNames = Object.keys(recordsByStore || {});
      if (storeNames.length === 0) {
        return;
      }

      var tx = db.transaction(storeNames, 'readwrite');

      for (var i = 0; i < storeNames.length; i++) {
        var storeName = storeNames[i];
        var store = tx.objectStore(storeName);
        await requestToPromise(store.clear());

        var records = recordsByStore[storeName];
        if (!Array.isArray(records)) {
          throw new Error('Import payload for "' + storeName + '" must be an array.');
        }

        for (var j = 0; j < records.length; j++) {
          await requestToPromise(store.put(records[j]));
        }
      }

      await transactionDone(tx);
    });
  }

  async function saveAiRecipeImport(expected, recordsByStore) {
    var names = window.KaPStores.STORE_NAMES;
    var checkedStores = [names.ITEMS, names.UNIT_OF_MEASURES, names.TAGS];
    var writeStores = [
      names.LIST_RECORDS, names.LIST_RECORD_ITEMS, names.RECIPE_VERSIONS,
      names.RECIPE_INSTRUCTIONS, names.ITEMS, names.UNIT_OF_MEASURES,
      names.TAGS, names.RECIPE_TAG_MAP
    ];
    var db = await open();
    var tx = db.transaction(writeStores, 'readwrite');
    var completion = transactionDone(tx);
    function stable(records) {
      return JSON.stringify((records || []).slice().sort(function (a, b) {
        return String(a.id).localeCompare(String(b.id));
      }));
    }

    try {
      for (var i = 0; i < checkedStores.length; i++) {
        var storeName = checkedStores[i];
        var current = await requestToPromise(tx.objectStore(storeName).getAll());
        if (stable(current) !== stable(expected[storeName])) {
          throw new Error('Items, units, or tags changed during import. Start again to review the current data.');
        }
      }

      for (var j = 0; j < writeStores.length; j++) {
        var name = writeStores[j];
        var entries = recordsByStore[name] || [];
        for (var k = 0; k < entries.length; k++) {
          await requestToPromise(tx.objectStore(name).add(entries[k]));
        }
      }
      await completion;
    } catch (error) {
      try {
        tx.abort();
      } catch (abortError) {
        if (abortError.name !== 'InvalidStateError') {
          throw abortError;
        }
      }
      try {
        await completion;
      } catch (_transactionError) {
        // Preserve the original import error.
      }
      throw error;
    }
  }

  async function saveAiRecipeTestImport(expected, recordsByStore) {
    if (!isAiRecipeTest) {
      throw new Error('AI recipe test imports are only available in the local test database.');
    }
    return saveAiRecipeImport(expected, recordsByStore);
  }

  function open() {
    if (state.db) {
      return Promise.resolve(state.db);
    }

    if (state.openingPromise) {
      return state.openingPromise;
    }

    state.openingPromise = new Promise(function (resolve, reject) {
      var request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

      request.onerror = function () {
        state.openingPromise = null;
        reject(request.error);
      };

      request.onupgradeneeded = function (event) {
        window.KaPStores.upgrade(event.target.result, event.oldVersion || 0, event.target.transaction);
      };

      request.onsuccess = function () {
        var db = request.result;
        db.onclose = function () {
          clearOpenState(db);
        };
        db.onversionchange = function () {
          try {
            db.close();
          } finally {
            clearOpenState(db);
          }
        };
        state.db = db;
        state.openingPromise = null;
        resolve(state.db);
      };
    });

    return state.openingPromise;
  }

  window.KaPDB = {
    isAiRecipeTest: isAiRecipeTest,
    open: open,
    readAll: readAll,
    readAllFromIndex: readAllFromIndex,
    readByKey: readByKey,
    readItemPriceHistory: readItemPriceHistory,
    saveListItemEdit: saveListItemEdit,
    saveAddedItem: saveAddedItem,
    upsert: upsert,
    remove: remove,
    removeHard: removeHard,
    clearStore: clearStore,
    replaceStores: replaceStores,
    saveAiRecipeImport: saveAiRecipeImport,
    saveAiRecipeTestImport: saveAiRecipeTestImport,
    DB_VERSION: DATABASE_VERSION
  };
})();
