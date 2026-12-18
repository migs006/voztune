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

/**
 * Erros do IndexedDB vêm em inglês e variam por navegador: os de falta de espaço viram uma
 * mensagem em português (o nome QuotaExceededError fica, para quem precisar distinguir).
 */
export function storageError(e: unknown): Error {
  const x = e as { name?: string; message?: string } | null;
  if (x && (x.name === 'QuotaExceededError' || x.name === 'NS_ERROR_DOM_QUOTA_REACHED')) {
    const err = new Error('O navegador está sem espaço para guardar o arquivo. Apague exportações ou áudios antigos na Biblioteca e tente de novo.');
    err.name = 'QuotaExceededError';
    return err;
  }
  if (x && x.name === 'InvalidStateError') {
    const err = new Error('O navegador não deixou guardar o arquivo (janela anônima ou armazenamento bloqueado para este site).');
    err.name = 'InvalidStateError';
    return err;
  }
  const err = new Error('O navegador não conseguiu acessar os arquivos do site (' + (x?.message || String(e)) + ').');
  err.name = x?.name || 'Error';
  return err;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    let req: IDBRequest<T>;
    try {
      const t = db.transaction(STORE, mode);
      req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = () => reject(storageError(t.error || req.error));
      t.onabort = () => reject(storageError(t.error || new Error('transação abortada')));
    } catch (e) {
      reject(storageError(e));
    }
  }), (e) => { throw storageError(e); });
}

export const blobs = {
  put: (id: string, blob: Blob) => tx('readwrite', (s) => s.put(blob, id)).then(() => undefined),
  get: (id: string) => tx<Blob | undefined>('readonly', (s) => s.get(id)),
  del: (id: string) => tx('readwrite', (s) => s.delete(id)).then(() => undefined),
  clear: () => tx('readwrite', (s) => s.clear()).then(() => undefined),
  keys: () => tx<IDBValidKey[]>('readonly', (s) => s.getAllKeys()).then((k) => k.map(String)),
};
