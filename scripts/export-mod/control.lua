-- Helper mod used only by scripts/dump-game-data.ts (installed into the dump's
-- isolated mod directory, never into the user's own mods).
--
-- Exports values the game computes after the data stage, which --dump-data cannot
-- show. Runs once, when `factorio --create` makes a new map:
--   item_weights  weights the engine derives from recipes when a prototype has none
--   qualities     the visible quality chain, normal first
--   stats         per item, stats of the item, of the entity it places or of the
--                 equipment it becomes, with one value per quality
--
-- Values are read from the engine wherever the API has a quality-aware getter. The
-- rest use the quality prototype's own multipliers (documented in QualityPrototype),
-- or are measured on a real instance of each quality (equipment, equipment grids).
-- Units: W for power, J for energy, tiles, seconds, fractions for percentages.

local TICKS_PER_SECOND = 60

local qualities = {}
do
  local quality = prototypes.quality["normal"]
  while quality do
    if not quality.hidden then qualities[#qualities + 1] = quality end
    quality = quality.next
  end
end

--- Values of fn(quality) for every quality, or nil when the stat does not apply:
--- the getter errors, returns nil or a non-finite number (table_to_json would write
--- `inf`, which is not JSON), or gives 0 for every quality.
local function each(fn)
  local values, any = {}, false
  for i, quality in ipairs(qualities) do
    local ok, value = pcall(fn, quality)
    if not ok or value == nil then return nil end
    if type(value) == "number" and (value ~= value or value == math.huge or value == -math.huge) then
      return nil
    end
    values[i] = value
    if value ~= 0 then any = true end
  end
  return any and values or nil
end

local function add(stats, key, fn)
  local values = each(fn)
  if values then stats[#stats + 1] = { key = key, values = values } end
end

-- ------------------------------------------------------------- measuring instances

local surface
local function test_surface()
  if not surface then
    surface = game.create_surface("factoriopedia-export")
    surface.generate_with_lab_tiles = true
    surface.request_to_generate_chunks({ 0, 0 }, 2)
    surface.force_generate_chunk_requests()
  end
  return surface
end

--- Creates `name` of `quality` on the test surface, returns fn(entity), removes it.
local function measure_entity(name, quality, fn)
  local entity = test_surface().create_entity({
    name = name, quality = quality.name, position = { 16, 16 }, force = "player"
  })
  if not entity then error("cannot create " .. name) end
  local ok, result = pcall(fn, entity)
  entity.destroy()
  if not ok then error(result) end
  return result
end

local equipment_grid
--- Puts `name` of `quality` into a legendary mech armor worn by a character on the
--- test surface (so surface dependent values such as solar power are defined),
--- returns fn(equipment), then empties the grid.
local function measure_equipment(name, quality, fn)
  if not equipment_grid then
    local character = test_surface().create_entity({
      name = "character", position = { -16, -16 }, force = "player"
    })
    local armor = character.get_inventory(defines.inventory.character_armor)
    armor.insert({ name = "mech-armor", quality = "legendary" })
    equipment_grid = armor[1].grid or armor[1].create_grid()
  end
  local equipment = equipment_grid.put({ name = name, quality = quality.name })
  if not equipment then error("cannot place " .. name) end
  local ok, result = pcall(fn, equipment)
  equipment_grid.clear()
  if not ok then error(result) end
  return result
end

--- Equipment grid size of an armor item of `quality`, as "W×H".
local function armor_grid_size(name, quality)
  local inventory = game.create_inventory(1)
  inventory.insert({ name = name, quality = quality.name })
  local grid = inventory[1].grid or inventory[1].create_grid()
  local size = grid.width .. "×" .. grid.height
  inventory.destroy()
  return size
end

-- ------------------------------------------------------------- entities

local MODULE_INVENTORY = {
  ["assembling-machine"] = defines.inventory.crafter_modules,
  ["furnace"] = defines.inventory.crafter_modules,
  ["rocket-silo"] = defines.inventory.crafter_modules,
  ["lab"] = defines.inventory.lab_modules,
  ["mining-drill"] = defines.inventory.mining_drill_modules,
  ["beacon"] = defines.inventory.beacon_modules,
  ["agricultural-tower"] = defines.inventory.agricultural_tower_modules,
}
local STORAGE_INVENTORY = {
  ["container"] = defines.inventory.chest,
  ["logistic-container"] = defines.inventory.chest,
  ["cargo-wagon"] = defines.inventory.cargo_wagon,
  ["car"] = defines.inventory.car_trunk,
  ["spider-vehicle"] = defines.inventory.spider_trunk,
  ["space-platform-hub"] = defines.inventory.hub_main,
  ["cargo-landing-pad"] = defines.inventory.cargo_landing_pad_main,
}
local CRAFTERS = { ["assembling-machine"] = true, ["furnace"] = true, ["rocket-silo"] = true }
local TURRETS = {
  ["ammo-turret"] = true, ["electric-turret"] = true, ["fluid-turret"] = true, ["artillery-turret"] = true
}
local ROLLING_STOCK = {
  ["locomotive"] = true, ["cargo-wagon"] = true, ["fluid-wagon"] = true, ["artillery-wagon"] = true
}
local BELTS = {
  ["transport-belt"] = true, ["underground-belt"] = true, ["splitter"] = true, ["lane-splitter"] = true
}
local FLYING_ROBOTS = { ["construction-robot"] = true, ["logistic-robot"] = true }

local function entity_stats(e, stats)
  local t = e.type
  add(stats, "health", function(q) return e.get_max_health(q) end)
  if CRAFTERS[t] then
    add(stats, "crafting_speed", function(q) return e.get_crafting_speed(q) end)
  end
  if t == "lab" then
    add(stats, "research_speed", function(q) return e.get_researching_speed(q) end)
    add(stats, "science_pack_drain", function(q)
      local drain = (e.science_pack_drain_rate_percent or 100) / 100
      return e.uses_quality_drain_modifier and drain * q.science_pack_drain_multiplier or drain
    end)
  end
  if t == "mining-drill" then
    add(stats, "mining_speed", function() return e.mining_speed end)
    add(stats, "mining_area", function(q) return math.floor(2 * e.get_mining_drill_radius(q) + 0.5) end)
    add(stats, "resource_drain", function(q)
      return (e.resource_drain_rate_percent or 100) / 100 * q.mining_drill_resource_drain_multiplier
    end)
  end
  local module_inventory = MODULE_INVENTORY[t]
  if module_inventory then
    add(stats, "module_slots", function(q) return e.get_inventory_size(module_inventory, q) end)
  end
  if t == "beacon" then
    add(stats, "distribution_efficiency", function(q)
      return e.distribution_effectivity + e.distribution_effectivity_bonus_per_quality_level * q.level
    end)
    add(stats, "beacon_area", function(q) return 2 * e.get_supply_area_distance(q) + e.tile_width end)
  end
  if t ~= "accumulator" then -- for accumulators these are the flow limits below
    add(stats, "energy_usage", function(q) return e.get_max_energy_usage(q) * TICKS_PER_SECOND end)
    add(stats, "energy_production", function(q) return e.get_max_energy_production(q) * TICKS_PER_SECOND end)
  end
  if t == "accumulator" then
    local source = e.electric_energy_source_prototype
    add(stats, "energy_capacity", function(q) return source.buffer_capacity * q.accumulator_capacity_multiplier end)
    add(stats, "input_flow_limit", function(q) return source.get_input_flow_limit(q) * TICKS_PER_SECOND end)
    add(stats, "output_flow_limit", function(q) return source.get_output_flow_limit(q) * TICKS_PER_SECOND end)
  end
  if t == "electric-pole" then
    add(stats, "supply_area", function(q) return 2 * e.get_supply_area_distance(q) end)
    add(stats, "wire_reach", function(q) return e.get_max_wire_distance(q) end)
  end
  if t == "inserter" then
    add(stats, "rotation_speed", function(q) return e.get_inserter_rotation_speed(q) * TICKS_PER_SECOND * 360 end)
  end
  if BELTS[t] then
    -- Two lanes of four items per tile.
    add(stats, "belt_speed", function() return e.belt_speed * TICKS_PER_SECOND * 8 end)
  end
  local storage_inventory = STORAGE_INVENTORY[t]
  if storage_inventory then
    add(stats, "storage_size", function(q) return e.get_inventory_size(storage_inventory, q) end)
  end
  if t == "cargo-bay" then
    add(stats, "inventory_size_bonus", function(q) return e.get_inventory_size_bonus(q) end)
  end
  if t == "storage-tank" or t == "fluid-wagon" then
    add(stats, "fluid_capacity", function(q) return e.get_fluid_capacity(q) end)
  end
  if t == "pump" or t == "offshore-pump" then
    add(stats, "pumping_speed", function(q) return e.get_pumping_speed(q) * TICKS_PER_SECOND end)
  end
  if t == "radar" then
    add(stats, "radar_coverage", function(q) return e.get_max_distance_of_nearby_sector_revealed(q) end)
    add(stats, "radar_scan", function(q) return e.get_max_distance_of_sector_revealed(q) end)
  end
  if TURRETS[t] and e.attack_parameters then
    local attack = e.attack_parameters
    add(stats, "range", function(q) return attack.range * q.range_multiplier end)
    add(stats, "shooting_speed", function() return TICKS_PER_SECOND / attack.cooldown end)
  end
  if FLYING_ROBOTS[t] then
    add(stats, "robot_energy", function(q) return e.get_max_energy(q) end)
  end
  if ROLLING_STOCK[t] then
    add(stats, "max_speed", function(q) return e.get_max_speed(q) * TICKS_PER_SECOND * 3.6 end)
  end
  if t == "asteroid-collector" then
    add(stats, "arm_count", function(q) return e.arm_count_base + e.arm_count_quality_scaling * q.level end)
  end
  if e.grid_prototype then
    add(stats, "grid_size", function(q)
      return measure_entity(e.name, q, function(entity)
        return entity.grid.width .. "×" .. entity.grid.height
      end)
    end)
  end
end

-- ------------------------------------------------------------- equipment

local function equipment_stats(eq, stats)
  local t = eq.type
  add(stats, "shield", function(q) return eq.get_shield(q) end)
  add(stats, "movement_bonus", function(q) return eq.get_movement_bonus(q) end)
  add(stats, "inventory_bonus", function(q) return eq.get_inventory_bonus(q) end)
  if t == "solar-panel-equipment" then
    add(stats, "solar_power", function(q)
      return measure_equipment(eq.name, q, function(x) return x.max_solar_power end) * TICKS_PER_SECOND
    end)
  elseif t == "generator-equipment" then
    add(stats, "power_output", function(q)
      return measure_equipment(eq.name, q, function(x) return x.generator_power end) * TICKS_PER_SECOND
    end)
  end
  if t == "battery-equipment" then
    add(stats, "battery_capacity", function(q)
      return measure_equipment(eq.name, q, function(x) return x.max_energy end)
    end)
  end
  if t == "active-defense-equipment" and eq.attack_parameters then
    local attack = eq.attack_parameters
    add(stats, "range", function(q) return attack.range * q.range_multiplier end)
  end
  add(stats, "energy_consumption", function(q) return eq.get_energy_consumption(q) * TICKS_PER_SECOND end)
end

-- ------------------------------------------------------------- items

local MODULE_EFFECTS = { "speed", "productivity", "consumption", "pollution", "quality" }

local lab_inputs = {}
for _, lab in pairs(prototypes.get_entity_filtered({ { filter = "type", type = "lab" } })) do
  for _, name in pairs(lab.lab_inputs or {}) do lab_inputs[name] = true end
end

local function item_stats(item, stats)
  local t = item.type
  if t == "module" then
    for _, key in ipairs(MODULE_EFFECTS) do
      add(stats, "module_" .. key, function(q) return item.get_module_effects(q)[key] or 0 end)
    end
  end
  if t == "repair-tool" or t == "tool" then
    add(stats, "durability", function(q) return item.get_durability(q) end)
  end
  if lab_inputs[item.name] and t ~= "tool" then
    add(stats, "science_capacity", function(q) return q.science_capacity_multiplier end)
  end
  if t == "armor" then
    add(stats, "inventory_size_bonus", function(q) return item.get_inventory_size_bonus(q) end)
    if item.equipment_grid then
      add(stats, "grid_size", function(q) return armor_grid_size(item.name, q) end)
    end
  end
  if t == "gun" and item.attack_parameters then
    local attack = item.attack_parameters
    add(stats, "range", function(q) return attack.range * q.range_multiplier end)
    add(stats, "shooting_speed", function() return TICKS_PER_SECOND / attack.cooldown end)
  end
  if (item.fuel_acceleration_multiplier or 1) ~= 1 then
    add(stats, "fuel_acceleration", function(q)
      return item.fuel_acceleration_multiplier + item.fuel_acceleration_multiplier_quality_bonus * q.level
    end)
  end
  if (item.fuel_top_speed_multiplier or 1) ~= 1 then
    add(stats, "fuel_top_speed", function(q)
      return item.fuel_top_speed_multiplier + item.fuel_top_speed_multiplier_quality_bonus * q.level
    end)
  end
  add(stats, "spoil_time", function(q) return item.get_spoil_ticks(q) / TICKS_PER_SECOND end)
end

-- ------------------------------------------------------------- export

script.on_init(function()
  local item_weights, stats, errors = {}, {}, {}
  for name, item in pairs(prototypes.item) do
    item_weights[name] = item.weight
    local list = {}
    local ok, err = pcall(function()
      item_stats(item, list)
      if item.place_result then entity_stats(item.place_result, list) end
      if item.place_as_equipment_result then equipment_stats(item.place_as_equipment_result, list) end
    end)
    if not ok then errors[#errors + 1] = name .. ": " .. tostring(err) end
    if #list > 0 then stats[name] = list end
  end

  local quality_list = {}
  for _, q in ipairs(qualities) do quality_list[#quality_list + 1] = { name = q.name, level = q.level } end

  helpers.write_file(
    "factoriopedia-export.json",
    helpers.table_to_json({
      item_weights = item_weights,
      qualities = quality_list,
      stats = stats,
      errors = errors,
    }),
    false
  )
end)
