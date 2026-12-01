import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';

export function desktopProjectData(state) {
  const local = state['local-projects'] || {};
  const maps = state['app-server-project-id-by-legacy-project-id-by-host'] || {};
  const mapping = Object.entries(maps).find(([key]) => key.startsWith('local:'))?.[1] || {};
  const order = state['project-order'] || Object.keys(local);
  const projects = [...new Set([...order, ...Object.keys(local)])].filter(id => local[id]).map(id => ({
    id, nativeId: mapping[id] || null, name: local[id].name,
    roots: (local[id].rootPaths || []).map(p => ({ path: p })),
  }));
  const assignments = state['thread-project-assignments'] || {};
  const projectless = new Set(state['projectless-thread-ids'] || []);
  return { projects, assignments, projectless };
}
export function projectForThread(thread, desktop, mobileThreads = []) {
  const mobile = mobileThreads.find(t => t.id === thread.id);
  if (mobile?.projectId) return mobile.projectId;
  const assigned = desktop.assignments[thread.id];
  if (assigned?.projectKind === 'local' && desktop.projects.some(p => p.id === assigned.projectId)) return assigned.projectId;
  if (desktop.projectless.has(thread.id)) return null;
  const native = desktop.projects.find(p => p.nativeId === thread.projectId || p.id === thread.projectId);
  return native?.id || null;
}
export class DesktopCatalog {
  constructor(bridge, mobileThreads, { stateDirectory = path.join(os.homedir(), '.codex') } = {}) {
    this.bridge = bridge;
    this.mobileThreads = mobileThreads;
    this.stateFile = path.join(stateDirectory, '.codex-global-state.json');
    this.stateDatabase = path.join(stateDirectory, '.codex-global-state.sqlite');
    this.cache = new Map();
    this.version = '';
  }
  read() {
    if (this.desktop && Date.now() - this.stateReadAt < 1000) return this.desktop;
    let state;
    if (fs.existsSync(this.stateDatabase)) {
      if (!this.settings) {
        this.settings = new DatabaseSync(this.stateDatabase, { readOnly: true });
        this.settingsQuery = this.settings.prepare("SELECT key, value FROM settings WHERE scope = 'global' AND key IN ('local-projects', 'project-order', 'app-server-project-id-by-legacy-project-id-by-host', 'thread-project-assignments', 'projectless-thread-ids')");
      }
      state = Object.fromEntries(this.settingsQuery.all().map(row => [row.key, JSON.parse(row.value)]));
    } else state = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
    const signature = JSON.stringify(state);
    if (signature !== this.stateSignature) {
      this.desktop = desktopProjectData(state);
      this.stateSignature = signature;
      this.stateMtime = (this.stateMtime || 0) + 1;
    }
    this.stateReadAt = Date.now();
    return this.desktop;
  }
  async projects() {
    const desktop = this.read();
    const now = Date.now();
    if (!this.nativeProjects || now - this.nativeReadAt > 15000) {
      const result = await this.bridge.call('project/list', { limit: 100, sortKey: 'position' });
      this.nativeProjects = result.data; this.nativeReadAt = now;
    }
    for (const native of this.nativeProjects) {
      const legacy = desktop.projects.find(p => p.nativeId === native.id);
      if (legacy) { legacy.roots = native.roots; legacy.name = native.name; }
      else if (!desktop.projects.some(p => p.id === native.id)) desktop.projects.push({ ...native, nativeId: native.id });
    }
    return desktop.projects;
  }
  async find(id) {
    const project = (await this.projects()).find(p => p.id === id);
    if (!project) throw Object.assign(new Error('项目不存在，请刷新列表'), { status: 404 });
    return project;
  }
  annotate(thread) {
    return { ...thread, uiProjectId: projectForThread(thread, this.read(), this.mobileThreads()) };
  }
  invalidate() { this.cache.clear(); }
  assignThread(threadId, projectId) {
    if (!projectId || !this.read().projects.some(p => p.id === projectId)) return;
    // Desktop still uses its legacy membership store alongside app-server IDs.
    // Only merge the new thread's entry, inside a transaction, so other app
    // writes and project assignments remain intact.
    const writer = new DatabaseSync(this.stateDatabase);
    try {
      writer.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
      const get = writer.prepare("SELECT value FROM settings WHERE scope='global' AND key=?");
      const update = writer.prepare("UPDATE settings SET value=? WHERE scope='global' AND key=?");
      const insert = writer.prepare("INSERT INTO settings(scope,key,value) VALUES('global',?,?)");
      const patch = (key, change, fallback) => {
        const row = get.get(key), value = row ? JSON.parse(row.value) : fallback;
        const next = JSON.stringify(change(value));
        if (row) update.run(next, key); else insert.run(key, next);
      };
      patch('thread-project-assignments', value => ({ ...value, [threadId]: { projectKind: 'local', projectId } }), {});
      patch('thread-project-membership-host-ids', value => ({ ...value, [threadId]: 'local' }), {});
      patch('projectless-thread-ids', value => value.filter(id => id !== threadId), []);
      writer.exec('COMMIT');
    } catch (error) { try { writer.exec('ROLLBACK'); } catch {} throw error; }
    finally { writer.close(); }
    this.stateReadAt = 0; this.invalidate();
  }
  async projectThreads(id, { offset = 0, limit = 30, query = '' } = {}) {
    const project = await this.find(id), desktop = this.read();
    const version = `${this.stateMtime}:${this.mobileThreads().map(t => `${t.id}:${t.updatedAt}`).join(',')}`;
    const cached = this.cache.get(id);
    let all;
    if (cached && cached.version === version && Date.now() - cached.at < 10000) all = cached.data;
    else {
      const ids = Object.entries(desktop.assignments).filter(([,a]) => a.projectKind === 'local' && a.projectId === id).map(([threadId]) => threadId);
      ids.push(...this.mobileThreads().filter(t => t.projectId === id).map(t => t.id));
      const unique = [...new Set(ids)];
      const batches = [];
      for (let i=0; i<unique.length; i+=100) batches.push(unique.slice(i,i+100));
      const results = [];
      // Bounded concurrency keeps a large project's history query responsive.
      for (let i=0; i<batches.length; i+=4) {
        results.push(...await Promise.all(batches.slice(i,i+4).map(includedThreadIds => this.bridge.call('thread/list', { includedThreadIds, limit: 100, modelProviders: [], sortKey: 'updated_at' }))));
      }
      if (project.nativeId) {
        let cursor;
        do {
          const page = await this.bridge.call('thread/list', { projectId: project.nativeId, limit: 100, modelProviders: [], sortKey: 'updated_at', ...(cursor ? { cursor } : {}) });
          results.push(page); cursor = page.nextCursor;
        } while(cursor);
      }
      const dedup = new Map(results.flatMap(r => r.data).map(t => [t.id, this.annotate(t)]));
      all = [...dedup.values()].filter(t => t.uiProjectId === id).sort((a,b) => b.updatedAt-a.updatedAt);
      this.cache.set(id, { version, at: Date.now(), data: all });
    }
    if (query) all = all.filter(t => `${t.name || ''} ${t.preview || ''}`.toLowerCase().includes(query.toLowerCase()));
    return { data: all.slice(offset, offset+limit), total: all.length, nextCursor: offset+limit<all.length ? String(offset+limit) : null };
  }
}
