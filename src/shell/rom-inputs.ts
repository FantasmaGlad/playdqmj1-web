export function bindRomInputs(view: Window, input: HTMLInputElement, open: (file: File) => void): () => void {
  const take = (): void => {
    const file = input.files?.[0];
    if (!file) return;
    input.value = "";
    open(file);
  };
  input.addEventListener("change", take);
  view.addEventListener("dragover", (event) => event.preventDefault());
  view.addEventListener("drop", (event) => {
    event.preventDefault();
    const file = event.dataTransfer?.files[0];
    if (file) open(file);
  });
  take();
  return () => input.showPicker();
}
