export type Values = Readonly<Record<string, string | number>>;

type Hole<Text> = Text extends `${string}{${infer Name}}${infer Rest}` ? Name | Hole<Rest> : never;

type Named<Text extends object, Message extends keyof Text> = { readonly [Name in Hole<Text[Message]>]: string | number };

export type Given<Text extends object, Message extends keyof Text> = [Hole<Text[Message]>] extends [never]
  ? []
  : [values: Named<Text, Message>];

export type Holding<Text extends object, Name extends string> = {
  [Message in keyof Text]: [Hole<Text[Message]>] extends [Name] ? Message : never;
}[keyof Text];

export function fill(template: string, values: Values = {}): string {
  return template.replace(/\{(\w+)\}/g, (hole, name: string) => String(values[name] ?? hole));
}

export function pageText<T>(doc: Document): T {
  const block = doc.getElementById("text");
  if (!block?.textContent) throw new Error("the page holds no text for its script");
  return JSON.parse(block.textContent) as T;
}
