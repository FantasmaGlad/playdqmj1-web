function missing(name) {
  return new DOMException(`${name} is missing`, "NotFoundError");
}

export class FakeOpfs {
  files = new Map();
  locked = new Set();
  quota = 1 << 30;
  stopWritesAt = Infinity;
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

  handle(name) {
    return {
      kind: "file",
      getFile: async () => {
        const { bytes, lastModified } = this.files.get(name);
        return Object.assign(new Blob([bytes]), { lastModified });
      },
      createSyncAccessHandle: async () => this.access(name),
      move: async (parent, target) => {
        if (this.locked.has(name)) throw new DOMException("locked", "NoModificationAllowedError");
        const { bytes } = this.files.get(name);
        this.files.delete(name);
        parent.put(target, bytes);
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
