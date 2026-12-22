function missing(name) {
  return new DOMException(`${name} is missing`, "NotFoundError");
}

function locked(name) {
  return new DOMException(`${name} is locked`, "NoModificationAllowedError");
}

export class FakeOpfs {
  files = new Map();
  locked = new Set();
  quota = 1 << 30;
  limit = Infinity;
  longestWrite = Infinity;
  stopWritesAt = Infinity;
  beforeRead = async () => {};
  denied = false;
  clock = 0;
  kind = "directory";

  async getDirectory() {
    if (this.denied) throw new DOMException("denied by the browser", "SecurityError");
    return this;
  }

  get usage() {
    return [...this.files.values()].reduce((sum, { bytes }) => sum + bytes.length, 0);
  }

  async estimate() {
    return { quota: this.quota, usage: this.usage };
  }

  names() {
    return [...this.files.keys()].sort();
  }

  put(name, bytes, durable = bytes) {
    this.files.set(name, { bytes, durable, lastModified: ++this.clock });
  }

  powerCut() {
    for (const stored of this.files.values()) stored.bytes = stored.durable;
  }

  async *entries() {
    for (const name of [...this.files.keys()]) yield [name, this.handle(name)];
  }

  async getFileHandle(name, { create = false } = {}) {
    if (!this.files.has(name)) {
      if (!create) throw missing(name);
      this.put(name, new Uint8Array(0));
    }
    return this.handle(name);
  }

  async removeEntry(name) {
    if (this.locked.has(name)) throw locked(name);
    if (!this.files.delete(name)) throw missing(name);
  }

  file(name) {
    const stored = this.files.get(name);
    if (!stored) throw missing(name);
    const blob = new Blob([stored.bytes]);
    const arrayBuffer = async () => {
      await this.beforeRead();
      if (this.files.get(name) !== stored) throw missing(name);
      return Blob.prototype.arrayBuffer.call(blob);
    };
    return Object.assign(blob, { lastModified: stored.lastModified, arrayBuffer });
  }

  handle(name) {
    return {
      kind: "file",
      getFile: async () => this.file(name),
      createSyncAccessHandle: async () => this.access(name),
      move: async (parent, target) => {
        for (const used of [name, target]) if (this.locked.has(used)) throw locked(used);
        const moved = this.files.get(name);
        this.files.delete(name);
        parent.files.set(target, moved);
      },
    };
  }

  access(name) {
    if (this.locked.has(name)) throw locked(name);
    this.locked.add(name);
    return {
      write: (slice, { at }) => {
        if (at >= this.stopWritesAt) throw new Error("tab closed");
        const written = slice.subarray(0, this.longestWrite);
        const { bytes: old, durable } = this.files.get(name);
        const bytes = new Uint8Array(Math.max(old.length, at + written.length));
        if (this.usage - old.length + bytes.length > this.limit) throw new DOMException("no space available", "QuotaExceededError");
        bytes.set(old);
        bytes.set(written, at);
        this.put(name, bytes, durable);
        return written.length;
      },
      flush: () => {
        const stored = this.files.get(name);
        stored.durable = stored.bytes;
      },
      close: () => this.locked.delete(name),
    };
  }
}
