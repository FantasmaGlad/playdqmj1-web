const DISPLAY_MODES = ["adaptive", "classic_ds", "split_screen", "dual_window"];
const QUALITIES = ["classic", "high", "ultra"];

export class FakeSession {
  ready = false;
  generation = 0;
  frames = [];
  secondary = [];
  secondarySize = null;
  settings = { display_mode: "adaptive", quality_preset: "ultra", vsync_mode: "auto" };
  gpu = async () => JSON.stringify({ backend: "BrowserWebGpu", adapter: "" });

  version() {
    return "0.1.0";
  }

  attach_secondary_canvas(canvas) {
    this.secondary.push(canvas);
    this.secondarySize = [canvas.width, canvas.height];
    return true;
  }

  detach_secondary_canvas() {
    this.secondary.push(null);
  }

  resize() {}
  resize_secondary() {}
  next_audio_command() {}

  report_audio() {
    return true;
  }

  clear_audio_report() {}
  key_down() {}
  key_up() {}

  probe_gpu_for_canvas() {
    return this.gpu();
  }

  load_rom(bytes) {
    if (bytes[0] === 0) throw "rom rejected: header crc";
    this.ready = true;
    this.generation += 1;
    return JSON.stringify({ region: "eur", game_code: "AJRP", files: 2, sequences: 1 });
  }

  rom_generation() {
    return this.generation;
  }

  set_rom_sha256() {
    return true;
  }

  is_rom_ready() {
    return this.ready;
  }

  is_menu_open() {
    return false;
  }

  tick_frame(dt) {
    this.frames.push(dt);
    return true;
  }

  set_display_mode(mode) {
    if (!DISPLAY_MODES.includes(mode)) return false;
    this.settings.display_mode = mode;
    return true;
  }

  set_quality(preset) {
    if (!QUALITIES.includes(preset)) return false;
    this.settings.quality_preset = preset;
    return true;
  }

  set_vsync(mode) {
    this.settings.vsync_mode = mode;
    return true;
  }

  settings_json() {
    return JSON.stringify(this.settings);
  }
}
