(function () {
  var DATABASE_NAME = window.KaPDB.isAiRecipeTest
    ? 'ignyos.kap.ai-key-vault-test'
    : 'ignyos.kap.ai-key-vault';
  var DATABASE_VERSION = 1;
  var STORE_NAME = 'encryptedKeys';
  var RECORD_ID = 'gemini-api-key';
  var PBKDF2_ITERATIONS = 600000;
  var sessionKey = '';
  var sessionKeySource = '';

  function openDatabase() {
    if (!window.indexedDB) {
      return Promise.reject(new Error('This browser does not support IndexedDB, which is required to save an encrypted Gemini key.'));
    }

    return new Promise(function (resolve, reject) {
      var request = window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      var settled = false;
      request.onupgradeneeded = function (event) {
        if (!event.target.result.objectStoreNames.contains(STORE_NAME)) {
          event.target.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      request.onerror = function () {
        if (settled) return;
        settled = true;
        reject(request.error || new Error('Could not open encrypted Gemini key storage.'));
      };
      request.onblocked = function () {
        if (settled) return;
        settled = true;
        reject(new Error('Encrypted Gemini key storage is blocked. Close other KAP tabs and try again.'));
      };
      request.onsuccess = function () {
        if (settled) {
          request.result.close();
          return;
        }
        settled = true;
        resolve(request.result);
      };
    });
  }

  async function withStore(mode, action) {
    var database = await openDatabase();
    try {
      return await new Promise(function (resolve, reject) {
        var transaction;
        try {
          transaction = database.transaction(STORE_NAME, mode);
        } catch (error) {
          reject(error);
          return;
        }
        var result;
        transaction.oncomplete = function () { resolve(result); };
        transaction.onerror = function () {
          reject(transaction.error || new Error('Encrypted Gemini key storage failed.'));
        };
        transaction.onabort = function () {
          reject(transaction.error || new Error('Encrypted Gemini key storage was interrupted.'));
        };
        try {
          action(transaction.objectStore(STORE_NAME), function (value) { result = value; });
        } catch (error) {
          try {
            transaction.abort();
          } catch (_abortError) {
            reject(error);
          }
          reject(error);
        }
      });
    } finally {
      database.close();
    }
  }

  function getCrypto() {
    if (!window.crypto || !window.crypto.subtle || !window.crypto.getRandomValues) {
      throw new Error('This browser does not support the encryption needed to save a Gemini key. Use a one-session key instead.');
    }
    return window.crypto;
  }

  function getEnvelope() {
    return withStore('readonly', function (store, setResult) {
      var request = store.get(RECORD_ID);
      request.onsuccess = function () { setResult(request.result); };
    });
  }

  async function deriveEncryptionKey(password, salt) {
    var crypto = getCrypto();
    var material = await crypto.subtle.importKey(
      'raw',
      new window.TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function saveEncryptedKey(apiKey, password) {
    if (typeof apiKey !== 'string' || !apiKey.trim()) {
      throw new Error('Enter a Gemini API key.');
    }
    if (typeof password !== 'string' || !password) {
      throw new Error('Enter a password to protect the saved key.');
    }

    var crypto = getCrypto();
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var encryptionKey = await deriveEncryptionKey(password, salt);
    var ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv },
      encryptionKey,
      new window.TextEncoder().encode(apiKey.trim())
    );
    var envelope = {
      id: RECORD_ID,
      version: 1,
      iterations: PBKDF2_ITERATIONS,
      salt: salt,
      iv: iv,
      ciphertext: ciphertext
    };
    await withStore('readwrite', function (store) {
      store.put(envelope);
    });
    sessionKey = apiKey.trim();
    sessionKeySource = 'saved';
  }

  async function unlock(password) {
    if (typeof password !== 'string' || !password) {
      throw new Error('Enter the password used to protect the saved Gemini key.');
    }
    var envelope = await getEnvelope();
    if (!envelope) {
      throw new Error('No saved Gemini key was found. Save a key in Settings or use one for this session.');
    }
    if (envelope.version !== 1 || envelope.iterations !== PBKDF2_ITERATIONS
      || !envelope.salt || !envelope.iv || !envelope.ciphertext) {
      throw new Error('The saved Gemini key data is unreadable. Remove it in Settings and enter your key again.');
    }

    var encryptionKey = await deriveEncryptionKey(password, new Uint8Array(envelope.salt));
    var plaintext;
    try {
      plaintext = await getCrypto().subtle.decrypt(
        { name: 'AES-GCM', iv: new Uint8Array(envelope.iv) },
        encryptionKey,
        envelope.ciphertext
      );
    } catch (error) {
      if (error && error.name === 'OperationError') {
        throw new Error('Could not unlock the saved Gemini key. Check the password, or remove the saved key in Settings and enter your API key again.');
      }
      throw error;
    }
    var key = new window.TextDecoder().decode(plaintext);
    if (!key.trim()) {
      throw new Error('The saved Gemini key data is unreadable. Remove it in Settings and enter your key again.');
    }
    sessionKey = key;
    sessionKeySource = 'saved';
  }

  async function useOneSessionKey(apiKey) {
    if (typeof apiKey !== 'string' || !apiKey.trim()) {
      throw new Error('Enter a Gemini API key.');
    }
    sessionKey = apiKey.trim();
    sessionKeySource = 'one-session';
  }

  async function hasSavedKey() {
    return !!(await getEnvelope());
  }

  async function removeSavedKey() {
    await withStore('readwrite', function (store) {
      store.delete(RECORD_ID);
    });
    sessionKey = '';
    sessionKeySource = '';
  }

  function lock() {
    sessionKey = '';
    sessionKeySource = '';
  }

  function isUnlocked() {
    return !!sessionKey;
  }

  function isSavedKeyUnlocked() {
    return sessionKeySource === 'saved';
  }

  function getSessionKey() {
    if (!sessionKey) {
      throw new Error('No Gemini API key is unlocked. Enter a one-session key or unlock a saved key.');
    }
    return sessionKey;
  }

  window.addEventListener('pagehide', lock);

  window.KaPAiKeyVault = {
    saveEncryptedKey: saveEncryptedKey,
    unlock: unlock,
    useOneSessionKey: useOneSessionKey,
    hasSavedKey: hasSavedKey,
    removeSavedKey: removeSavedKey,
    lock: lock,
    isUnlocked: isUnlocked,
    isSavedKeyUnlocked: isSavedKeyUnlocked,
    getSessionKey: getSessionKey
  };
})();
