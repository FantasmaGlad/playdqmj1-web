export type DisplayModeId = "adaptive" | "classic_ds" | "split_screen" | "dual_window";
export type QualityPresetId = "ultra" | "high" | "classic";
export type RenderResolutionId = "auto" | "50" | "67" | "75" | "100" | "150" | "200";
export type VsyncModeId = "auto" | "unlocked";
type VolumePercent = 0 | 5 | 10 | 15 | 20 | 25 | 30 | 35 | 40 | 45 | 50 | 55 | 60 | 65 | 70 | 75 | 80 | 85 | 90 | 95 | 100;
export type MasterVolumeId = `${VolumePercent}`;

export interface Settings {
  display_mode: DisplayModeId;
  picture_format: string;
  quality_preset: QualityPresetId;
  render_resolution: RenderResolutionId;
  vsync_mode: VsyncModeId;
  frame_limit: string;
  master_volume: MasterVolumeId;
}

export type SettingId = keyof Settings;

export type PointerTargetId = "game" | "menu_word" | "menu";

export interface RomSummary {
  region: "eur" | "usa" | "jpn";
  game_code: string;
  files: number;
  sequences: number;
}

export interface GpuSummary {
  backend: "webgpu" | "webgl2" | "vulkan" | "metal" | "dx12" | "gles" | "noop";
  adapter: string;
}

export type DebugSnapshot = Readonly<Record<string, unknown>> & {
  readonly version: string;
  readonly display_mode: DisplayModeId;
  readonly rom_files: number | null;
  readonly rom_indexed_files: number | null;
  readonly fps_mean: number | null;
  readonly render_percent: number | null;
  readonly auto_target_ms: number | null;
  readonly stable_fps: number | null;
};

export type UiEvent =
  | { event: "open_rom" }
  | { event: "setting_changed"; setting: SettingId; value: string }
  | { event: "copy_snapshot"; snapshot: DebugSnapshot };

type JsonType = "object" | "array" | "string" | "integer" | "number" | "boolean" | "null";

export interface SchemaNode {
  readonly $ref?: string;
  readonly type?: JsonType | readonly JsonType[];
  readonly enum?: readonly unknown[];
  readonly pattern?: string;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly items?: SchemaNode;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly properties?: Readonly<Record<string, SchemaNode>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean;
  readonly oneOf?: readonly SchemaNode[];
}

const KEYWORDS: ReadonlySet<string> = new Set<keyof SchemaNode>([
  "$ref", "type", "enum", "pattern", "minimum", "maximum", "items", "minItems", "maxItems",
  "properties", "required", "additionalProperties", "oneOf",
]);

export interface ContractSchema {
  readonly $defs: Readonly<Record<string, SchemaNode>>;
}

export class ContractError extends Error {
  constructor(
    readonly definition: string,
    readonly path: string,
    detail: string,
  ) {
    super(`${definition}${path}: ${detail}`);
  }
}

function typeOf(value: unknown): JsonType {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  if (typeof value === "string") return "string";
  if (typeof value === "boolean") return "boolean";
  return "object";
}

function typeMatches(expected: JsonType, actual: JsonType): boolean {
  return expected === actual || (expected === "number" && actual === "integer");
}

function own<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

export class ContractValidator {
  constructor(private readonly schema: ContractSchema) {
    for (const [definition, node] of Object.entries(schema.$defs)) this.audit(definition, node, "");
  }

  validate(definition: string, value: unknown): void {
    const node = own(this.schema.$defs, definition);
    if (!node) throw new ContractError(definition, "", "unknown definition");
    this.check(definition, node, value, "");
  }

