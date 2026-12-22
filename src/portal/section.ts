export interface SectionView {
  readonly data: unknown;
  nodes(): HTMLElement[];
}

function outdatedNotice(text: string): HTMLElement {
  const line = document.createElement("p");
  line.className = "outdated";
  line.textContent = text;
  return line;
}

export class Section {
  private key = "";
  private content: HTMLElement[] = [];
  private notice: HTMLElement | null = null;

  constructor(private readonly updateFailed: string) {}

  get isEmpty(): boolean {
    return this.content.length === 0;
  }

  elements(): HTMLElement[] {
    return this.notice ? [this.notice, ...this.content] : this.content;
  }

  accept(view: SectionView): boolean {
    const key = JSON.stringify(view.data);
    const changed = key !== this.key || this.notice !== null;
    this.notice = null;
    if (key !== this.key) this.content = view.nodes();
    this.key = key;
    return changed;
  }

  markOutdated(): boolean {
    if (this.isEmpty || this.notice) return false;
    this.notice = outdatedNotice(this.updateFailed);
    return true;
  }

  clear(): boolean {
    const changed = !this.isEmpty;
    this.key = "";
    this.content = [];
    this.notice = null;
    return changed;
  }
}
