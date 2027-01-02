#!/usr/bin/env node
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { economyIncomeForecasts } from './_economy-income-forecasts.ts';
import { fileURLToPath } from 'node:url';

import { ECON_CURRENCIES } from '../api/_economy.ts';
import {
  ACADEMY_CHECKLIST,
  ACADEMY_TRIAL,
  COMBAT_MISSIONS,
  DAILY_HUNT_LIMIT,
  DAILY_MISSION_LIMIT,
  FETCH_S_MISSION_ID,
  FIELD_MISSIONS,
  HUNT_AS_CHANCE_DEFAULT,
  HUNT_AS_MIN_LEVEL,
  HUNT_FS_CHANCE_DEFAULT,
  HUNT_FS_MIN_LEVEL,
  HUNT_MISSION_IDS,
} from '../api/missions/_mission-catalog.ts';
import { CLAN_WAR_PVP_WIN_SCROLLS } from '../api/clan/war/_war-points.ts';
import { ITEM_CATALOG } from '../api/pvp/_item-catalog.ts';
import {
  DECLARE_WAR_WR,
  MAINT_BASE,
  MAINT_EXPONENT,
  SEALS_PER_SECTOR_PER_DAY,
  SECTOR_WAR_WR,
  TAX_BURN_SHARE,
  TAX_CATCHUP_DAYS_MAX,
  TAX_DAILY_CAP_RYO,
  TAX_EXEMPTION_RYO,
  WR_MERC_TIERS,
  WR_PER_SECTOR_PER_DAY,
  WR_POOL_CAP,
} from '../api/_war-economy.ts';
import { PET_BREEDING_DURATION_MS, PET_CHROMATIC_DENOMINATOR } from '../api/pet/_breeding.ts';
import { PET_BREEDING_RULES_VERSION, PET_BREEDING_USES_MAX, PET_BREEDING_USES_MIN } from '../api/pet/_owned-pet.ts';
import { PET_BREEDING_MIN_LEVEL } from '../api/pet/_pet-busy.ts';
import { PET_EGG_CHANCE_PERCENT } from '../shared/pet-incubation.ts';
import { BLOODLINE_FORGE_COSTS } from '../api/bloodlines/_forge.ts';
import { KEY_FORGE_COSTS } from '../api/hollow-gate/_forge-key.ts';
import { PROFILE_RESPEC_COST, PROFILE_TITLE_COST, PROFILE_TITLE_ICON_COST, PROFILE_TITLE_STYLE_COST } from '../shared/profile-settlement.ts';
import { STAT_RESPEC_FATE_COST } from '../api/save/_stat-entitlement.ts';
import { BLACK_MARKET_COST, BLACK_MARKET_CERTIFICATE_COST } from '../api/festival/_black-market.ts';
import { NAMED_FORGE_FATE_SHARD_COST } from '../shared/named-forge-economy.ts';
import { isPurchasableItem } from '../api/shop/_settlement.ts';
import { SCHEMATIC_BUILD_FEE } from '../shared/schematic-recipes.ts';
import { GEAR_CRAFT_RYO, keeperWorkshopCraftRyo, supplyCraftRyo } from '../shared/craft-fees.ts';
import { SUPPLY_CRAFT_RECIPES } from '../shared/crafting-recipes.ts';
import { SECTOR_BUILDINGS } from '../shared/sector-buildings.ts';
import { buildingWorkshopRecipes } from '../shared/sector-building-content.ts';
import { KAGE_DECLARE_RYO_COST } from '../api/village/_kage-challenge.ts';
import { LOGIN_RYO_BASE, LOGIN_RYO_CAP, LOGIN_RYO_PER_LEVEL, STREAK_EARLY_SHARD_DAYS, STREAK_EARLY_SHARD_REWARD, STREAK_SHARD_INTERVAL, STREAK_SHARD_REWARD } from '../api/player/_daily-login.ts';
import { WAR_CRATE_BONE_CHARMS, WAR_CRATE_HONOR, WAR_CRATE_KEY_CHANCE, WAR_CRATE_RYO } from '../api/inventory/_war-crate.ts';
import { DAILY_STAT_POINT_CAP, DAILY_PVP_STAT_CAP, LEGACY_SHARED_STAT_CAP, STAT_BUDGET_SPLIT_DAY } from '../shared/combat-growth-rules.ts';
import { RYO_PER_WR } from '../shared/war-treasury-costs.ts';
import { preparationTreasuryCost } from '../shared/war-preparations.ts';
import { BRED_APEX_TRAIT_CHANCE_PERCENT, SHRINE_DEFS, SHRINE_MAX_OFFERING, SHRINE_MIN_OFFERING, SHRINE_TIERS } from '../shared/shrines.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const clientSource = path.join(repoRoot, 'shinobij.client', 'src');
const tokenFile = path.join(clientSource, 'styles', 'tokens.css');
const outputDir = path.join(repoRoot, 'docs', 'generated');
const checkOnly = process.argv.includes('--check');

