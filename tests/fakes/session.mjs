const VALUES = {
  display_mode: ["adaptive", "classic_ds", "split_screen", "dual_window"],
  quality_preset: ["classic", "high", "ultra"],
  vsync_mode: ["auto", "unlocked"],
  master_volume: ["0", "50", "100"],
};

export class FakeSession {
  ready = false;
  generation = 0;
  frames = [];
  secondary = [];
  canvases = [];
  picture = "shown";
  secondarySize = null;
  settings = { display_mode: "adaptive", quality_preset: "ultra", vsync_mode: "auto", master_volume: "100" };
  gpu = async () => JSON.stringify({ backend: "webgpu", adapter: "" });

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

  has_picture() {
    return this.picture === "shown";
  }

  wants_canvas() {
    return this.picture === "canvas";
  }

  replace_canvas(canvas) {
    this.canvases.push(canvas);
    this.picture = "returning";
  }

  resize() {}
  resize_secondary() {}
  next_audio_command() {}
  replay_audio() {}

  report_audio() {
    return true;
  }

  clear_audio_report() {}
  key_down() {}
  key_up() {}
  focus_lost() {}
  pointer_move() {}
  pointer_leave() {}
  pointer_down() {}

  pointer_target() {
    return this.is_menu_open() ? "menu" : "game";
  }

  async probe_gpu_for_canvas(canvas) {
    const summary = await this.gpu();
    canvas.getContext(JSON.parse(summary).backend);
    return summary;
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

  set_setting(id, value) {
    if (!VALUES[id]?.includes(value)) return false;
    this.settings[id] = value;
    return true;
  }

  preferences() {
    return Object.entries(this.settings).map(([id, value]) => `${id}=${value}\n`).join("");
  }

  restore_preferences(text) {
    for (const line of text.split("\n")) this.set_setting(...line.split("="));
  }

  settings_json() {
    return JSON.stringify(this.settings);
  }
}
