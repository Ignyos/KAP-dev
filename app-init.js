var AppInit = {
  isDevHost: function () {
    var hostname = String(window.location && window.location.hostname || '').toLowerCase();
    hostname = hostname.replace(/\.$/, '');
    if (hostname.indexOf('www.') === 0) {
      hostname = hostname.slice(4);
    }
    return hostname === 'kap-dev.ignyos.com';
  },
  applyDevHostGuards: function () {
    if (!AppInit.isDevHost()) {
      return;
    }

    document.body.classList.add('is-dev-host');

    var banner = document.createElement('div');
    banner.className = 'dev-host-banner';
    banner.textContent = 'Developer Preview: kap-dev.ignyos.com';
    document.body.insertBefore(banner, document.body.firstChild);

    var robotsMeta = document.createElement('meta');
    robotsMeta.name = 'robots';
    robotsMeta.content = 'noindex, nofollow, noarchive';
    document.head.appendChild(robotsMeta);
  },
  initialize: async function () {
    AppInit.applyDevHostGuards();
    if (window.KaPDB.isAiRecipeTest) {
      var testBanner = document.createElement('div');
      testBanner.className = 'dev-host-banner';
      testBanner.textContent = 'AI recipe development test: isolated local database. Do not use for production data.';
      document.body.insertBefore(testBanner, document.body.firstChild);
    }
    window.KaPSettings.applyTheme(window.KaPSettings.get(window.KaPSettings.KEYS.THEME));
    window.KaPSettings.applyTextSize(window.KaPSettings.get(window.KaPSettings.KEYS.TEXT_SIZE));
    await window.KaPDB.open();
    await window.KaPMainPage.initialize();
    window.KaPWhatsNew.initialize().catch(function (error) {
      console.error('Unable to load announcements:', error);
    });
  }
};
