/* IndexedDB storage layer. No external dependencies. */
(() => {
  "use strict";
  const DB_NAME = "strength-companion";
  const DB_VERSION = 1;
  const STORES = ["exercises", "programs", "workouts", "settings", "backups"];
  let dbPromise;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const name of STORES) {
          if (!db.objectStoreNames.contains(name)) {
            const store = db.createObjectStore(name, { keyPath: "id" });
            if (name === "workouts" || name === "backups") store.createIndex("createdAt", "createdAt");
          }
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("Database upgrade is blocked by another open tab."));
    });
    return dbPromise;
  }

  async function getAll(storeName) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function get(storeName, id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const req = db.transaction(storeName, "readonly").objectStore(storeName).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function put(storeName, value) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Database write aborted."));
    });
  }

  /* Writes many records in one transaction: all of them are saved, or none are. */
  async function putAll(storeName, values) {
    const db = await openDB();
    const tx = db.transaction(storeName, "readwrite");
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(values);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Database write aborted."));
    });
    try {
      const store = tx.objectStore(storeName);
      for (const value of values) store.put(value);
    } catch (err) {
      try { tx.abort(); } catch {}
      done.catch(() => {});
      throw err;
    }
    return done;
  }

  async function remove(storeName, id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }

  /* Replaces everything except the snapshot store, so a restore never deletes the snapshots. */
  async function replaceAll(data) {
    const db = await openDB();
    const names = STORES.filter(n => n !== "backups");
    const tx = db.transaction(names, "readwrite");
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Restore aborted."));
    });
    try {
      for (const name of names) {
        const store = tx.objectStore(name);
        store.clear();
        for (const item of (data[name] || [])) store.put(item);
      }
    } catch (err) {
      /* A synchronous put() failure does not abort the transaction on its own; without this the clears would commit. */
      try { tx.abort(); } catch {}
      done.catch(() => {});
      throw err;
    }
    return done;
  }

  const SNAPSHOT_LIMITS = { automatic: 10, "pre-restore": 3 };
  async function snapshot(kind = "automatic") {
    const data = {};
    for (const name of STORES.filter(n => n !== "backups")) data[name] = await getAll(name);
    data.settings = data.settings.filter(x => x.id !== "draft-workout");
    const record = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), kind, data };
    await put("backups", record);
    const same = (await getAll("backups")).filter(b => (b.kind || "automatic") === kind).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const old of same.slice(SNAPSHOT_LIMITS[kind] || 10)) await remove("backups", old.id);
    return record;
  }

  async function exportAll() {
    const data = {};
    for (const name of STORES.filter(n => n !== "backups")) data[name] = await getAll(name);
    data.settings = data.settings.filter(x => x.id !== "draft-workout");
    return {
      app: "Strength Companion",
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      data
    };
  }

  function validateBackup(obj) {
    if (!obj || obj.app !== "Strength Companion" || obj.formatVersion !== 1 || !obj.data) {
      throw new Error("This file is not a supported Strength Companion backup.");
    }
    for (const name of STORES.filter(n => n !== "backups")) {
      if (!Array.isArray(obj.data[name])) throw new Error(`Backup is missing the ${name} collection.`);
      const bad = obj.data[name].findIndex(item => !item || typeof item !== "object" || !((typeof item.id === "string" && item.id) || Number.isFinite(item.id)));
      if (bad !== -1) throw new Error(`Backup ${name} entry ${bad + 1} is missing a valid id.`);
    }
    return obj.data;
  }

  window.StrengthDB = { openDB, getAll, get, put, putAll, remove, snapshot, exportAll, replaceAll, validateBackup, STORES };
})();
