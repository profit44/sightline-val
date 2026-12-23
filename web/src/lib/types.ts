// Types mirroring the aggregate JSON produced by pipeline/extract_valorant.py

export interface RateBlock { rounds: number; wins: number; win_rate: number | null }

export interface SiteZone { zone: string; x: number; y: number }
export interface Bounds { min: { x: number; y: number }; max: { x: number; y: number } }

export interface Meta {
  project: string;
  generated_at: string;
  source: { repository: string; provider: string; license_note: string };
  counts: {
    val_series_in_index: number;
    val_series_with_played_maps: number;
    maps_played: number;
    rounds_played: number;
    ability_supplement_events: number;
    ability_casts_with_position: number;
    ability_casts_by_category: Record<string, number>;
    cast_position_source: Record<string, number>;
    teams: number;
    players: number;
    maps_in_invalid_sessions: number;
    series_by_format: Record<string, number>;
    series_by_circuit: Record<string, number>;
  };
  patches: string[];
  patch_range: [string, string];
  date_range_utc: [string, string];
  events: Record<string, number>;
  maps: Record<string, number>;
  map_bounds: Record<string, Bounds>;
  site_zones: Record<string, SiteZone[]>;
  cloud9: C9Meta;
  cloud9_gc: C9Meta;
  data_quality: {
    unofficial_map_fragments_excluded: number;
    maps_with_over_30_rounds_possible_merged_maps: number;
    casts_without_round: number;
  };
  definitions: Record<string, string>;
}

export interface C9Meta {
  team_id: string;
  name: string;
  series: number;
  maps: number;
  map_wins: number;
  series_wins: number;
  events: Record<string, number>;
  opponents_by_maps: { team_id: string; name: string; maps: number }[];
}

export interface SignatureComp { agents: string[]; maps: number; wins: number; win_rate: number | null }
export interface MapPoolEntry {
  map: string; maps: number; wins: number; win_rate: number | null;
  attack_rounds: number; attack_win_rate: number | null;
  defense_rounds: number; defense_win_rate: number | null;
  signature_comps: SignatureComp[];
}
export interface TeamPlayer {
  player_id: string; name: string; rounds: number; agents: Record<string, number>;
  kills: number; kills_per_round: number; opening_kills: number; opening_deaths: number;
  operator_rounds: number; operator_possession_rate: number | null;
}
export interface Team {
  team_id: string; name: string; circuit: string; events: Record<string, number>;
  series: number; series_wins: number; series_win_rate: number | null;
  maps: number; map_wins: number; map_win_rate: number | null;
  rounds: number; round_wins: number; round_win_rate: number | null;
  round_win_ci95: [number, number] | null;
  attack: RateBlock; defense: RateBlock; pistol: RateBlock; pistol_attack: RateBlock; pistol_defense: RateBlock;
  eco: RateBlock; semi_buy: RateBlock; half_buy: RateBlock; full_buy: RateBlock;
  eco_vs_full_buy: RateBlock; full_buy_vs_eco_or_semi: RateBlock; anti_eco_conversion: RateBlock;
  opening_duel: {
    rounds_with_opening_kill: number; opening_kills: number; opening_duel_win_rate: number | null;
    round_win_rate_after_opening_kill: number | null; round_win_rate_after_opening_death: number | null;
  };
  attack_plants: { attack_rounds: number; planted: number; plant_rate: number | null; post_plant_win_rate: number | null };
  operator: { rounds_with_operator: number; possession_rate: number | null; round_win_rate_with_operator: number | null; round_win_rate_without_operator: number | null };
  map_pool: MapPoolEntry[];
  agent_usage: { agent: string; maps: number; pick_rate_per_map: number }[];
  players: TeamPlayer[];
  opponents: { team_id: string; name: string; maps: number; map_wins: number; series: number; series_wins: number }[];
}

export type HeatGroup = [
  string, string, string, string, string | null, string, string, number, number,
  [number, number][], Record<string, number>,
];
export type RoundsPlayed = Record<string, Record<string, Record<string, number>>>;
export interface HeatIndex {
  description: string;
  category_priority: string[];
  abilities: { ability: string; category: string; agent: string; casts: number }[];
  grid: { size: number; indexing: string; bounds: Record<string, Bounds> };
  site_zones: Record<string, SiteZone[]>;
  columns: string[];
  rounds_played: { team: RoundsPlayed; player: RoundsPlayed };
  rounds_played_note: string;
  names: { teams: Record<string, string>; players: Record<string, string> };
  maps: { map: string; file: string; groups: number; casts: number; bytes: number; gzip_bytes: number }[];
  total_groups: number;
}
export interface HeatChunk { map: string; columns: string[]; groups: HeatGroup[] }

export interface OpSide { rounds: number; op_rounds: number; op_rate: number | null; op_round_wins?: number | null; op_round_win_rate?: number | null }
export interface Holder { player_id: string; name: string; op_rounds: number; share?: number }
export interface OpTeam {
  team_id: string; name: string; rounds: number; rounds_with_operator: number;
  possession_rate: number | null; round_win_rate_with_operator: number | null;
  by_side: Record<string, OpSide>;
  by_map: Record<string, OpSide>;
  by_half: Record<string, OpSide>;
  by_team_buy: Record<string, OpSide>;
  holders: Holder[];
  main_holder_first_half: Holder | null;
  main_holder_second_half: Holder | null;
  holder_shifts_between_halves: boolean;
  holders_by_half: Record<string, Holder[]>;
  holders_by_map: Record<string, Holder[]>;
  opening_duels: {
    op_rounds_with_opening_duel: number; opening_duel_win_rate_in_op_rounds: number | null;
    operator_holder_opening_kills: number; operator_holder_opening_deaths: number;
    median_first_contact_s_op_rounds: number | null; median_first_contact_s_non_op_rounds: number | null;
    median_operator_opening_kill_distance_m: number | null;
  };
  defense_setup: {
    def_op_rounds_with_contact: number; early_contact_rounds_first_20s: number;
    early_contact_share: number | null; median_first_contact_s: number | null;
    label: string | null; label_rule: string;
  };
  operator_kills: number; kills: number; operator_kill_share: number | null;
  maps_with_different_main_holder: string[];
  overall_main_holder: { player_id: string; name: string } | null;
}
export interface OpPlayer {
  player_id: string; name: string; team_id: string; team: string; rounds: number;
  operator_rounds: number; possession_rate: number | null; round_win_rate_with_operator: number | null;
  by_side: Record<string, OpSide>; by_map: Record<string, OpSide>; by_team_buy: Record<string, number>;
  operator_kills: number; opening_kills_with_operator: number; opening_deaths_holding_operator: number;
  median_opening_kill_time_s: number | null; median_opening_kill_distance_m: number | null;
}
export interface OperatorProfiles {
  description: string;
  league: { team_rounds: number; team_rounds_with_operator: number; possession_rate: number; operator_rounds_by_team_buy: Record<string, number> };
  teams: OpTeam[];
  players: OpPlayer[];
}

export interface Insight { type: string; text: string; n: number; map?: string }
export interface AntiStrat {
  opponent_team_id: string; opponent: string;
  head_to_head: { maps: number; map_wins: number; series: number; series_wins: number };
  recommendations: Insight[];
}
export interface ScoutingSide { focus: { team_id: string; name: string }; opponent_anti_strats: AntiStrat[]; self_scouting: Insight[] }
export interface Scouting { cloud9: ScoutingSide; cloud9_gc: ScoutingSide; notes: string }
