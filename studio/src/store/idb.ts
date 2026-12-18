/* Arquivos de áudio ficam no IndexedDB do navegador (só neste computador). */
const DB_NAME = 'voztune';
const STORE = 'blobs';
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => {
        const db = req.result;
        // outra aba atualizou o banco ou o navegador fechou a conexão: abre de novo na próxima vez
        db.onversionchange = () => { db.close(); dbp = null; };
        db.onclose = () => { dbp = null; };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
    dbp.catch(() => { dbp = null; });
  }
  return dbp;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req.result);
    t.onerror = () => reject(t.error || req.error);
    t.onabort = () => reject(t.error || new Error('transação abortada'));
  }));
}

export const blobs = {
  put: (id: string, blob: Blob) => tx('readwrite', (s) => s.put(blob, id)).then(() => undefined),
  get: (id: string) => tx<Blob | undefined>('readonly', (s) => s.get(id)),
  del: (id: string) => tx('readwrite', (s) => s.delete(id)).then(() => undefined),
  clear: () => tx('readwrite', (s) => s.clear()).then(() => undefined),
  keys: () => tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys()).then((k) => k.map(String)),
};
