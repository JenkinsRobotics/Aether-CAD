// Local folders in the macOS app's WebKit window, which has no showDirectoryPicker. The app (AetherCAD.swift) does
// the file work inside the folder the person chose; these handles are the small part of the File System Access API
// that @aether/session's local-documents and @aether/files use. Only this computer's runtime page gets them.
(() => {
  if (location.origin !== __RUNTIME_ORIGIN__ || window !== window.top) return;
  const bridge = window.webkit.messageHandlers.aetherFolders;
  const call = (op, app, path, extra = {}) => bridge.postMessage({ op, app, path, ...extra }).catch(error => {
    const text = String(error && error.message || error), at = text.indexOf('|');
    throw new DOMException(at < 0 ? text : text.slice(at + 1), at < 0 ? 'Error' : text.slice(0, at));
  });
  const toBase64 = bytes => { let raw = ''; for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(raw); };
  const bytesOf = data => typeof data === 'string' ? new TextEncoder().encode(data)
    : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);

  class FileHandle {
    constructor(app, path) { this.kind = 'file'; this.name = path[path.length - 1]; this.app = app; this.path = path; }
    async getFile() {
      const read = await call('read', this.app, this.path);
      return new File([Uint8Array.from(atob(read.data), c => c.charCodeAt(0))], this.name, { lastModified: read.modified });
    }
    // Written in one piece when closed, as a browser's writable is; abort leaves the file as it was.
    async createWritable() {
      const parts = []; let finished = false; const { app, path } = this;
      return {
        async write(data) { if (finished) throw new DOMException('The file is closed.', 'InvalidStateError'); parts.push(bytesOf(data)); },
        async close() { if (finished) return; finished = true; await call('write', app, path, { data: toBase64(new Uint8Array(await new Blob(parts).arrayBuffer())) }); },
        async abort() { finished = true; },
      };
    }
    async queryPermission() { return 'granted'; }
  }
  class DirectoryHandle {
    constructor(app, path, name) { this.kind = 'directory'; this.name = name; this.app = app; this.path = path; }
    async getDirectoryHandle(name, options = {}) { const path = [...this.path, name]; await call('dir', this.app, path, { create: !!options.create }); return new DirectoryHandle(this.app, path, name); }
    async getFileHandle(name, options = {}) { const path = [...this.path, name]; await call('file', this.app, path, { create: !!options.create }); return new FileHandle(this.app, path); }
    async removeEntry(name) { await call('remove', this.app, [...this.path, name]); }
    async *entries() {
      for (const [name, kind] of await call('list', this.app, this.path))
        yield [name, kind === 'directory' ? new DirectoryHandle(this.app, [...this.path, name], name) : new FileHandle(this.app, [...this.path, name])];
    }
    async queryPermission() { return 'granted'; }
  }
  const root = (app, reply) => reply ? new DirectoryHandle(app, [], reply.name) : null;
  Object.defineProperty(window, 'aetherNativeFolders', { value: Object.freeze({
    choose: async app => root(app, await call('choose', app, [])),
    root: async app => root(app, await call('root', app, [])),
  }) });
})();