  private audit(definition: string, node: SchemaNode, path: string): void {
    if (typeOf(node) !== "object") throw new ContractError(definition, path, `unsupported schema ${JSON.stringify(node)}`);
    const keywords = Object.keys(node);
    const unknown = keywords.find((keyword) => !KEYWORDS.has(keyword));
    if (unknown !== undefined) throw new ContractError(definition, path, `unsupported schema keyword ${unknown}`);
    if ((node.$ref !== undefined || node.oneOf) && keywords.length > 1) {
      throw new ContractError(definition, path, `unsupported schema keywords ${keywords.join("+")}`);
    }
    if (typeof node.additionalProperties === "object") {
      throw new ContractError(definition, path, "unsupported schema for additionalProperties");
    }
    if (this.resolve(definition, node, path).$ref !== undefined && node.$ref !== undefined) {
      throw new ContractError(definition, path, `unsupported reference chain from ${node.$ref}`);
    }
    if (node.items !== undefined) this.audit(definition, node.items, `${path}[]`);
    node.oneOf?.forEach((branch, index) => this.audit(definition, branch, `${path}|${index}`));
    for (const [key, child] of Object.entries(node.properties ?? {})) this.audit(definition, child, `${path}.${key}`);
  }

  parse<T>(definition: string, json: string): T {
    let value: unknown;
    try {
      value = JSON.parse(json);
    } catch (error) {
      throw new ContractError(definition, "", `invalid JSON (${String(error)})`);
    }
    this.validate(definition, value);
    return value as T;
  }

  private resolve(definition: string, node: SchemaNode, path: string): SchemaNode {
    if (node.$ref === undefined) return node;
    const name = node.$ref.startsWith("#/$defs/") ? node.$ref.slice(8) : "";
    const target = own(this.schema.$defs, name);
    if (!target) throw new ContractError(definition, path, `unresolved ${node.$ref}`);
    return target;
  }

  private check(definition: string, raw: SchemaNode, value: unknown, path: string): void {
    const node = this.resolve(definition, raw, path);
    const fail = (detail: string): never => {
      throw new ContractError(definition, path, detail);
    };
    if (node.oneOf) {
      const matches = node.oneOf.filter((branch) => this.accepts(definition, branch, value, path));
      if (matches.length !== 1) fail(`matches ${matches.length} oneOf branches`);
      return;
    }
    const actual = typeOf(value);
    if (node.type !== undefined) {
      const allowed: readonly JsonType[] = typeof node.type === "string" ? [node.type] : node.type;
      if (!allowed.some((expected) => typeMatches(expected, actual))) fail(`expected ${allowed.join("|")}, got ${actual}`);
    }
    if (node.enum && !node.enum.includes(value)) fail(`value ${JSON.stringify(value)} not in enum`);
    if (typeof value === "string" && node.pattern !== undefined && !new RegExp(node.pattern, "u").test(value)) {
      fail(`does not match ${node.pattern}`);
    }
    if (typeof value === "number" && node.minimum !== undefined && value < node.minimum) fail(`below ${node.minimum}`);
    if (typeof value === "number" && node.maximum !== undefined && value > node.maximum) fail(`above ${node.maximum}`);
    if (Array.isArray(value)) this.checkArray(definition, node, value, path, fail);
    if (actual === "object") this.checkObject(definition, node, value as Record<string, unknown>, path, fail);
  }

  private checkArray(
    definition: string,
    node: SchemaNode,
    value: readonly unknown[],
    path: string,
    fail: (detail: string) => never,
  ): void {
    if (node.minItems !== undefined && value.length < node.minItems) fail(`fewer than ${node.minItems} items`);
    if (node.maxItems !== undefined && value.length > node.maxItems) fail(`more than ${node.maxItems} items`);
    const items = node.items;
    if (items) value.forEach((item, index) => this.check(definition, items, item, `${path}[${index}]`));
  }

  private checkObject(
    definition: string,
    node: SchemaNode,
    value: Record<string, unknown>,
    path: string,
    fail: (detail: string) => never,
  ): void {
    const properties = node.properties ?? {};
    for (const key of node.required ?? []) {
      if (!Object.hasOwn(value, key)) fail(`missing ${key}`);
    }
    for (const [key, item] of Object.entries(value)) {
      const child = own(properties, key);
      if (child) this.check(definition, child, item, `${path}.${key}`);
      else if (node.additionalProperties === false) fail(`unexpected ${key}`);
    }
  }

  private accepts(definition: string, node: SchemaNode, value: unknown, path: string): boolean {
    try {
      this.check(definition, node, value, path);
      return true;
    } catch (error) {
      if (error instanceof ContractError) return false;
      throw error;
    }
  }
}
