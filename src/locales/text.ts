export interface ShellText {
  readonly loading_engine: string;
  readonly engine_start_failed: string;
  readonly engine_stopped: string;
  readonly gpu_unavailable: string;
  readonly picture_lost: string;
  readonly prompt: string;
  readonly reading: string;
  readonly indexing: string;
  readonly held_back: string;
  readonly no_storage: string;
  readonly not_running: string;
  readonly stored_unreadable: string;
  readonly stored_refused: string;
  readonly stored_not_removed: string;
  readonly stored_damaged: string;
  readonly file_unreadable: string;
  readonly file_refused: string;
  readonly engine_failed: string;
  readonly not_kept: string;
  readonly copied: string;
  readonly copy_failed: string;
  readonly bottom_window: string;
  readonly bottom_screen: string;
  readonly chooser_refused: string;
  readonly dual_needs_webgpu: string;
  readonly dual_needs_gpu: string;
  readonly dual_blocked: string;
  readonly dual_no_canvas: string;
  readonly dual_surface_failed: string;
  readonly dual_lost: string;
  readonly audio_unavailable: string;
  readonly audio_report_rejected: string;
}

export interface LeagueNames {
  readonly vanilla: string;
  readonly untested: string;
}

export interface PortalErrors {
  readonly unreachable: string;
  readonly mismatched: string;
  readonly expired: string;
  readonly busy: string;
  readonly unavailable: string;
  readonly not_json: string;
  readonly too_large: string;
  readonly unreadable: string;
  readonly redirected: string;
  readonly invalid: string;
}

export interface PortalText {
  readonly loading: string;
  readonly ready: string;
  readonly position: string;
  readonly update_failed: string;
  readonly outdated: string;
  readonly updated: string;
  readonly changed: string;
  readonly leagues: LeagueNames;
  readonly errors: PortalErrors;
  readonly board: {
    readonly label: string;
    readonly headings: readonly [string, string, string, string, string, string, string];
    readonly empty: string;
    readonly no_lineup: string;
  };
  readonly replays: {
    readonly label: string;
    readonly headings: readonly [string, string, string, string, string];
    readonly unavailable: string;
    readonly empty: string;
    readonly versus: string;
    readonly download: string;
    readonly download_label: string;
  };
  readonly status: {
    readonly service: string;
    readonly ok: string;
    readonly degraded: string;
    readonly players: string;
    readonly matches: string;
    readonly version: string;
  };
  readonly totals: { readonly label: string; readonly headings: readonly [string, string, string] };
}

export interface PageText {
  readonly title: string;
  readonly description: string;
  readonly heading: string;
  readonly lead: string;
}

export interface Locale {
  readonly lang: string;
  readonly territory: string;
  readonly name: string;
  readonly views: string;
  readonly game: string;
  readonly state: string;
  readonly languages: string;
  readonly new_tab: string;
  readonly skip: string;
  readonly refresh: string;
  readonly league: string;
  readonly results: string;
  readonly previous: string;
  readonly next: string;
  readonly script_needed: string;
  readonly missing: string;
  readonly share: { readonly title: string; readonly lines: readonly string[] };
  readonly rights: string;
  readonly project: {
    readonly about: string;
    readonly source: string;
    readonly copy: string;
    readonly decompilation: string;
    readonly music: string;
    readonly packages: string;
    readonly contribute: string;
    readonly report: string;
    readonly problem: string;
  };
  readonly play: PageText & {
    readonly progress: readonly [string, string, string];
    readonly screen: string;
    readonly engine_needed: string;
    readonly reload: string;
    readonly retry: string;
    readonly open: string;
  };
  readonly leaderboards: PageText;
  readonly replays: PageText;
  readonly status: PageText;
  readonly shell: ShellText;
  readonly portal: PortalText;
}
