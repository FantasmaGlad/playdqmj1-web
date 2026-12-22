const ENGINE_KEY = /^(?:Escape|F3|Enter|Arrow(?:Up|Down|Left|Right)|Key[A-Z])$/;
const NO_REPEAT = new Set(["Escape", "F3"]);

export interface KeyTarget {
  keyDown(code: string): void;
  keyUp(code: string): void;
  capturesKeys(): boolean;
  gesture(): void;
}

export function isEngineKey(code: string): boolean {
  return ENGINE_KEY.test(code);
}

export function bindKeyboard(view: Window, target: KeyTarget): void {
  let f3Held = false;
  view.addEventListener("keydown", (event) => {
    if (!event.repeat) target.gesture();
    if (event.ctrlKey || event.metaKey || event.altKey || !isEngineKey(event.code)) return;
    if (event.code === "F3" || f3Held || target.capturesKeys() || event.code === "Escape") event.preventDefault();
    if (event.code === "F3") f3Held = true;
    if (event.repeat && NO_REPEAT.has(event.code)) return;
    target.keyDown(event.code);
  });
  view.addEventListener("keyup", (event) => {
    if (!isEngineKey(event.code)) return;
    if (event.code === "F3") f3Held = false;
    target.keyUp(event.code);
  });
  view.addEventListener("blur", () => {
    if (f3Held) target.keyUp("F3");
    f3Held = false;
  });
  view.addEventListener("pointerdown", () => target.gesture());
}
