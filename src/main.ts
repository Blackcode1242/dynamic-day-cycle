import OBR from "@owlbear-rodeo/sdk";
import type { Item } from "@owlbear-rodeo/sdk";
import "./style.css";
import {
  CLOCK_KEY, MAP_CONFIG_KEY, PHASE_LABELS, SPEEDS, formatHour, gameSeconds, hourOfDay,
  normalizeClock, normalizeMapConfig, parseHour, phaseAt, readClock, tintHex
} from "./clock";
import type { ClockState, MapConfig, TintLayer, VisualPriority } from "./clock";

let clock: ClockState = normalizeClock(null);
let isGM = false;
let sceneReady = false;
let writeTimer: number | undefined;
let mapWriteTimer: number | undefined;
let maps: Item[] = [];
let selectedMapId = "";
let selectedMapConfig: MapConfig | null = null;

function fmtDuration(seconds: number) {
  if (seconds < 90) return String(Math.round(seconds)) + " s";
  if (seconds < 5400) return String(Math.round(seconds / 60)) + " min";
  return (seconds / 3600).toFixed(1).replace(".", ",") + " h";
}

function speedLabel(speed: number) {
  return "×" + String(speed).replace(".", ",") + " (" + fmtDuration(86400 / speed) + "/dia)";
}

function render() {
  const app = document.querySelector<HTMLDivElement>("#app")!;
  app.innerHTML = [
    "<main>",
    "<header><h1>Dynamic <span>Day Cycle</span></h1></header>",
    "<nav class='tabs'>",
    "<button class='tab-btn active' data-tab='tab-clock'>⏱ Relógio</button>",
    "<button class='tab-btn' data-tab='tab-filter'>🎨 Mapas & Filtros</button>",
    "</nav>",
    "<section class='panel'>",
    "<p id='noScene' class='ro' hidden>Abra uma cena para usar o ciclo de dia.</p>",
    "<p id='roMsg' class='ro' hidden>Só o GM pode alterar o relógio. Os jogadores acompanham as mudanças.</p>",
    "<div id='tab-clock' class='tab-content'>",
    "<label class='switch'><input id='enabled' type='checkbox'><span class='track'></span><span class='switch-text'>Ciclo de dia e noite ativo</span></label>",
    "<div class='clockbox'><div><div class='bigtime' id='time'>--:--</div><div class='phase' id='phase'></div></div><div class='swatch' id='swatch' title='Cor do filtro do mapa selecionado'></div></div>",
    "<div class='btnrow'><button id='toggle' class='btn primary' type='button' style='flex:1'>▶ Iniciar</button></div>",
    "<div class='btnrow quicktime'><button id='plus1' class='btn' type='button'>+1h</button><button id='plus8' class='btn' type='button'>+8h</button><button id='toDawn' class='btn' type='button'>Amanhecer</button><button id='toDusk' class='btn' type='button'>Anoitecer</button></div>",
    "<div class='row'><div class='grow'><label for='setTime'>Definir hora</label><input id='setTime' type='time'></div><div class='grow' style='align-content:end'><button id='applyTime' class='btn' type='button' style='width:100%'>Aplicar</button></div></div>",
    "<label for='speed'>Velocidade do tempo</label>",
    "<select id='speed'>" + SPEEDS.map(s => "<option value='" + s + "'>" + speedLabel(s) + "</option>").join("") + "<option value='custom'>Personalizada…</option></select>",
    "<input id='customSpeed' type='number' min='0.01' max='5000' step='0.01' placeholder='Multiplicador' hidden>",
    "<p class='hint small' id='speedInfo'></p>",
    "<div class='row'><div class='grow'><label for='sunrise'>Nascer do sol</label><input id='sunrise' type='time'></div><div class='grow'><label for='sunset'>Pôr do sol</label><input id='sunset' type='time'></div></div>",
    "</div>",
    "<div id='tab-filter' class='tab-content' hidden>",
    "<p class='hint'>Cada mapa tem ativação e aparência próprias. Selecione um mapa para editar suas configurações.</p>",
    "<label for='mapSelect'>Mapa da cena</label><select id='mapSelect'><option value=''>Nenhum mapa encontrado</option></select>",
    "<label class='switch'><input id='mapEnabled' type='checkbox'><span class='track'></span><span class='switch-text'>Aplicar filtro neste mapa</span></label>",
    "<label for='mapBiome'>Perfil de cenário</label>",
    "<select id='mapBiome'><option value='urban'>Neutro</option><option value='desert'>Deserto</option><option value='forest'>Floresta</option><option value='snow'>Neve</option></select>",
    "<label for='mapStrength'>Intensidade do filtro <output id='mapStrengthValue'></output></label>",
    "<input id='mapStrength' type='range' min='0.2' max='1' step='0.05'>",
    "<label for='mapTintLayer'>O filtro cobre</label>",
    "<select id='mapTintLayer'><option value='DRAWING'>Só o mapa (tokens livres)</option><option value='ATTACHMENT'>Mapa e tokens</option></select>",
    "<label for='transitionDuration'>Duração da transição <output id='transitionDurationValue'></output></label>",
    "<input id='transitionDuration' type='range' min='0' max='240' step='5'>",
    "<p class='hint small'>Janela da transição em minutos de jogo. Zero produz uma mudança mais abrupta.</p>",
    "<label for='transitionSmoothness'>Suavidade da transição <output id='transitionSmoothnessValue'></output></label>",
    "<input id='transitionSmoothness' type='range' min='0' max='1' step='0.05'>",
    "<p class='hint small'>Linear em 0; curvas mais suaves conforme o valor se aproxima de 1.</p>",
    "<div class='divider'></div>",
    "<label for='visualPriority'>Prioridade visual em relação à Dynamic Aura</label>",
    "<select id='visualPriority'><option value='aura'>Dynamic Aura acima do filtro</option><option value='day-cycle'>Filtro acima da Dynamic Aura</option></select>",
    "<p class='hint small'>A prioridade usa a ordem dentro da camada do Owlbear. Para comparação direta, use a mesma camada no mapa e na posição da luz do Aura.</p>",
    "<label for='stagger'>Variação das luzes do Aura <output id='staggerValue'></output></label>",
    "<input id='stagger' type='range' min='0' max='90' step='5'>",
    "</div>",
    "</section>",
    "<footer>Dynamic Day Cycle v0.4.0</footer>",
    "</main>"
  ].join("");
}

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

