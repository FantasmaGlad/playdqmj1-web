export class DeviceWatch {
  private device: GPUDevice | null = null;
  private hadPicture = false;

  constructor(private readonly lost: () => void) {}

  follow(canvas: HTMLCanvasElement, hasPicture: boolean): void {
    const isBack = hasPicture && !this.hadPicture;
    this.hadPicture = hasPicture;
    if (isBack) this.watch(canvas.getContext("webgpu")?.getConfiguration?.()?.device ?? null);
  }

  private watch(device: GPUDevice | null): void {
    this.device = device;
    void device?.lost.then(() => {
      if (this.device === device) this.lost();
    });
  }
}
