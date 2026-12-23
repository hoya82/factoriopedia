-- Helper mod used only by scripts/dump-game-data.ts (installed into the dump's
-- isolated mod directory, never into the user's own mods).
--
-- Exports values the game computes after the data stage, which --dump-data cannot
-- show. Runs once, when `factorio --create` makes a new map:
--   item_weights  weights the engine derives from recipes when a prototype has none
--   qualities     the visible quality chain, normal first
--   stats         per item, stats of the item, of the entity it places or of the
--                 equipment it becomes, with one value per quality
--   combat_robots health and lifetime of the robots that capsules and rockets create
--
-- Some values only exist after the first tick (a character's logistic cell) or once
-- entities run (the neighbour bonus of reactors). on_init places probes for them in the
-- map; the dump then runs the saved map for a few ticks with --benchmark, and on_tick
-- writes factoriopedia-export-tick.json.
--
-- Values are read from the engine wherever the API has a quality-aware getter. The
-- rest use the quality prototype's own multipliers (documented in QualityPrototype),
-- or are measured on a real instance of each quality (equipment, equipment grids).
-- Units: W for power, J for energy, tiles, seconds, fractions for percentages.

local TICKS_PER_SECOND = 60

--- Measurements that failed, reported by build-data.
local errors = {}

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
    local ok, value = pcall(fn, quality, i)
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

local equipment_grid, character
--- Puts `name` of `quality` into a legendary mech armor worn by a character on the
--- test surface (so surface dependent values such as solar power are defined),
--- returns fn(equipment, grid, character), then empties the grid.
local function measure_equipment(name, quality, fn)
  if not equipment_grid then
    character = test_surface().create_entity({
      name = "character", position = { -16, -16 }, force = "player"
    })
    local armor = character.get_inventory(defines.inventory.character_armor)
    armor.insert({ name = "mech-armor", quality = "legendary" })
    equipment_grid = armor[1].grid or armor[1].create_grid()
  end
  local equipment = equipment_grid.put({ name = name, quality = quality.name })
  if not equipment then error("cannot place " .. name) end
  local ok, result = pcall(fn, equipment, equipment_grid, character)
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
  -- Tiles the building occupies. Vehicles and rolling stock are not placed on the tile
  -- grid, robots take no space, and one rail item places rails of many shapes: no
  -- dimensions for them.
  local rail = t:find("rail") and not (t == "rail-support" or t:find("signal"))
  if e.tile_width > 0 and not (ROLLING_STOCK[t] or t == "car" or t == "spider-vehicle" or rail) then
    add(stats, "dimensions", function() return e.tile_width .. "×" .. e.tile_height end)
  end
  local mineable = e.mineable_properties
  if mineable and mineable.minable then
    add(stats, "mining_time", function() return mineable.mining_time end)
  end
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
  local electric = e.electric_energy_source_prototype
  -- Electric sources that feed the network (generators, solar panels, lightning rods).
  local producer = electric and (electric.usage_priority:find("output") or electric.usage_priority == "solar") and true
  if t == "reactor" then
    -- The prototype's consumption is the heat it puts out; the fuel it burns for that
    -- is less by the burner's effectivity (heating tower: 40 MW of heat from 16 MW of fuel).
    local effectivity = e.burner_prototype and e.burner_prototype.effectivity or 1
    add(stats, "energy_usage", function(q) return e.get_max_energy_usage(q) * TICKS_PER_SECOND / effectivity end)
    add(stats, "heat_output", function(q) return e.get_max_energy_usage(q) * TICKS_PER_SECOND end)
    add(stats, "neighbour_bonus", function() return e.neighbour_bonus end)
  elseif t ~= "accumulator" and not producer then -- accumulators: flow limits below
    -- The game shows the drain as "Min. consumption" and includes it in "Max. consumption".
    local drain
    if e.electric_energy_source_prototype then
      local ok, result = pcall(function()
        local values = {}
        for i, q in ipairs(qualities) do
          values[i] = measure_entity(e.name, q, function(x) return x.electric_drain or 0 end) * TICKS_PER_SECOND
        end
        return values
      end)
      if ok then drain = result else errors[#errors + 1] = e.name .. " drain: " .. tostring(result) end
    end
    add(stats, "energy_usage", function(q, i)
      return e.get_max_energy_usage(q) * TICKS_PER_SECOND + (drain and drain[i] or 0)
    end)
    add(stats, "drain", function(_, i) return drain and drain[i] end)
  end
  if t ~= "accumulator" then
    add(stats, "energy_production", function(q) return e.get_max_energy_production(q) * TICKS_PER_SECOND end)
  end
  -- Emissions are per joule of energy used; at full power that is the prototype's
  -- emissions per minute (build-data checks this against data.raw).
  local sources = { e.burner_prototype, e.fluid_energy_source_prototype, not producer and electric or nil }
  for i = 1, 3 do
    local source = sources[i]
    for pollutant, per_joule in pairs(source and source.emissions_per_joule or {}) do
      if per_joule > 0 then
        add(stats, "pollution:" .. pollutant, function(q)
          return per_joule * e.get_max_energy_usage(q) * TICKS_PER_SECOND * 60
        end)
      end
    end
  end
  local burner_effectivity = e.burner_prototype and e.burner_prototype.effectivity or 1
  local effectivity = burner_effectivity ~= 1 and burner_effectivity
    or ((t == "generator" or t == "burner-generator") and e.effectivity ~= 1 and e.effectivity)
  if effectivity then add(stats, "efficiency", function() return effectivity end) end
  local heat = e.heat_buffer_prototype or e.heat_energy_source_prototype
  if heat then add(stats, "max_temperature", function() return heat.max_temperature end) end
  if t == "boiler" then
    add(stats, "target_temperature", function() return e.target_temperature end)
    local input, output
    for _, box in pairs(e.fluidbox_prototypes) do
      if box.filter and box.production_type == "output" then output = box.filter
      elseif box.filter then input = box.filter end
    end
    if input and output then
      -- Fluid heated per second at full power from its default temperature. Input and
      -- output differ in heat capacity (2.1: water 2 kJ, steam 0.2 kJ per degree).
      local function per_second(fluid, q)
        return e.get_max_energy_usage(q) * TICKS_PER_SECOND
          / (fluid.heat_capacity * (e.target_temperature - input.default_temperature))
      end
      add(stats, "fluid_consumption:" .. input.name, function(q) return per_second(input, q) end)
      add(stats, "fluid_output:" .. output.name, function(q) return per_second(output, q) end)
    end
  end
  if t == "generator" or t == "fusion-generator" or t == "fusion-reactor" then
    local input, output
    for _, box in pairs(e.fluidbox_prototypes) do
      if box.filter and box.production_type == "output" then output = box.filter
      elseif box.filter then input = box.filter end
    end
    local fluid = t == "fusion-reactor" and output or input
    if fluid then
      add(stats, (t == "fusion-reactor" and "fluid_output:" or "fluid_consumption:") .. fluid.name, function(q)
        return e.get_fluid_usage_per_tick(q) * TICKS_PER_SECOND
      end)
    end
  end
  local receiver = e.effect_receiver
  local base_productivity = receiver and receiver.base_effect and receiver.base_effect.productivity
  if base_productivity and base_productivity ~= 0 then
    add(stats, "base_productivity", function() return base_productivity end)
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
  if t == "storage-tank" or t == "fluid-wagon" or t == "pipe" or t == "pipe-to-ground" then
    add(stats, "fluid_capacity", function(q) return e.get_fluid_capacity(q) end)
  end
  if t == "pump" or t == "offshore-pump" then
    add(stats, "pumping_speed", function(q) return e.get_pumping_speed(q) * TICKS_PER_SECOND end)
  end
  if t == "radar" then
    add(stats, "radar_coverage", function(q) return e.get_max_distance_of_nearby_sector_revealed(q) end)
    add(stats, "radar_scan", function(q) return e.get_max_distance_of_sector_revealed(q) end)
  end
  if (TURRETS[t] or t == "artillery-wagon") and e.attack_parameters then
    local attack = e.attack_parameters
    local manual = e.manual_range_modifier
    if manual and manual ~= 1 then
      add(stats, "automatic_range", function(q) return attack.range * q.range_multiplier end)
      add(stats, "manual_range", function(q) return attack.range * q.range_multiplier * manual end)
    else
      add(stats, "range", function(q) return attack.range * q.range_multiplier end)
    end
    add(stats, "min_range", function() return attack.min_range end)
    add(stats, "shooting_speed", function() return TICKS_PER_SECOND / attack.cooldown end)
    add(stats, "energy_per_shot", function() return attack.ammo_type and attack.ammo_type.energy_consumption end)
  end
  if t == "lightning-attractor" then
    add(stats, "range", function(q) return e.get_attraction_range_elongation(q) end)
  end
  if FLYING_ROBOTS[t] then
    add(stats, "robot_energy", function(q) return e.get_max_energy(q) end)
    add(stats, "robot_speed", function() return e.speed * TICKS_PER_SECOND * 3.6 end)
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
    -- LuaEquipment.generator_power ignores quality; the grid total does not.
    add(stats, "power_output", function(q)
      return measure_equipment(eq.name, q, function(_, grid) return grid.get_generator_energy(q.name) end) * TICKS_PER_SECOND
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
    add(stats, "shooting_speed", function() return TICKS_PER_SECOND / attack.cooldown end)
    add(stats, "energy_per_shot", function() return attack.ammo_type and attack.ammo_type.energy_consumption end)
  end
  if t == "energy-shield-equipment" and (eq.energy_per_shield or 0) > 0 then
    add(stats, "energy_per_hitpoint", function() return eq.energy_per_shield end)
    add(stats, "recharge_speed", function(q)
      return eq.get_energy_consumption(q) / eq.energy_per_shield * TICKS_PER_SECOND
    end)
  end
  if t == "roboport-equipment" then
    -- What the roboport adds to the wearer's logistic cell and network.
    -- Construction area and robot limit only exist once the wearer's logistic cell is
    -- set up, a tick later: see place_roboport_probes / on_tick below.
    add(stats, "buffer_recharge_rate", function(q) return eq.get_energy_consumption(q) * TICKS_PER_SECOND end)
  else
    add(stats, "energy_consumption", function(q) return eq.get_energy_consumption(q) * TICKS_PER_SECOND end)
  end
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
  if t == "ammo" then
    add(stats, "magazine_size", function() return item.magazine_size end)
    local ammo = item.get_ammo_type()
    if ammo and (ammo.range_modifier or 1) ~= 1 then
      add(stats, "range_modifier", function() return ammo.range_modifier end)
    end
  end
  if t == "capsule" then
    local attack = item.capsule_action and item.capsule_action.attack_parameters
    if attack and (attack.range or 0) > 0 then
      add(stats, "range", function(q) return attack.range * q.range_multiplier end)
    end
  end
  local tile = item.place_as_tile_result and item.place_as_tile_result.result
  if tile and tile.walking_speed_modifier ~= 1 then
    add(stats, "walking_speed", function() return tile.walking_speed_modifier end)
  end
end

-- ------------------------------------------------------------- probes for on_tick

--- One character per personal roboport item and quality, each wearing that roboport.
local function place_roboport_probes()
  local probes = {}
  for name, item in pairs(prototypes.item) do
    local equipment = item.place_as_equipment_result
    if equipment and equipment.type == "roboport-equipment" then
      for i, q in ipairs(qualities) do
        local wearer = test_surface().create_entity({
          name = "character", position = { -48 + 4 * #probes, 48 }, force = "player"
        })
        local armor = wearer.get_inventory(defines.inventory.character_armor)
        armor.insert({ name = "mech-armor", quality = "legendary" })
        local grid = armor[1].grid or armor[1].create_grid()
        if not grid.put({ name = equipment.name, quality = q.name }) then
          errors[#errors + 1] = name .. ": cannot place " .. q.name .. " probe"
        end
        probes[#probes + 1] = { item = name, index = i, wearer = wearer }
      end
    end
  end
  storage.roboport_probes = probes
end

--- Reactor blocks (columns × rows): a lone reactor and the 2 × N blocks players build.
local REACTOR_LAYOUTS = { { 1, 1 }, { 2, 1 }, { 2, 2 }, { 2, 3 } }
--- Fuel is read at the first tick from FUEL_TICK and again when the probes are read.
local FUEL_TICK, PROBE_TICK = 10, 40

--- A fuel item the burner accepts.
local function fuel_for(burner)
  for name, item in pairs(prototypes.item) do
    for _, category in ipairs(item.fuel_categories or {}) do
      if burner.fuel_categories[category] then return name end
    end
  end
end

--- Every reactor type with a neighbour bonus, built in each of REACTOR_LAYOUTS and
--- running: fuelled, fed its input fluids and powered when it needs electricity.
local function place_reactor_probes()
  local reactors, band = {}, 0
  local found = prototypes.get_entity_filtered({ { filter = "type", type = { "reactor", "fusion-reactor" } } })
  for name, reactor in pairs(found) do
    if (reactor.neighbour_bonus or 0) > 0 then
      local fuel = fuel_for(reactor.burner_prototype)
      local w, h = reactor.tile_width, reactor.tile_height
      local layouts = {}
      for j, size in ipairs(REACTOR_LAYOUTS) do
        local columns, rows = size[1], size[2]
        local x0, y0 = -60 + 30 * (j - 1), -60 + 25 * band
        local entities = {}
        for r = 0, rows - 1 do
          for c = 0, columns - 1 do
            local e = test_surface().create_entity({
              name = name, position = { x0 + (c + 0.5) * w, y0 + (r + 0.5) * h }, force = "player"
            })
            if not e then error("cannot create " .. name) end
            if fuel then e.insert({ name = fuel, count = 1 }) end
            for _, box in ipairs(reactor.fluidbox_prototypes) do
              if box.production_type == "input" and box.filter then
                e.insert_fluid({ name = box.filter.name, amount = 1e6 })
              end
            end
            entities[#entities + 1] = e
          end
        end
        if reactor.electric_energy_source_prototype then
          -- A substation beside the block reaches its first column; the interface in
          -- its supply area powers it.
          local x, y = x0 + columns * w + 1, y0 + rows * h / 2
          test_surface().create_entity({ name = "substation", position = { x, y }, force = "player" })
          local source = test_surface().create_entity({
            name = "electric-energy-interface", position = { x + 3, y }, force = "player"
          })
          source.electric_buffer_size = 1e12
          source.power_production = 1e9
          source.energy = 1e12
        end
        layouts[j] = { columns = columns, rows = rows, entities = entities }
      end
      reactors[name] = { neighbour_bonus = reactor.neighbour_bonus, layouts = layouts }
      band = band + 1
    end
  end
  storage.reactor_probes = reactors
end

--- The fluid in an entity's first output fluidbox, if any.
local function output_fluid(e)
  for i = 1, e.fluids_count do
    local box = e.get_fluid_box_prototype(i)
    if box and box.object_name ~= "LuaFluidBoxPrototype" then box = box[1] end
    if box and box.production_type == "output" then return e.get_fluid(i) end
  end
end

--- Per reactor of each probed block: the fuel it burns (W), the neighbour bonus it gets
--- (readable on reactors only) and, for reactors that make a fluid, the temperature of
--- that fluid. Fusion reactors show their bonus only there: their plasma is 1 million °C
--- times (1 + bonus), mixed with the plasma of the reactors it is piped to.
local function read_reactor_probes(tick, tick_errors)
  local out = {}
  local seconds = (tick - storage.fuel_tick) / TICKS_PER_SECOND
  for name, reactor in pairs(storage.reactor_probes) do
    local layouts = {}
    for j, layout in ipairs(reactor.layouts) do
      local bonus, fuel_power, temperature = {}, {}, {}
      for i, e in ipairs(layout.entities) do
        if e.type == "reactor" then bonus[i] = e.neighbour_bonus end
        local before = layout.fuel[i]
        if before and e.burner.currently_burning then
          fuel_power[i] = (before - e.burner.remaining_burning_fuel) / seconds
        else
          fuel_power[i] = 0
          tick_errors[#tick_errors + 1] = name .. ": probe " .. j .. "/" .. i .. " burns no fuel"
        end
        local fluid = output_fluid(e)
        if fluid then temperature[i] = fluid.temperature end
      end
      layouts[j] = {
        columns = layout.columns,
        rows = layout.rows,
        bonus = #bonus > 0 and bonus or nil,
        fuel_power = fuel_power,
        temperature = #temperature > 0 and temperature or nil,
      }
    end
    out[name] = { neighbour_bonus = reactor.neighbour_bonus, layouts = layouts }
  end
  return out
end

--- One space platform per thruster type and quality, pushed from rest by a single full
--- thruster of that quality toward a neighbouring space location.
local function place_thruster_probes()
  local probes = {}
  local connection
  for _, c in pairs(prototypes.space_connection) do connection = connection or c end
  local starter = prototypes.item["space-platform-starter-pack"]
  if not (connection and starter) then return probes end
  -- A platform only takes a schedule to places its force has unlocked.
  game.forces.player.unlock_space_location(connection.from.name)
  game.forces.player.unlock_space_location(connection.to.name)
  local found = prototypes.get_entity_filtered({ { filter = "type", type = "thruster" } })
  for name, thruster in pairs(found) do
    local fluids = {}
    for _, box in ipairs(thruster.fluidbox_prototypes) do
      if box.filter then fluids[#fluids + 1] = box.filter.name end
    end
    for i, q in ipairs(qualities) do
      local platform = game.forces.player.create_space_platform({
        name = "factoriopedia-" .. name .. "-" .. q.name,
        planet = connection.from.name,
        starter_pack = starter.name,
      })
      platform.apply_starter_pack()
      local s = platform.surface
      -- Foundation down to y = 10; the thruster's exhaust needs empty space below it.
      local tiles = {}
      for x = -8, 7 do
        for y = -8, 9 do tiles[#tiles + 1] = { name = "space-platform-foundation", position = { x, y } } end
      end
      s.set_tiles(tiles)
      local e = s.create_entity({
        name = name, quality = q.name, position = { 0, 10 - thruster.tile_height / 2 }, force = "player"
      })
      if not e then error("cannot create " .. name .. " on a platform") end
      for _, fluid in ipairs(fluids) do e.insert_fluid({ name = fluid, amount = 1e6 }) end
      platform.schedule = { current = 1, records = { { station = connection.to.name } } }
      platform.paused = false
      probes[#probes + 1] = { name = name, index = i, platform = platform, entity = e, fluid = fluids[1] }
    end
  end
  storage.thruster_probes = probes
end

--- Thrust that gives a platform of `weight` at `speed` the acceleration it gets in a tick,
--- by inverting the game's acceleration expression (linear in thrust). This is the
--- engine's own thrust value, per tick; the tooltip shows it in other units.
local function thrust_from(speed, acceleration, weight)
  local expression = prototypes.utility_constants.space_platform_acceleration_expression
  local function at(thrust)
    return helpers.evaluate_expression(expression, { speed = speed, thrust = thrust, weight = weight, width = 0, height = 0 })
  end
  local base = at(0)
  return (acceleration - base) / (at(1e9) - base) * 1e9
end

--- Reads each thruster probe's platform speed. Thrust is taken from the first tick that
--- starts moving, where drag is smallest, while the thruster is full (maximum performance).
local function step_thruster_probes()
  for _, probe in ipairs(storage.thruster_probes or {}) do
    local now = { speed = probe.platform.speed, weight = probe.platform.weight }
    local before = probe.last
    if not probe.thrust and before and before.speed > 0 then
      probe.thrust = thrust_from(before.speed, now.speed - before.speed, before.weight)
    end
    probe.last = now
  end
end

--- Per thruster type and quality: its thrust (engine units, see thrust_from) and the
--- fuel it burns per second since FUEL_TICK, both at maximum performance.
local function read_thruster_probes(tick, tick_errors)
  local out = {}
  local seconds = (tick - storage.fuel_tick) / TICKS_PER_SECOND
  for _, probe in ipairs(storage.thruster_probes) do
    local entry = out[probe.name] or { thrust = {}, fluid_usage = {} }
    if probe.platform.state ~= defines.space_platform_state.on_the_path then
      tick_errors[#tick_errors + 1] = probe.name .. " (quality " .. probe.index .. "): platform state " .. probe.platform.state
    end
    if not probe.thrust then
      tick_errors[#tick_errors + 1] = probe.name .. " (quality " .. probe.index .. "): platform did not move"
    end
    entry.thrust[probe.index] = probe.thrust or 0
    entry.fluid_usage[probe.index] = (probe.fluid_at_start - probe.entity.get_fluid_count(probe.fluid)) / seconds
    out[probe.name] = entry
  end
  return out
end

script.on_event(defines.events.on_tick, function(event)
  if storage.probed then return end
  step_thruster_probes()
  if not storage.fuel_tick and event.tick >= FUEL_TICK then
    storage.fuel_tick = event.tick
    for _, reactor in pairs(storage.reactor_probes) do
      for _, layout in ipairs(reactor.layouts) do
        layout.fuel = {}
        for i, e in ipairs(layout.entities) do
          layout.fuel[i] = e.burner.currently_burning and e.burner.remaining_burning_fuel or nil
        end
      end
    end
    for _, probe in ipairs(storage.thruster_probes or {}) do
      probe.fluid_at_start = probe.entity.get_fluid_count(probe.fluid)
    end
  end
  if event.tick < PROBE_TICK then return end
  storage.probed = true
  local roboports, tick_errors = {}, {}
  for _, probe in ipairs(storage.roboport_probes) do
    local cell, network = probe.wearer.logistic_cell, probe.wearer.logistic_network
    if cell and network then
      local entry = roboports[probe.item] or { construction_area = {}, robot_limit = {} }
      entry.construction_area[probe.index] = 2 * cell.construction_radius
      entry.robot_limit[probe.index] = network.robot_limit
      roboports[probe.item] = entry
    else
      tick_errors[#tick_errors + 1] = probe.item .. " (quality " .. probe.index .. "): no logistic cell at tick " .. event.tick
    end
  end
  local reactors = read_reactor_probes(event.tick, tick_errors)
  local thrusters = read_thruster_probes(event.tick, tick_errors)
  helpers.write_file(
    "factoriopedia-export-tick.json",
    helpers.table_to_json({ roboports = roboports, reactors = reactors, thrusters = thrusters, errors = tick_errors }),
    false
  )
end)

-- ------------------------------------------------------------- export

script.on_init(function()
  local item_weights, stats = {}, {}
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
  for _, q in ipairs(qualities) do
    quality_list[#quality_list + 1] = {
      name = q.name,
      level = q.level,
      default_multiplier = q.default_multiplier,
      range_multiplier = q.range_multiplier,
      asteroid_collector_collection_radius_bonus = q.asteroid_collector_collection_radius_bonus,
      logistic_cell_charging_energy_multiplier = q.logistic_cell_charging_energy_multiplier,
      logistic_cell_charging_station_count_bonus = q.logistic_cell_charging_station_count_bonus,
    }
  end

  -- Robots made by capsules have no item of their own.
  local combat_robots = {}
  for name, robot in pairs(prototypes.get_entity_filtered({ { filter = "type", type = { "combat-robot", "capture-robot" } } })) do
    local list = {}
    add(list, "health", function(q) return robot.get_max_health(q) end)
    add(list, "robot_lifetime", function(q)
      return measure_entity(name, q, function(x) return x.time_to_live end) / TICKS_PER_SECOND
    end)
    if #list > 0 then combat_robots[name] = list end
  end

  place_roboport_probes()
  place_reactor_probes()
  place_thruster_probes()

  helpers.write_file(
    "factoriopedia-export.json",
    helpers.table_to_json({
      item_weights = item_weights,
      qualities = quality_list,
      stats = stats,
      combat_robots = combat_robots,
      errors = errors,
    }),
    false
  )
end)
