// Everyday life in the loaded environment: since Phase 7 the characters come from the character system
// (characters/population.js) with roles, daily schedules, navigation and interaction. This file keeps the
// earlier entry points (populate, updateVillagers, villagers) used by main.js and the tests.
import { current } from "./engine/engine.js";
import { populate as populateEnv, updatePopulation, population } from "../characters/population.js";

// Adds the environment's people (once per group). Resolves to the number of people placed.
export function populate(group) {
  return populateEnv(current.env, group);
}

// Called every frame with the camera position. Only runs while its environment is shown.
export function updateVillagers(dt, eye) { updatePopulation(dt, eye); }

export const villagers = { get count() { return population.count; }, get people() { return population.chars; } };
