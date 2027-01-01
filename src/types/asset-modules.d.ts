declare module "playdqmj1-wasm-binary" {
  const url: string;
  export default url;
}

declare module "playdqmj1-worklet-binary" {
  const url: string;
  export default url;
}

declare module "playdqmj1-contract" {
  const schema: import("../shell/schema-check.js").ContractSchema;
  export default schema;
}

declare const ROM_WORKER_URL: string;
declare const AUDIO_WORKLET_URL: string;