const rel = (file) => path.relative(repoRoot, file).replaceAll('\\', '/');
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

async function filesBelow(root, extension) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
    .map((entry) => path.join(entry.parentPath ?? entry.path, entry.name))
    .sort();
}

function tokenCategory(name) {
  if (/^(sj-|slate-|gold-|red-|green-|blue-|cyan-|purple-|village-|rarity-|status-|text|ink$|panel|surface|line$|border|accent|danger$|success$|info$|warning$|paper$)/.test(name)) return 'color';
  if (/^sp-/.test(name)) return 'spacing';
  if (/^r-/.test(name)) return 'radius';
  if (/^(font-|fs-|lh-|fw-)/.test(name)) return 'typography';
  if (/^motion-/.test(name)) return 'motion';
  if (/^shadow-/.test(name)) return 'shadow';
  if (/^z-/.test(name)) return 'z-index';
  if (/^(shell-|dialog-|touch-)/.test(name)) return 'layout';
  return 'other';
}

function tokenType(category, value) {
  if (category === 'color') return 'color';
  if (category === 'typography' && value.includes(',')) return 'fontFamily';
  if (category === 'motion' && /^-?[\d.]+m?s$/.test(value)) return 'duration';
  if (['spacing', 'radius', 'layout', 'typography'].includes(category) && /(?:px|rem|em|vw|vh|%)\b/.test(value) && !value.includes('clamp(')) return 'dimension';
  if (category === 'z-index' || /^-?[\d.]+$/.test(value)) return 'number';
  return 'string';
}

