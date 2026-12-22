function missing(name) {
  return new DOMException(`${name} is missing`, "NotFoundError");
}

export class FakeOpfs {
  files = new Map();
  locked = new Set();
  quota = 1 << 30;
  stopWritesAt = Infinity;
  beforeRead = async () => {};
  clock = 0;
  kind = "directory";

  async getDirectory() {
    return this;
  }

  async estimate() {
    const usage = [...this.files.values()].reduce((sum, { bytes }) => sum + bytes.length, 0);
    return { quota: this.quota, usage };
  }

  names() {
    return [...this.files.keys()].sort();
  }

  put(name, bytes) {
    this.files.set(name, { bytes, lastModified: ++this.clock });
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
        if (this.locked.has(name)) throw new DOMException("locked", "NoModificationAllowedError");
        const moved = this.files.get(name);
        this.files.delete(name);
        parent.files.set(target, moved);
      },
    };
  }

  access(name) {
    if (this.locked.has(name)) throw new DOMException("locked", "NoModificationAllowedError");
    this.locked.add(name);
    return {
      write: (slice, { at }) => {
        if (at >= this.stopWritesAt) throw new Error("tab closed");
        const old = this.files.get(name).bytes;
        const bytes = new Uint8Array(Math.max(old.length, at + slice.length));
        bytes.set(old);
        bytes.set(slice, at);
        this.put(name, bytes);
        return slice.length;
      },
      flush() {},
      close: () => this.locked.delete(name),
    };
  }
}
