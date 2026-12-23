const ENGINE_KEY = /^(?:Escape|F3|(?:Numpad)?Enter|Arrow(?:Up|Down|Left|Right)|Key[A-Z])$/;

export interface KeyTarget {
  keyDown(code: string, repeat: boolean, command: boolean, shift: boolean): boolean;
  keyUp(code: string): void;
  focusLost(): void;
  capturesKeys(): boolean;
  gesture(): void;
  displayGesture(): void;
}

export function isEngineKey(code: string): boolean {
  return ENGINE_KEY.test(code);
}

function onControl({ target }: Event): boolean {
  return (target as Partial<Element> | null)?.matches?.("a, button, input") ?? false;
}

export function bindKeyboard(view: Window, target: KeyTarget): void {
  let f3Held = false;
  view.addEventListener("keydown", (event) => {
    if (!event.repeat) target.gesture();
    const command = event.ctrlKey || event.metaKey;
    if (event.altKey || (command && event.shiftKey) || !isEngineKey(event.code)) return;
    if (event.code === "F3" && !command) f3Held = true;
    const captured = target.capturesKeys();
    const kept = !command && (f3Held || event.code === "Escape" || captured);
    const taken = target.keyDown(event.code, event.repeat, command, event.shiftKey);
    if (taken || kept) event.preventDefault();
    const used = taken || command || f3Held || captured || target.capturesKeys();
    if (!used && !event.repeat && !onControl(event)) target.displayGesture();
  });
  view.addEventListener("keyup", (event) => {
    if (!isEngineKey(event.code)) return;
    if (event.code === "F3") f3Held = false;
    target.keyUp(event.code);
  });
  view.addEventListener("blur", () => {
    f3Held = false;
    target.focusLost();
  });
  view.addEventListener("pointerup", () => target.gesture());
}
