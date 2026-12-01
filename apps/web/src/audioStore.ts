// Eski "Sesler" ekranından bu telefona kaydedilmiş dosyalar (IndexedDB). Ekran kaldırıldı;
// daha önce seçilmiş dosyalar çalmaya devam etsin diye yalnızca okuma kaldı.
import type { MusicCue } from "@vk/engine";

export interface StoredTrack {
  cue: MusicCue;
  name: string;
  blob: Blob;
  /** Parçanın kaçıncı saniyesinden başlasın (döngü / tekrar da buradan başlar). */
  startSec?: number;
  /** Döngünün / parçanın biteceği saniye (boşsa dosyanın sonu). */
  endSec?: number;
}

const DB = "vk-audio";
const STORE = "tracks";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "cue" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = run(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const getTrack = (cue: MusicCue) => tx<StoredTrack | undefined>("readonly", (s) => s.get(cue) as IDBRequest<StoredTrack | undefined>);