function wire() {
  document.querySelectorAll<HTMLButtonElement>(".tab-btn").forEach(button => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach(item => item.classList.remove("active"));
      document.querySelectorAll(".tab-content").forEach(item => (item as HTMLElement).hidden = true);
      button.classList.add("active");
      const target = button.getAttribute("data-tab");
      if (target) $("#" + target).hidden = false;
    });
  });

  const enabledEl = $<HTMLInputElement>("#enabled");
  const timeEl = $<HTMLElement>("#time");
  const phaseEl = $<HTMLElement>("#phase");
  const swatchEl = $<HTMLElement>("#swatch");
  const toggleEl = $<HTMLButtonElement>("#toggle");
  const setTimeEl = $<HTMLInputElement>("#setTime");
  const applyTimeEl = $<HTMLButtonElement>("#applyTime");
  const speedEl = $<HTMLSelectElement>("#speed");
  const customEl = $<HTMLInputElement>("#customSpeed");
  const infoEl = $<HTMLElement>("#speedInfo");
  const sunriseEl = $<HTMLInputElement>("#sunrise");
  const sunsetEl = $<HTMLInputElement>("#sunset");
  const staggerEl = $<HTMLInputElement>("#stagger");
  const staggerValue = $<HTMLOutputElement>("#staggerValue");
  const mapSelect = $<HTMLSelectElement>("#mapSelect");
  const mapEnabled = $<HTMLInputElement>("#mapEnabled");
  const mapBiome = $<HTMLSelectElement>("#mapBiome");
  const mapStrength = $<HTMLInputElement>("#mapStrength");
  const mapStrengthValue = $<HTMLOutputElement>("#mapStrengthValue");
  const mapTintLayer = $<HTMLSelectElement>("#mapTintLayer");
  const transitionDuration = $<HTMLInputElement>("#transitionDuration");
  const transitionDurationValue = $<HTMLOutputElement>("#transitionDurationValue");
  const transitionSmoothness = $<HTMLInputElement>("#transitionSmoothness");
  const transitionSmoothnessValue = $<HTMLOutputElement>("#transitionSmoothnessValue");
  const visualPriority = $<HTMLSelectElement>("#visualPriority");
  const roMsg = $<HTMLElement>("#roMsg");
  const noScene = $<HTMLElement>("#noScene");

  async function commit(changes: Partial<ClockState>) {
    if (!isGM || !sceneReady) return;
    const now = Date.now();
    const next = normalizeClock({ ...clock, anchorGame: gameSeconds(clock, now), anchorReal: now, ...changes });
    clock = next;
    try { await OBR.scene.setMetadata({ [CLOCK_KEY]: next }); }
    catch (error) { console.error("Dynamic Day Cycle: falha ao salvar o relógio", error); }
    refreshControls();
  }

  function commitSoon(changes: Partial<ClockState>) {
    window.clearTimeout(writeTimer);
    writeTimer = window.setTimeout(() => { void commit(changes); }, 200);
  }

  async function refreshSelectedMap() {
    const map = maps.find(item => item.id === selectedMapId);
    if (!map) {
      selectedMapConfig = null;
      mapEnabled.checked = false;
      mapSelect.disabled = !isGM || !sceneReady || maps.length === 0;
      for (const element of [mapEnabled, mapBiome, mapStrength, mapTintLayer, transitionDuration, transitionSmoothness]) element.disabled = true;
      mapStrengthValue.value = "";
      transitionDurationValue.value = "";
      transitionSmoothnessValue.value = "";
      return;
    }
    selectedMapConfig = normalizeMapConfig(map.metadata[MAP_CONFIG_KEY], clock);
    mapEnabled.checked = selectedMapConfig.enabled;
    mapBiome.value = selectedMapConfig.biome;
    mapStrength.value = String(selectedMapConfig.strength);
    mapStrengthValue.value = Math.round(selectedMapConfig.strength * 100) + "%";
    mapTintLayer.value = selectedMapConfig.tintLayer;
    transitionDuration.value = String(selectedMapConfig.transitionDuration);
    transitionDurationValue.value = selectedMapConfig.transitionDuration + " min";
    transitionSmoothness.value = String(selectedMapConfig.transitionSmoothness);
    transitionSmoothnessValue.value = Math.round(selectedMapConfig.transitionSmoothness * 100) + "%";
    const disabled = !isGM || !sceneReady;
    for (const element of [mapEnabled, mapBiome, mapStrength, mapTintLayer, transitionDuration, transitionSmoothness]) element.disabled = disabled;
    mapSelect.disabled = disabled;
  }

  async function refreshMaps() {
    if (!sceneReady) {
      maps = [];
      selectedMapId = "";
      mapSelect.innerHTML = "<option value=''>Abra uma cena</option>";
      await refreshSelectedMap();
      return;
    }
    try {
      maps = await OBR.scene.items.getItems((item: Item) => item.layer === "MAP");
      const previous = selectedMapId || mapSelect.value;
      mapSelect.replaceChildren();
      if (maps.length) {
        maps.forEach((item, index) => {
          const option = document.createElement("option");
          option.value = item.id;
          option.textContent = String(item.name || "Mapa sem nome") + " (" + (index + 1) + ")";
          mapSelect.append(option);
        });
      } else {
        const option = document.createElement("option");
        option.value = "";
        option.textContent = "Nenhum mapa encontrado";
        mapSelect.append(option);
      }
      selectedMapId = maps.some(item => item.id === previous) ? previous : (maps[0]?.id ?? "");
      mapSelect.value = selectedMapId;
      await refreshSelectedMap();
    } catch (error) {
      console.error("Dynamic Day Cycle: falha ao listar mapas", error);
    }
  }

  async function commitMap(changes: Partial<MapConfig>, targetMapId = selectedMapId) {
    if (!isGM || !sceneReady || !targetMapId) return;
    const mapId = targetMapId;
    try {
      await OBR.scene.items.updateItems([mapId], drafts => {
        for (const draft of drafts) {
          const current = normalizeMapConfig(draft.metadata[MAP_CONFIG_KEY], clock);
          draft.metadata[MAP_CONFIG_KEY] = { ...current, ...changes };
        }
      });
      const fresh = await OBR.scene.items.getItems([mapId]);
      const index = maps.findIndex(item => item.id === mapId);
      if (index >= 0 && fresh[0]) maps[index] = fresh[0];
      await refreshSelectedMap();
    } catch (error) {
      console.error("Dynamic Day Cycle: falha ao salvar configuração do mapa", error);
    }
  }

  function commitMapSoon(changes: Partial<MapConfig>) {
    const mapId = selectedMapId;
    window.clearTimeout(mapWriteTimer);
    mapWriteTimer = window.setTimeout(() => { void commitMap(changes, mapId); }, 180);
  }

  function refreshControls() {
    const known = SPEEDS.includes(clock.speed);
    speedEl.value = known ? String(clock.speed) : "custom";
    customEl.hidden = known;
    if (!known) customEl.value = String(clock.speed);
    infoEl.textContent = "1h de jogo = " + fmtDuration(3600 / clock.speed) + " reais.";
    enabledEl.checked = clock.enabled;
    staggerEl.value = String(clock.stagger);
    staggerValue.value = "±" + clock.stagger + " min";
    visualPriority.value = clock.visualPriority;
    if (document.activeElement !== sunriseEl) sunriseEl.value = formatHour(clock.sunrise);
    if (document.activeElement !== sunsetEl) sunsetEl.value = formatHour(clock.sunset);
    toggleEl.textContent = clock.running ? "⏸ Pausar" : "▶ Iniciar";
    const lock = !isGM || !sceneReady;
    for (const element of document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>("input, select, button")) {
      if (element !== enabledEl && !element.classList.contains("tab-btn")) element.disabled = lock;
    }
    roMsg.hidden = isGM || !sceneReady;
    noScene.hidden = sceneReady;
    void refreshSelectedMap();
  }

  function tick() {
    const hour = hourOfDay(clock);
    timeEl.textContent = formatHour(hour);
    phaseEl.textContent = clock.enabled ? PHASE_LABELS[phaseAt(hour, clock)] : "Ciclo desligado";
    swatchEl.style.background = selectedMapConfig?.enabled
      ? "#" + tintHex(hour, clock, selectedMapConfig)
      : "#ffffff";
    if (document.activeElement !== setTimeEl && !setTimeEl.value) setTimeEl.value = formatHour(hour);
  }

  enabledEl.addEventListener("change", () => { void commit({ enabled: enabledEl.checked }); });
  toggleEl.addEventListener("click", () => { void commit({ running: !clock.running, enabled: true }); });
  const advance = (seconds: number) => { void commit({ anchorGame: gameSeconds(clock) + seconds, enabled: true }); };
  $("#plus1").addEventListener("click", () => advance(3600));
  $("#plus8").addEventListener("click", () => advance(8 * 3600));
  $("#toDawn").addEventListener("click", () => {
    const now = gameSeconds(clock), day = Math.floor(now / 86400);
    const target = day * 86400 + clock.sunrise * 3600;
    advance(target > now ? target - now : target + 86400 - now);
  });
  $("#toDusk").addEventListener("click", () => {
    const now = gameSeconds(clock), day = Math.floor(now / 86400);
    const target = day * 86400 + (clock.sunset + 1) * 3600;
    advance(target > now ? target - now : target + 86400 - now);
  });
  applyTimeEl.addEventListener("click", () => {
    const hour = parseHour(setTimeEl.value);
    if (hour !== null) void commit({ anchorGame: Math.floor(gameSeconds(clock) / 86400) * 86400 + hour * 3600 });
  });
  speedEl.addEventListener("change", () => {
    if (speedEl.value === "custom") { customEl.hidden = false; customEl.focus(); return; }
    void commit({ speed: Number(speedEl.value) });
  });
  customEl.addEventListener("change", () => {
    const value = Number(customEl.value);
    if (value > 0) void commit({ speed: value });
  });
  sunriseEl.addEventListener("change", () => {
    const hour = parseHour(sunriseEl.value);
    if (hour !== null) void commit({ sunrise: hour });
  });
  sunsetEl.addEventListener("change", () => {
    const hour = parseHour(sunsetEl.value);
    if (hour !== null) void commit({ sunset: hour });
  });
  staggerEl.addEventListener("input", () => {
    staggerValue.value = "±" + staggerEl.value + " min";
    commitSoon({ stagger: Number(staggerEl.value) });
  });
  visualPriority.addEventListener("change", () => { void commit({ visualPriority: visualPriority.value as VisualPriority }); });

  mapSelect.addEventListener("change", () => {
    selectedMapId = mapSelect.value;
    void refreshSelectedMap();
  });
  mapEnabled.addEventListener("change", () => { void commitMap({ enabled: mapEnabled.checked }); });
  mapBiome.addEventListener("change", () => { void commitMap({ biome: mapBiome.value as MapConfig["biome"] }); });
  mapStrength.addEventListener("input", () => {
    mapStrengthValue.value = Math.round(Number(mapStrength.value) * 100) + "%";
    commitMapSoon({ strength: Number(mapStrength.value) });
  });
  mapTintLayer.addEventListener("change", () => { void commitMap({ tintLayer: mapTintLayer.value as TintLayer }); });
  transitionDuration.addEventListener("input", () => {
    transitionDurationValue.value = transitionDuration.value + " min";
    commitMapSoon({ transitionDuration: Number(transitionDuration.value) });
  });
  transitionSmoothness.addEventListener("input", () => {
    transitionSmoothnessValue.value = Math.round(Number(transitionSmoothness.value) * 100) + "%";
    commitMapSoon({ transitionSmoothness: Number(transitionSmoothness.value) });
  });

  OBR.scene.onMetadataChange(meta => {
    clock = readClock(meta) ?? normalizeClock(null);
    refreshControls();
  });
  OBR.scene.onReadyChange(async ready => {
    sceneReady = ready;
    if (ready) clock = readClock(await OBR.scene.getMetadata()) ?? normalizeClock(null);
    await refreshMaps();
    refreshControls();
  });
  OBR.scene.items.onChange(items => {
    if (items.some(item => item.layer === "MAP")) void refreshMaps();
  });
  OBR.player.onChange(player => {
    isGM = player.role === "GM";
    refreshControls();
  });

  refreshControls();
  void refreshMaps();
  tick();
  window.setInterval(tick, 500);
}

OBR.onReady(async () => {
  render();
  isGM = (await OBR.player.getRole()) === "GM";
  sceneReady = await OBR.scene.isReady();
  if (sceneReady) clock = readClock(await OBR.scene.getMetadata()) ?? normalizeClock(null);
  wire();
});