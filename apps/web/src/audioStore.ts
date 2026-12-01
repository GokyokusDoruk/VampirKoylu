// Oda kurucusunun seçtiği müzik dosyaları yalnızca bu telefonun tarayıcı deposunda (IndexedDB) durur;
// sunucuya yüklenmez, domainde yayınlanmaz (docs/02 §8.2).
import type { MusicCue } from "@vk/engine";

export interface StoredTrack {
  cue: MusicCue;
  name: string;
  blob: Blob;
  /** Parçanın kaçıncı saniyesinden başlasın (döngü / tekrar da buradan başlar). */
  startSec?: number;
}

/** Yuva başına önerilen başlangıç saniyesi (ör. köylü ölüm sesi 3. saniyeden). */
export const DEFAULT_START_SEC: Partial<Record<MusicCue, number>> = { VILLAGER_DEATH: 3, ENISTE_DEATH: 5 };
export const startSecOf = (t: StoredTrack) => t.startSec ?? DEFAULT_START_SEC[t.cue] ?? 0;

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

export const listTracks = () => tx<StoredTrack[]>("readonly", (s) => s.getAll() as IDBRequest<StoredTrack[]>);
export const getTrack = (cue: MusicCue) => tx<StoredTrack | undefined>("readonly", (s) => s.get(cue) as IDBRequest<StoredTrack | undefined>);
export const saveTrack = (t: StoredTrack) => tx("readwrite", (s) => s.put(t));
export const deleteTrack = (cue: MusicCue) => tx("readwrite", (s) => s.delete(cue));

const VOLUME_KEY = "vk.musicVolume";
export function loadMusicVolume(): number {
  const v = Number(localStorage.getItem(VOLUME_KEY));
  return Number.isFinite(v) && v > 0 ? Math.min(v, 1) : 1;
}
export function saveMusicVolume(v: number): void {
  localStorage.setItem(VOLUME_KEY, String(v));
}
