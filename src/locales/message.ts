export type Values = Readonly<Record<string, string | number>>;

export function fill(template: string, values: Values = {}): string {
  return template.replace(/\{(\w+)\}/g, (hole, name: string) => String(values[name] ?? hole));
}

export function pageText<T>(doc: Document): T {
  const block = doc.getElementById("text");
  if (!block?.textContent) throw new Error("the page holds no text for its script");
  return JSON.parse(block.textContent) as T;
}
