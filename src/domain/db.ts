import { DB_NAME, DB_VERSION, PROJECT_STORE, SCAN_STORE, STORAGE_KEY, createTestProject } from './defaults';
import type { Project, ScanRecord } from './types';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PROJECT_STORE)) {
        db.createObjectStore(PROJECT_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SCAN_STORE)) {
        db.createObjectStore(SCAN_STORE, { keyPath: 'projectId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(store, mode);
        const request = run(transaction.objectStore(store));
        request.onsuccess = () => {
          db.close();
          resolve(request.result);
        };
        request.onerror = () => {
          db.close();
          reject(request.error);
        };
      })
  );
}

function localReadProjects(): Project[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Project[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function localWriteProjects(projects: Project[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  } catch (err) {
    console.warn('localStorage 写入失败', err);
  }
}

export async function listProjects(): Promise<Project[]> {
  try {
    const all = await tx<Project[]>(PROJECT_STORE, 'readonly', (s) => s.getAll() as IDBRequest<Project[]>);
    if (all && all.length) return all.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (err) {
    console.warn('IndexedDB 不可用，回退 localStorage', err);
  }
  const local = localReadProjects();
  return local.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getProject(id: string): Promise<Project | undefined> {
  try {
    const p = await tx<Project | undefined>(PROJECT_STORE, 'readonly', (s) =>
      s.get(id) as IDBRequest<Project | undefined>
    );
    if (p) return p;
  } catch (err) {
    console.warn('IndexedDB 读取失败', err);
  }
  return localReadProjects().find((p) => p.id === id);
}

export async function saveProject(project: Project): Promise<void> {
  project.updatedAt = Date.now();
  try {
    await tx(PROJECT_STORE, 'readwrite', (s) => s.put(structuredClone(project)));
  } catch (err) {
    console.warn('IndexedDB 保存失败，回退 localStorage', err);
    const list = localReadProjects().filter((p) => p.id !== project.id);
    list.push(project);
    localWriteProjects(list);
  }
}

export async function deleteProject(id: string): Promise<void> {
  try {
    await tx(PROJECT_STORE, 'readwrite', (s) => s.delete(id) as IDBRequest<undefined>);
    await tx(SCAN_STORE, 'readwrite', (s) => s.delete(id) as IDBRequest<undefined>).catch(() => undefined);
  } catch (err) {
    console.warn('IndexedDB 删除失败', err);
  }
  localWriteProjects(localReadProjects().filter((p) => p.id !== id));
}

export async function ensureSeed(): Promise<Project> {
  const projects = await listProjects();
  if (projects.length) return projects[0];
  const seed = createTestProject();
  await saveProject(seed);
  return seed;
}

export async function saveScan(scan: ScanRecord): Promise<void> {
  await tx(SCAN_STORE, 'readwrite', (s) => s.put(scan));
}

export async function getScan(projectId: string): Promise<ScanRecord | undefined> {
  try {
    return await tx<ScanRecord | undefined>(SCAN_STORE, 'readonly', (s) =>
      s.get(projectId) as IDBRequest<ScanRecord | undefined>
    );
  } catch {
    return undefined;
  }
}

export async function deleteScan(projectId: string): Promise<void> {
  await tx(SCAN_STORE, 'readwrite', (s) => s.delete(projectId) as IDBRequest<undefined>);
}
