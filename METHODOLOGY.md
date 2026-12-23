# Sightline — Methodology

## Data
Official GRID VALORANT series feeds plus the VALORANT ability supplements from `cloud9esports/stl-hackathon-2026-grid-starter`: 857 series indexed (856 with played maps), 2,081 maps, 42,556 rounds, 1,518,285 ability casts with a position, 160 teams, 820 players, patches 10.00–13.05, 16 Jan 2025 – 2 Sep 2026. Coverage: VCT Americas (106 series), Game Changers (727), international events incl. Masters Toronto (24). Cloud9: 19 series / 45 maps; Cloud9 GC: 9 series / 21 maps.

## Blueprint 1 — Utility placement
- Each cast is placed at the **caster's position at cast time** (supplement interpolated position; nearest frame or GRID position as fallback). Landing locations are not recorded in any feed.
- Positions are binned into a **24×24 grid** over the GRID map bounds (`cell = cy*24 + cx`), stored as sparse `[index, count]` pairs per slice *(team, player, agent, map, side, patch, ability)*. The UI sums slices for any filter combination.
- **Site zones**: k-means centroids of real spike-plant positions per map. A cast within 22% of the map diagonal of a centroid is assigned to that site, otherwise Mid/Other.
- Ability categories follow the submission priority: placeable (Cypher, Killjoy, Vyse, Chamber) → recon → smoke → stall/molly → flash.
- Every rate shows its denominator: rounds played by the selected team/player on that map and side.

## Blueprint 2 — Operator profiler
- **Possession** = Operator in the player's inventory at the end of the buy phase (bought Operators only).
- **Defense setup**: aggressive if ≥50% of defensive Operator rounds have first contact (first enemy kill) within 20 s of barrier drop (minimum 5 rounds).
- **Holder shifts**: main holder compared between halves and across maps.
- Buy types: pistol = rounds 1 and 13; otherwise by team loadout value at end of buy phase: eco < 5,000, semi-buy < 10,000, half-buy < 20,000, full buy ≥ 20,000.

## Anti-strat & self-scouting
For each real Cloud9 / Cloud9 GC opponent, the dossier reports head-to-head results and the opponent's weakest map (3+ plays), weaker side, pistol record, Operator usage and holders, opening-duel record and anti-eco conversion — each with exact counts. The self-scout panel mirrors the same lens onto Cloud9 itself.

## Data quality — anomalies caught and fixed
1. **Multi-map event ordering**: events are attributed by explicit game id rather than feed order, so later maps never leak into earlier ones.
2. **Time-matched round assignment**: supplement casts without a GRID round reference (mostly buy-phase signature casts) are assigned to rounds by timestamp.
3. **Replayed series / remake fragments**: 87 unofficial map fragments are excluded by keeping only games listed in `meta/games.csv`.

## Limitations
- Caster position ≠ landing location.
- Only bought Operators are counted.
- 17 maps with more than 30 rounds are flagged as possible merged maps.
- 286 casts could not be tied to a round.
- Small samples (e.g. Cloud9 GC head-to-heads of 2 maps) are descriptive only.
