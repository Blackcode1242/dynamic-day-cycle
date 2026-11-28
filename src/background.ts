import OBR, { buildEffect } from "@owlbear-rodeo/sdk";
import type { Item } from "@owlbear-rodeo/sdk";
import { MAP_CONFIG_KEY, hourOfDay, normalizeMapConfig, readClock, tintHex } from "./clock";
import type { ClockState, MapConfig } from "./clock";

const EXTENSION_ID = "com.example.dynamic-day-cycle";
const TAG = EXTENSION_ID + "/map-tint";
const PAD = 50;

type Geo = { x: number; y: number; width: number; height: number };
type WantedEffect = { geo: Geo; config: MapConfig; hex: string };

const TINT_SKSL = "uniform vec3 tint; half4 main(float2 coord) { return half4(tint, 1.0); }";

let clock: ClockState | null = null;
let unsubscribe: Array<() => void> = [];
let timer: number | undefined;
let running = false;
let again = false;

function rgbUniform(hex: string) {
  return {
    name: "tint",
    value: {
      x: parseInt(hex.slice(0, 2), 16) / 255,
      y: parseInt(hex.slice(2, 4), 16) / 255,
      z: parseInt(hex.slice(4, 6), 16) / 255
    }
  };
}

function filterZIndex(priority: ClockState["visualPriority"]) {
  // Mantém o filtro acima dos itens comuns e alterna apenas a posição relativa à Aura.
  return priority === "day-cycle" ? 1000001 : 1000000;
}

async function mapBounds(map: Item): Promise<Geo | null> {
  try {
    const bounds = await OBR.scene.items.getItemBounds([map.id]);
    const geo = {
      x: bounds.min.x - PAD,
      y: bounds.min.y - PAD,
      width: bounds.width + PAD * 2,
      height: bounds.height + PAD * 2
    };
    return geo.width > 0 && geo.height > 0 ? geo : null;
  } catch (error) {
    console.warn("Dynamic Day Cycle: não foi possível obter os limites do mapa", map.id, error);
    return null;
  }
}

async function removeStaleEffects(wanted: Map<string, WantedEffect>) {
  const locals = await OBR.scene.local.getItems((item: Item) => typeof item.metadata[TAG] !== "undefined");
  const current = new Map<string, Item>();
  const stale: string[] = [];
  for (const effect of locals) {
    const mapId = effect.metadata[TAG];
    if (typeof mapId === "string" && wanted.has(mapId) && !current.has(mapId)) {
      current.set(mapId, effect);
    } else {
      stale.push(effect.id);
    }
  }
  if (stale.length) await OBR.scene.local.deleteItems(stale);
  return current;
}

async function apply() {
  if (!clock || !clock.enabled) {
    await OBR.scene.local.getItems((item: Item) => typeof item.metadata[TAG] !== "undefined")
      .then(items => items.length ? OBR.scene.local.deleteItems(items.map(item => item.id)) : undefined);
    return;
  }

  const maps = await OBR.scene.items.getItems((item: Item) => item.layer === "MAP");
  const hour = hourOfDay(clock);
  const wanted = new Map<string, WantedEffect>();

  for (const map of maps) {
    const config = normalizeMapConfig(map.metadata[MAP_CONFIG_KEY], clock);
    if (!config.enabled) continue;
    const hex = tintHex(hour, clock, config);
    if (hex === "ffffff") continue;
    const geo = await mapBounds(map);
    if (geo) wanted.set(map.id, { geo, config, hex });
  }

  const current = await removeStaleEffects(wanted);
  const additions: Item[] = [];
  const updates: Array<{ effect: Item; config: MapConfig; geo: Geo; hex: string }> = [];
  const zIndex = filterZIndex(clock.visualPriority);

  for (const [mapId, target] of wanted) {
    const effect = current.get(mapId);
    const signature = JSON.stringify([target.geo, target.config, target.hex, zIndex]);
    if (!effect) {
      const created = buildEffect()
        .effectType("STANDALONE")
        .width(target.geo.width)
        .height(target.geo.height)
        .position({ x: target.geo.x, y: target.geo.y })
        .layer(target.config.tintLayer)
        .blendMode("MULTIPLY")
        .zIndex(zIndex)
        .disableAutoZIndex(true)
        .locked(true)
        .disableHit(true)
        .uniforms([rgbUniform(target.hex)])
        .sksl(TINT_SKSL)
        .metadata({ [TAG]: mapId, [TAG + "/signature"]: signature })
        .build();
      additions.push(created);
    } else if (effect.metadata[TAG + "/signature"] !== signature) {
      updates.push({ effect, config: target.config, geo: target.geo, hex: target.hex });
    }
  }

  if (additions.length) await OBR.scene.local.addItems(additions);
  if (updates.length) {
    const effectById = new Map(updates.map(update => [update.effect.id, update]));
    await OBR.scene.local.updateItems(updates.map(update => update.effect.id), drafts => {
      for (const draft of drafts) {
        const target = effectById.get(draft.id);
        if (!target) continue;
        const item = draft as any;
        item.width = target.geo.width;
        item.height = target.geo.height;
        item.position = { x: target.geo.x, y: target.geo.y };
        item.layer = target.config.tintLayer;
        item.blendMode = "MULTIPLY";
        item.zIndex = zIndex;
        item.disableAutoZIndex = true;
        item.uniforms = [rgbUniform(target.hex)];
        item.metadata[TAG + "/signature"] = JSON.stringify([target.geo, target.config, target.hex, zIndex]);
      }
    });
  }
}

function queueApply() {
  if (running) { again = true; return; }
  running = true;
  (async () => {
    try {
      do {
        again = false;
        try { await apply(); } catch (error) { console.error("Dynamic Day Cycle: falha ao aplicar filtros", error); }
      } while (again);
    } finally {
      running = false;
    }
  })();
}

function start() {
  stop();
  unsubscribe = [
    OBR.scene.onMetadataChange(meta => { clock = readClock(meta); queueApply(); }),
    OBR.scene.items.onChange(() => queueApply())
  ];
  OBR.scene.getMetadata().then(meta => { clock = readClock(meta); queueApply(); }).catch(queueApply);
  timer = window.setInterval(queueApply, 1000);
}

function stop() {
  for (const remove of unsubscribe) remove();
  unsubscribe = [];
  if (timer !== undefined) { window.clearInterval(timer); timer = undefined; }
  clock = null;
}

OBR.onReady(async () => {
  OBR.scene.onReadyChange(ready => ready ? start() : stop());
  if (await OBR.scene.isReady()) start();
});