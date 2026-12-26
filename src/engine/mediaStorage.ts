import { EditorProject, MediaAsset } from '../types/editor';

const DB_NAME = 'foxcut_media_vault_v1';
const DB_VERSION = 1;
const STORE_NAME = 'media_blobs';

interface StoredMediaRecord {
  id: string;
  blob: Blob;
  name: string;
  kind: 'video' | 'image' | 'audio';
  duration: number;
  width?: number;
  height?: number;
  thumbnail?: string;
  waveform?: number[];
  createdAt: number;
}

const liveUrlCache = new Map<string, string>();
let dbPromise: Promise<IDBDatabase> | null = null;

function openMediaDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Failed to open FoxCut Media DB'));
    };
  });
  return dbPromise;
}

export function registerLiveMediaUrl(storageId: string, url: string) {
  if (storageId && url) {
    liveUrlCache.set(storageId, url);
  }
}

export async function saveMediaRecordToVault(
  record: Omit<StoredMediaRecord, 'createdAt'>
): Promise<boolean> {
  try {
    const db = await openMediaDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({ ...record, createdAt: Date.now() } satisfies StoredMediaRecord);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function getMediaRecordFromVault(id: string): Promise<StoredMediaRecord | null> {
  if (!id) return null;
  try {
    const db = await openMediaDb();
    return await new Promise<StoredMediaRecord | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as StoredMediaRecord) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function getHydratedMediaUrl(storageId: string): Promise<string | null> {
  if (!storageId) return null;
  const cached = liveUrlCache.get(storageId);
  if (cached) return cached;

  const rec = await getMediaRecordFromVault(storageId);
  if (!rec || !rec.blob) return null;

  const url = URL.createObjectURL(rec.blob);
  liveUrlCache.set(storageId, url);
  return url;
}

/**
 * Restores live blob: URLs for every clip in a saved project after reopening the app.
 */
export async function hydrateProjectMedia(project: EditorProject): Promise<EditorProject> {
  let changed = false;
  const hydratedClips = await Promise.all(
    project.clips.map(async (clip) => {
      if (clip.kind === 'sticker' && clip.sticker?.stickerType === 'custom-png') {
        const key = clip.sticker.mediaStorageId || clip.mediaStorageId || clip.assetId;
        if (!key) return clip;
        const freshUrl = await getHydratedMediaUrl(key);
        if (!freshUrl) return clip;
        if (freshUrl !== clip.sticker.customImageSrc || freshUrl !== clip.src || clip.mediaStorageId !== key) {
          changed = true;
          return {
            ...clip,
            mediaStorageId: key,
            src: freshUrl,
            thumbnail: freshUrl,
            sticker: {
              ...clip.sticker,
              customImageSrc: freshUrl,
              mediaStorageId: key,
            },
          };
        }
        return clip;
      }
      if (clip.kind !== 'video' && clip.kind !== 'image' && clip.kind !== 'audio') {
        return clip;
      }
      if (clip.synthPresetId || clip.src?.startsWith('synth:')) {
        return clip;
      }
      const key = clip.mediaStorageId || clip.assetId;
      if (!key) return clip;

      const freshUrl = await getHydratedMediaUrl(key);
      if (!freshUrl) return clip;

      const nextThumb =
        clip.kind === 'image' && (!clip.thumbnail || clip.thumbnail.startsWith('blob:'))
          ? freshUrl
          : clip.thumbnail;

      if (freshUrl !== clip.src || nextThumb !== clip.thumbnail || clip.mediaStorageId !== key) {
        changed = true;
        return {
          ...clip,
          mediaStorageId: key,
          src: freshUrl,
          thumbnail: nextThumb,
        };
      }
      return clip;
    })
  );

  return changed ? { ...project, clips: hydratedClips } : project;
}

/**
 * Loads all user-imported media assets persisted offline in IndexedDB so the media library survives restarts.
 */
export async function loadVaultMediaAssets(): Promise<MediaAsset[]> {
  try {
    const db = await openMediaDb();
    const records = await new Promise<StoredMediaRecord[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as StoredMediaRecord[]) : []);
      req.onerror = () => resolve([]);
    });

    records.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    return records.map((rec) => {
      let url = liveUrlCache.get(rec.id);
      if (!url) {
        url = URL.createObjectURL(rec.blob);
        liveUrlCache.set(rec.id, url);
      }
      return {
        id: rec.id,
        mediaStorageId: rec.id,
        name: rec.name,
        kind: rec.kind,
        src: url,
        thumbnail: rec.kind === 'image' ? url : rec.thumbnail,
        duration: rec.duration,
        width: rec.width,
        height: rec.height,
        waveform: rec.waveform,
      };
    });
  } catch {
    return [];
  }
}

/**
 * Garbage-collects IndexedDB blobs that are no longer referenced by any saved project or active library item.
 */
export async function pruneOrphanedVaultMedia(activeProjects: EditorProject[]): Promise<void> {
  try {
    const usedIds = new Set<string>();
    for (const proj of activeProjects) {
      for (const clip of proj.clips) {
        if (clip.mediaStorageId) usedIds.add(clip.mediaStorageId);
        if (clip.assetId) usedIds.add(clip.assetId);
        if (clip.sticker?.mediaStorageId) usedIds.add(clip.sticker.mediaStorageId);
      }
    }
    const db = await openMediaDb();
    const allKeys = await new Promise<string[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAllKeys();
      req.onsuccess = () =>
        resolve(Array.isArray(req.result) ? req.result.map((k) => String(k)) : []);
      req.onerror = () => resolve([]);
    });

    const stale = allKeys.filter((k) => !usedIds.has(k));
    if (stale.length === 0) return;

    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const k of stale) {
        store.delete(k);
        const live = liveUrlCache.get(k);
        if (live) {
          URL.revokeObjectURL(live);
          liveUrlCache.delete(k);
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore cleanup errors
  }
}
