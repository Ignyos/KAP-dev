(function () {
  function editorOptions(detailItem, history) {
    var latest = history[0] || null;
    var currentPrice = latest ? latest.price : null;
    return {
      title: 'Edit Item',
      confirmLabel: 'Save',
      itemNamePlaceholder: 'Item name',
      categoryPlaceholder: 'Search or type category',
      descriptionPlaceholder: 'Item notes',
      quantityPlaceholder: 'e.g. 1/2 or 1.5',
      quantityHelpText: 'Accepted formats: 1.5, 3/4, or 1 1/2',
      initialName: detailItem.name,
      initialQuantity: detailItem.quantityText != null
        ? detailItem.quantityText
        : (detailItem.quantityValue != null ? detailItem.quantityValue : detailItem.quantity),
      initialUnitOfMeasureId: detailItem.unitOfMeasureId || null,
      initialCategoryId: detailItem.categoryId,
      initialCategoryName: detailItem.categoryName,
      initialDescription: detailItem.description,
      showQuantityField: true,
      showCategoryField: true,
      enableSuggestions: false,
      validateQuantity: window.KaPItemDiscovery.validateOptionalDecimal,
      priceEditor: { price: currentPrice, history: history },
      getUnitOfMeasures: async function () {
        var units = await window.KaPRecipesService.getAllUnitOfMeasures({ includeInactive: true });
        var available = units.filter(function (unit) {
          return unit.isActive !== false || unit.id === detailItem.unitOfMeasureId
            || (currentPrice && unit.id === currentPrice.unitOfMeasureId);
        });
        if (currentPrice && !available.some(function (unit) { return unit.id === currentPrice.unitOfMeasureId; })) {
          available.push({ id: currentPrice.unitOfMeasureId, name: currentPrice.unitName, group: 'Unavailable' });
        }
        if (detailItem.unitOfMeasureId && !available.some(function (unit) { return unit.id === detailItem.unitOfMeasureId; })) {
          available.push({ id: detailItem.unitOfMeasureId, name: 'Unavailable unit', group: 'Unavailable' });
        }
        return available;
      },
      createUnitOfMeasure: function (name, abbreviation, group, behavior, step) {
        return window.KaPRecipesService.createUnitOfMeasure(name, abbreviation, group, behavior, step);
      },
      getAllCategories: function () { return window.KaPCategoriesService.getAllCategories(); },
      searchCategories: function (query) { return window.KaPCategoriesService.searchCategories(query); },
      resolveExactCategory: function (name) { return window.KaPCategoriesService.resolveExactCategory(name); },
      createCategory: function (name) { return window.KaPCategoriesService.createCategory(name); },
      deleteCategory: function (category) { return window.KaPCategoriesService.deleteCategory(category.id); }
    };
  }

  async function edit(listRecord, detailItem) {
    try {
      var history = await window.KaPDB.readItemPriceHistory(detailItem.itemId);
      var latest = history[0] || null;
      var result = await window.KaPUI.ShowDiscoveryItemModal(editorOptions(detailItem, history));

      if (result === null) {
        return;
      }

      result.priceRevision = latest ? latest.id : null;
      await window.KaPDB.saveListItemEdit(listRecord.id, listRecord.type, detailItem.id, result);
    } catch (error) {
      await window.KaPUI.ShowAlert({
        title: 'Error',
        message: error.message || 'Unable to update item.'
      });
    }
  }

  async function add(config) {
    try {
      var discovery = window.KaPItemDiscovery.buildAddItemModalOptions({
        title: config.title,
        currentContextLabel: config.currentContextLabel,
        detailItems: config.detailItems
      });
      discovery.selectionOnly = true;
      discovery.confirmLabel = 'Next';
      var selection = await window.KaPUI.ShowDiscoveryItemModal(discovery);
      if (!selection) {
        return;
      }

      var item = selection.item;
      var history = item ? await window.KaPDB.readItemPriceHistory(item.id) : [];
      var options = editorOptions({
        name: selection.name,
        quantity: 1,
        categoryId: item && item.categoryId,
        categoryName: item && item.categoryName,
        description: ''
      }, history);
      options.title = config.editorTitle || 'Edit Item';
      options.showOptionalField = config.showOptionalField === true;
      options.optionalLabel = 'Mark ingredient as optional';
      options.onSave = async function (values) {
        if ((config.detailItems || []).some(function (entry) {
          return String(entry.name || '').trim().toLowerCase() === values.name.toLowerCase();
        })) {
          throw new Error('This item is already on this ' + config.currentContextLabel + '.');
        }
        values.priceRevision = history.length ? history[0].id : null;
        await window.KaPDB.saveAddedItem(item, values, config.addToRecord);
      };
      await window.KaPUI.ShowDiscoveryItemModal(options);
    } catch (error) {
      await window.KaPUI.ShowAlert({
        title: 'Error',
        message: error.message || 'Unable to add item.'
      });
    }
  }

  window.KaPItemEditor = { edit: edit, add: add };
})();