async function designTokenExport() {
  const source = await readFile(tokenFile, 'utf8');
  const tokens = {};
  for (const [index, rawLine] of source.split(/\r?\n/).entries()) {
    const line = rawLine.replace(/\/\*.*?\*\//g, '').trim();
    const match = line.match(/^--([\w-]+)\s*:\s*(.+);$/);
    if (!match) continue;
    const [, name, value] = match;
    const category = tokenCategory(name);
    tokens[name] = {
      '$value': value.trim(),
      '$type': tokenType(category, value.trim()),
      '$extensions': { 'com.shinobix': { cssVariable: `--${name}`, category, source: rel(tokenFile), line: index + 1 } },
    };
  }

  const canonicalBreakpoints = {};
  for (const rawLine of source.split(/\r?\n/)) {
    const match = rawLine.match(/^\s*(xs|sm|md|lg|xl|xxl)\s*=\s*(.+?)\s*$/);
    if (!match) continue;
    const [, name, range] = match;
    const numbers = [...range.matchAll(/\d+/g)].map((item) => Number(item[0]));
    canonicalBreakpoints[name] = {
      description: range,
      ...(range.includes('below') ? { maxExclusivePx: numbers[0] } : {}),
      ...(range.includes('through') ? { minPx: numbers[0], maxPx: numbers[1] } : {}),
      ...(range.includes('above') ? { minPx: numbers[0] } : {}),
      source: rel(tokenFile),
    };
  }

  const observed = new Map();
  for (const file of await filesBelow(clientSource, '.css')) {
    const css = await readFile(file, 'utf8');
    for (const [index, line] of css.split(/\r?\n/).entries()) {
      if (!line.includes('@media')) continue;
      for (const match of line.matchAll(/\((min|max)-(width|height):\s*(\d+)px\)/g)) {
        const key = `${match[1]}-${match[2]}-${match[3]}`;
        const item = observed.get(key) ?? { direction: match[1], axis: match[2], valuePx: Number(match[3]), occurrences: [] };
        item.occurrences.push({ source: rel(file), line: index + 1 });
        observed.set(key, item);
      }
    }
  }

  const grouped = {};
  for (const [name, token] of Object.entries(tokens).sort(([a], [b]) => a.localeCompare(b))) {
    const category = token.$extensions['com.shinobix'].category;
    (grouped[category] ??= {})[name] = token;
  }
  return {
    '$schema': 'https://tr.designtokens.org/format/',
    metadata: {
      generatedBy: 'scripts/export-tooling-handoffs.mjs',
      authority: rel(tokenFile),
      tokenCount: Object.keys(tokens).length,
      note: 'Values preserve CSS var() aliases; resolve aliases inside Figma rather than flattening semantic intent.',
    },
    collections: { 'ShinobiX Core': grouped },
    breakpoints: {
      canonical: canonicalBreakpoints,
      observedQueries: [...observed.values()].sort((a, b) => a.valuePx - b.valuePx || a.axis.localeCompare(b.axis) || a.direction.localeCompare(b.direction)),
    },
  };
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function csv(rows) {
  const columns = ['system', 'id', 'currency', 'amount', 'cadence', 'authority', 'notes'];
  return `${columns.join(',')}\n${rows.map((row) => columns.map((column) => csvCell(row[column])).join(',')).join('\n')}\n`;
}

function economyExport() {
  const faucets = [];
  const sinks = [];
  const incomeForecasts = economyIncomeForecasts();
  const source = (authority) => authority;
  const addFlow = (target, system, id, currency, amount, cadence, authority, notes = '') => target.push({ system, id, currency, amount, cadence, authority, notes });

  for (const mission of COMBAT_MISSIONS) {
    addFlow(faucets, 'combat-mission', mission.key, 'ryo', mission.ryo, 'per claim', source('api/missions/_mission-catalog.ts'));
  }
  for (const mission of FIELD_MISSIONS) {
    const hunt = HUNT_MISSION_IDS.has(mission.id);
    addFlow(faucets, hunt ? 'hunt-mission' : 'field-mission', mission.id, 'ryo', mission.ryoReward, 'per daily claim', source('api/missions/_mission-catalog.ts'));
    addFlow(faucets, hunt ? 'hunt-mission' : 'field-mission', mission.id, 'statPoints', 3, 'per claim, from the shared daily stat-point budget', source('api/missions/_mission-catalog.ts'), 'Before mission bonuses; XP fields are legacy display data.');
    for (const [currency, amount] of Object.entries(mission.currencyRewards ?? {})) {
      addFlow(faucets, hunt ? 'hunt-mission' : 'field-mission', mission.id, currency, amount, 'per daily claim', source('api/missions/_mission-catalog.ts'));
    }
  }
  for (const reward of [ACADEMY_TRIAL, ACADEMY_CHECKLIST]) {
    for (const [currency, amount] of Object.entries(reward).filter(([key, value]) => key !== 'id' && Number(value) > 0)) {
      addFlow(faucets, 'academy', reward.id, currency, amount, 'once per account', source('api/missions/_mission-catalog.ts'));
    }
  }
  addFlow(faucets, 'daily-login', 'level-scaled-ryo', 'ryo', `${LOGIN_RYO_BASE}+${LOGIN_RYO_PER_LEVEL}*level (cap ${LOGIN_RYO_CAP})`, 'daily', source('api/player/_daily-login.ts'));
  addFlow(faucets, 'daily-login', 'streak-shards', 'fateShards', STREAK_SHARD_REWARD, `every ${STREAK_SHARD_INTERVAL} claim days (never resets)`, source('api/player/_daily-login.ts'));
  addFlow(faucets, 'daily-login', 'streak-early-shards', 'fateShards', STREAK_EARLY_SHARD_REWARD, `claim days ${STREAK_EARLY_SHARD_DAYS.join(' and ')} (once per character)`, source('api/player/_daily-login.ts'));
  addFlow(faucets, 'hunt-mission', 'chance-drop', 'fateShards', 1, `${HUNT_FS_CHANCE_DEFAULT * 100}% per hunt or ${FETCH_S_MISSION_ID} claim (L${HUNT_FS_MIN_LEVEL}+; dial HUNT_FS_CHANCE; no cap)`, source('api/missions/_mission-catalog.ts'));
  addFlow(faucets, 'hunt-mission', 'chance-drop', 'auraStones', 1, `${HUNT_AS_CHANCE_DEFAULT * 100}% per hunt claim (L${HUNT_AS_MIN_LEVEL}+; dial HUNT_AS_CHANCE; no cap)`, source('api/missions/_mission-catalog.ts'));
  addFlow(faucets, 'daily-stat-budget', 'shared-cap', 'statPoints', LEGACY_SHARED_STAT_CAP, `event days before ${STAT_BUDGET_SPLIT_DAY} UTC: shared by hunt/field claims, PvE and PvP wins`, source('api/_stat-budget-cutover.ts'), 'Delayed claims retain their original event-day budget and reservation.');
  addFlow(faucets, 'daily-stat-budget', 'pve-mission-cap', 'statPoints', DAILY_STAT_POINT_CAP, `event days from ${STAT_BUDGET_SPLIT_DAY} UTC: shared by hunt/field claims and PvE wins (dial DAILY_STAT_POINT_CAP)`, source('api/_daily-stat-budget.ts'));
  addFlow(faucets, 'daily-stat-budget', 'pvp-cap', 'statPoints', DAILY_PVP_STAT_CAP, `event days from ${STAT_BUDGET_SPLIT_DAY} UTC: separate PvP win budget`, source('api/pvp/_combat-stat-budget.ts'));
  addFlow(faucets, 'war-crate', 'legendary-war-crate', 'ryo', WAR_CRATE_RYO, 'per crate', source('api/inventory/_war-crate.ts'));
  addFlow(faucets, 'war-crate', 'legendary-war-crate', 'honorSeals', WAR_CRATE_HONOR, 'per crate', source('api/inventory/_war-crate.ts'));
  addFlow(faucets, 'war-crate', 'legendary-war-crate', 'boneCharms', WAR_CRATE_BONE_CHARMS, 'per crate', source('api/inventory/_war-crate.ts'));
  addFlow(faucets, 'clan-war', 'shinobi-pvp-challenge-win', 'territoryControlScrolls', CLAN_WAR_PVP_WIN_SCROLLS, 'per finalized win', source('api/clan/war/_war-points.ts'), 'Only shinobi PvP challenge winners; exactly-once server settlement.');
  addFlow(faucets, 'territory', 'controlled-sector-daily', 'warResources', WR_PER_SECTOR_PER_DAY, 'per controlled sector/day', source('api/_war-economy.ts'));
  addFlow(faucets, 'territory', 'controlled-sector-daily', 'honorSeals', SEALS_PER_SECTOR_PER_DAY, 'per controlled sector/day', source('api/_war-economy.ts'));

  for (const item of Object.values(ITEM_CATALOG).filter((item) => Number(item.cost) > 0 && isPurchasableItem(item)).sort((a, b) => a.id.localeCompare(b.id))) {
    const currency = item.rarity === 'legendary' || item.rarity === 'mythic' ? 'fateShards' : 'ryo';
    addFlow(sinks, 'shop', item.id, currency, item.cost, 'per unit', source('api/pvp/_item-catalog.ts'), `${item.rarity} ${item.slot}`);
  }
  for (const [rank, price] of Object.entries(BLOODLINE_FORGE_COSTS)) addFlow(sinks, 'bloodline-forge', rank, price.currency, price.cost, 'per forge', source('api/bloodlines/_forge.ts'));
  for (const [currency, amount] of Object.entries(KEY_FORGE_COSTS)) addFlow(sinks, 'hollow-key-forge', currency, currency, amount, 'per key', source('api/hollow-gate/_forge-key.ts'));
  for (const [id, amount] of Object.entries({ profileRespec: PROFILE_RESPEC_COST, statRespec: STAT_RESPEC_FATE_COST, customTitle: PROFILE_TITLE_COST, titleStyle: PROFILE_TITLE_STYLE_COST, titleIcon: PROFILE_TITLE_ICON_COST })) {
    addFlow(sinks, 'profile', id, 'fateShards', amount, 'per action', source(id === 'statRespec' ? 'api/save/_stat-entitlement.ts' : 'api/profile/_settlement.ts'));
  }
  addFlow(sinks, 'festival', 'black-market-pull', 'ryo', BLACK_MARKET_COST, 'per paid ryo pull only', source('api/festival/_black-market.ts'), 'Gross debit, before the returned ryo faucet; certificate pulls debit the separate half stake below.');
  addFlow(sinks, 'festival', 'black-market-certificate-pull', 'ryo', BLACK_MARKET_CERTIFICATE_COST, 'per certificate pull', source('api/festival/_black-market.ts'), 'A certificate covers half the stake (owner ruling 2026-10-23); gross debit, before the returned ryo faucet.');
  addFlow(faucets, 'festival', 'sunscar-rally', 'ryo', '30%-50% of daily login reward', 'per three-race daily championship', source('api/festival/_rally.ts'), 'Placement scales the payout; practice pays nothing.');
  addFlow(faucets, 'festival', 'sunscar-caravan', 'ryo', '1.05-1.7 times daily login reward', 'per daily delivery', source('api/festival/_caravan.ts'), 'Scaled by cargo preserved and bounded objectives/bonuses. Defeat pays no Ryo.');
  for (const payment of ['paid', 'certificate']) {
    for (const [currency, amount] of Object.entries(incomeForecasts.broker.expectedRewardPerPull)) {
      addFlow(faucets, 'festival', 'black-market-' + payment + '-pull', currency, amount, 'expected per ' + payment + ' redemption', source('api/_black-market-loop.ts'),
        payment === 'paid' ? 'Gross expected payout; subtract the separate paid-pull ryo debit for net flow.' : 'Gross expected payout; subtract the separate certificate-pull ryo debit for net flow, and do not also count this as ryo when the certificate is earned.');
    }
  }
  addFlow(faucets, 'festival', 'rally-first-place-certificates', 'brokerCertificates', incomeForecasts.broker.certificateAwards.rallyFirstPlace, 'per first-place daily championship', source('shared/sunscar/broker-certificates.ts'), 'Conditional certificate award, not immediate ryo; second place earns one.');
  addFlow(faucets, 'festival', 'caravan-success-certificate', 'brokerCertificates', incomeForecasts.broker.certificateAwards.caravanSuccess, 'per successful daily delivery', source('shared/sunscar/broker-certificates.ts'), 'Failure earns none; redemption value is modeled separately.');
  for (const forecast of incomeForecasts.expeditions.filter(row => row.scenario === 'ordinary-safe' || row.scenario === 'tamer-safe')) {
    addFlow(faucets, 'pet-expedition', forecast.route + '-' + forecast.scenario, 'ryo', forecast.secureRyoPerClaim, 'per version-2 secure claim', source('shared/pet-expedition-contract.ts'), 'Code default, safe route, no mastery or trait bonus; use incomeForecasts for conditional advanced scenarios.');
  }
  addFlow(sinks, 'craft', 'named-forge', 'fateShards', NAMED_FORGE_FATE_SHARD_COST, 'per forge', source('shared/named-forge-economy.ts'));
  for (const [rarity, fee] of Object.entries(GEAR_CRAFT_RYO)) addFlow(sinks, 'craft', `gear-${rarity}`, 'ryo', fee, 'per gear craft', source('shared/craft-fees.ts'), 'Charged on top of the recipe materials.');
  for (const [tier, fee] of Object.entries(SCHEMATIC_BUILD_FEE)) addFlow(sinks, 'craft', `schematic-${tier}`, 'ryo', fee, 'per schematic build', source('shared/schematic-recipes.ts'), 'Charged on top of the schematic and its materials.');
  for (const [id, recipe] of Object.entries(SUPPLY_CRAFT_RECIPES)) addFlow(sinks, 'craft', id, 'ryo', supplyCraftRyo(id, ITEM_CATALOG[id]?.cost ?? 0, recipe.count ?? 1), 'per supply craft', source('shared/craft-fees.ts'), 'A quarter of the shop price of one batch, or a fixed fee where the shop does not sell it.');
  const keeperRecipes = [...new Set(SECTOR_BUILDINGS.filter(b => b.services.includes('workshop')).flatMap(b => buildingWorkshopRecipes(b)))].sort();
  for (const id of keeperRecipes) addFlow(sinks, 'keeper-workshop', id, 'ryo', keeperWorkshopCraftRyo(id, ITEM_CATALOG[id]?.cost ?? 0, SUPPLY_CRAFT_RECIPES[id]?.count ?? 1), 'per keeper craft', source('shared/craft-fees.ts'), 'A fifth of the shop price of one batch, or the same fixed fee the Crafter charges.');
  addFlow(sinks, 'kage', 'declare-challenge', 'ryo', KAGE_DECLARE_RYO_COST, 'per challenge', source('api/village/_kage-challenge.ts'));
  addFlow(sinks, 'shrine', 'communal-offering', 'ryo', `${SHRINE_MIN_OFFERING}-${SHRINE_MAX_OFFERING}`, 'per offering', source('shared/shrines.ts'), 'Pure sink; no payout.');
  addFlow(sinks, 'war', 'declare-war', 'warResources', DECLARE_WAR_WR, 'per declaration', source('api/_war-economy.ts'));
  addFlow(sinks, 'war', 'sector-war', 'warResources', SECTOR_WAR_WR, 'per sector war', source('api/_war-economy.ts'));
  for (const merc of WR_MERC_TIERS) addFlow(sinks, 'war-mercenary', merc.id, 'warResources', merc.costWr, 'per hire', source('api/_war-economy.ts'), `level ${merc.level}`);
  for (const merc of WR_MERC_TIERS) addFlow(sinks, 'war-mercenary', merc.id, 'treasuryRyo', merc.costWr * RYO_PER_WR, 'per hire', source('shared/war-treasury-costs.ts'), 'WAR_RYO_PER_WR dial; Kage only');
  for (const tier of [0, 1, 2]) {
    const q = preparationTreasuryCost(tier);
    addFlow(sinks, 'war-preparation', `tier-${tier + 1}`, 'warResources', q.wr, 'per key per war', source('shared/war-preparations.ts'));
    addFlow(sinks, 'war-preparation', `tier-${tier + 1}`, 'treasuryRyo', q.ryo, 'per key per war', source('shared/war-preparations.ts'), 'WAR_RYO_PER_WR dial');
    addFlow(sinks, 'war-preparation', `tier-${tier + 1}`, 'treasuryBoneCharms', q.boneCharms, 'per key per war', source('shared/war-preparations.ts'));
  }

  const shopItems = Object.values(ITEM_CATALOG)
    .filter((item) => Number(item.cost) > 0 && isPurchasableItem(item))
    .map((item) => ({ id: item.id, name: item.name, rarity: item.rarity, slot: item.slot, levelReq: item.levelReq ?? 1, baseCost: item.cost, currency: item.rarity === 'legendary' || item.rarity === 'mythic' ? 'fateShards' : 'ryo' }))
    .sort((a, b) => a.id.localeCompare(b.id));

  return {
    model: {
      schemaVersion: 'shinobix.economy-model.v1',
      generatedBy: 'scripts/export-tooling-handoffs.mjs',
      authority: 'server-authoritative source modules listed on every flow; generated artifacts are read-only handoffs',
      currencies: [...ECON_CURRENCIES, 'warResources', 'territoryControlScrolls', 'statPoints', 'brokerCertificates'],
      dailyCaps: { missions: DAILY_MISSION_LIMIT, huntsBase: DAILY_HUNT_LIMIT },
      faucets,
      sinks,
      shopItems,
      incomeForecasts,
      petBreeding: {
        authority: ['api/pet/_breeding.ts', 'api/pet/_owned-pet.ts', 'api/pet/_pet-busy.ts', 'shared/pet-incubation.ts', 'shared/shrines.ts'],
        rulesVersion: PET_BREEDING_RULES_VERSION,
        minimumParentLevel: PET_BREEDING_MIN_LEVEL,
        durationMs: PET_BREEDING_DURATION_MS,
        eggChancePercent: PET_EGG_CHANCE_PERCENT,
        incubationClock: 'foreground-gameplay',
        eggLocation: 'sanctuary',
        usesPerPet: { min: PET_BREEDING_USES_MIN, max: PET_BREEDING_USES_MAX },
        speciesPercent: { parent1: 45, parent2: 45, sameElementSameTier: 9, randomNonStandard: 1 },
        chromaticPercent: 100 / PET_CHROMATIC_DENOMINATOR,
        apexTraitPercent: BRED_APEX_TRAIT_CHANCE_PERCENT,
      },
      war: {
        poolCap: WR_POOL_CAP,
        structureMaintenance: { base: MAINT_BASE, exponent: MAINT_EXPONENT, formula: 'round(base * level^exponent)' },
        tax: { exemptionRyo: TAX_EXEMPTION_RYO, dailyCapRyo: TAX_DAILY_CAP_RYO, catchupDaysMax: TAX_CATCHUP_DAYS_MAX, burnShare: TAX_BURN_SHARE },
        crate: { ryo: WAR_CRATE_RYO, honorSeals: WAR_CRATE_HONOR, dungeonKeyChance: WAR_CRATE_KEY_CHANCE },
      },
      shrines: { count: SHRINE_DEFS.length, minOfferingRyo: SHRINE_MIN_OFFERING, maxOfferingRyo: SHRINE_MAX_OFFERING, tiers: SHRINE_TIERS },
      notes: [
        'Amounts are base values. Runtime discounts, village upgrades, entitlements, and idempotency gates remain in code.',
        `Legacy XP fields are exported for fidelity. Field/hunt and PvE stat points share a daily budget; PvP separates on ${STAT_BUDGET_SPLIT_DAY} UTC by the original event day.`,
        'Custom/admin content and probabilistic/event rewards are excluded unless represented by a stable server constant; Broker expected values and conditional expedition scenarios are explicitly labeled.',
      ],
    },
    faucets,
    sinks,
  };
}

async function emit(fileName, content) {
  const target = path.join(outputDir, fileName);
  if (checkOnly) {
    const current = await readFile(target, 'utf8').catch(() => null);
    if (current !== content) throw new Error(`${rel(target)} is stale; run npm run export:tooling-handoffs`);
    return;
  }
  await writeFile(target, content, 'utf8');
  console.error(`[handoff] wrote ${rel(target)}`);
}

await mkdir(outputDir, { recursive: true });
const design = await designTokenExport();
const economy = economyExport();
await emit('design-tokens.json', json(design));
await emit('economy-model.json', json(economy.model));
await emit('economy-faucets.csv', csv(economy.faucets));
await emit('economy-sinks.csv', csv(economy.sinks));
if (checkOnly) console.error('[handoff] generated artifacts are current');
