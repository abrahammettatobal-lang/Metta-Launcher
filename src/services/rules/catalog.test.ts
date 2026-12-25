import { describe, expect, it } from "vitest";
import { describeRules, presetChanges, rawValue, RULE_GROUPS, RULE_PRESETS, RULES } from "./catalog";

/** Nombres sacados de mundos reales de cada versión. */
const V1_21_8 =
  "allowFireTicksAwayFromPlayer announceAdvancements blockExplosionDropDecay commandBlockOutput commandModificationBlockLimit disableElytraMovementCheck disablePlayerMovementCheck disableRaids doDaylightCycle doEntityDrops doFireTick doImmediateRespawn doInsomnia doLimitedCrafting doMobLoot doMobSpawning doPatrolSpawning doTileDrops doTraderSpawning doVinesSpread doWardenSpawning doWeatherCycle drowningDamage enderPearlsVanishOnDeath fallDamage fireDamage forgiveDeadPlayers freezeDamage globalSoundEvents keepInventory lavaSourceConversion locatorBar logAdminCommands maxCommandChainLength maxCommandForkCount maxEntityCramming mobExplosionDropDecay mobGriefing naturalRegeneration playersNetherPortalCreativeDelay playersNetherPortalDefaultDelay playersSleepingPercentage projectilesCanBreakBlocks randomTickSpeed reducedDebugInfo sendCommandFeedback showDeathMessages snowAccumulationHeight spawnChunkRadius spawnRadius spectatorsGenerateChunks tntExplodes tntExplosionDropDecay universalAnger waterSourceConversion".split(" ");
const V1_21_11 =
  "advance_time advance_weather allow_entering_nether_using_portals block_drops block_explosion_drop_decay command_block_output command_blocks_work drowning_damage elytra_movement_check ender_pearls_vanish_on_death entity_drops fall_damage fire_damage fire_spread_radius_around_player forgive_dead_players freeze_damage global_sound_events immediate_respawn keep_inventory lava_source_conversion limited_crafting locator_bar log_admin_commands max_block_modifications max_command_forks max_command_sequence_length max_entity_cramming max_snow_accumulation_height mob_drops mob_explosion_drop_decay mob_griefing natural_health_regeneration player_movement_check players_nether_portal_creative_delay players_nether_portal_default_delay players_sleeping_percentage projectiles_can_break_blocks pvp raids random_tick_speed reduced_debug_info respawn_radius send_command_feedback show_advancement_messages show_death_messages spawn_mobs spawn_monsters spawn_patrols spawn_phantoms spawn_wandering_traders spawn_wardens spawner_blocks_work spectators_generate_chunks spread_vines tnt_explodes tnt_explosion_drop_decay universal_anger water_source_conversion".split(" ");
const world = (keys: string[], prefix = "") => Object.fromEntries(keys.map((k) => [prefix + k, "true"]));

describe("catálogo de reglas", () => {
  it("explica todas las reglas de los mundos reales", () => {
    for (const rules of [world(V1_21_8), world(V1_21_11, "minecraft:")]) {
      const rows = describeRules(rules);
      expect(rows.filter((r) => r.group === "mods").map((r) => r.key)).toEqual([]);
      expect(new Set(rows.map((r) => r.title)).size).toBe(rows.length);
    }
  });
  it("no repite nombres y todos los grupos existen", () => {
    for (const field of ["legacy", "modern"] as const) {
      const names = RULES.map((r) => r[field]).filter(Boolean);
      expect(new Set(names).size).toBe(names.length);
    }
    const groups = new Set(RULE_GROUPS.map((g) => g.id));
    for (const r of RULES) expect(groups.has(r.group) && r.help.endsWith("."), r.title).toBe(true);
  });
  it("da la vuelta a las reglas antiguas negativas", () => {
    const [old] = describeRules({ disableRaids: "false" });
    expect([old!.value, rawValue(old!, "false")]).toEqual(["true", "true"]);
    const [now] = describeRules({ "minecraft:raids": "true" });
    expect([now!.value, rawValue(now!, "false")]).toEqual(["true", "false"]);
  });
  it("las reglas de mods se ven aunque no se conozcan", () => {
    const [row] = describeRules({ "securitycraft:fakeLavaSource_conversion": "3" });
    expect(row).toMatchObject({ group: "mods", kind: "number", title: "Securitycraft fake lava source conversion" });
  });
  it("los ajustes rápidos solo tocan lo que existe y cambia", () => {
    const calm = RULE_PRESETS[0]!;
    const old = describeRules({ keepInventory: "true", mobGriefing: "true", doFireTick: "true" });
    expect(presetChanges(calm, old)).toEqual({ mobGriefing: "false", doFireTick: "false" });
    const now = describeRules({ "minecraft:keep_inventory": "false", "minecraft:fire_spread_radius_around_player": "128" });
    expect(presetChanges(calm, now)).toEqual({ "minecraft:keep_inventory": "true", "minecraft:fire_spread_radius_around_player": "0" });
  });
});
