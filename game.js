const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const WORLD = { w: 1920, h: 1080 };
const keys = new Set();
const player = { x: 270, y: 540, r: 24, angle: 0, trail: [] };
let echoes = [];
let currentRecording = [];
let attempt = 1;
let remaining = 30;
let attemptSeed = 1;
let lastTime = performance.now();
let running = false;
let paused = false;
let buttonHeld = false;
let doorOpen = false;
let treasureTaken = false;
let missionState = 0;
let lured = false;
let particles = [];
let audioCtx = null;
let volume = 0.7;
let recordAccumulator = 0;
let mouseTarget = null;
let level = 1;
let wins = 0;
let failures = 0;
let won = false;
let ambientGain = null;
let ambientOsc = null;
let musicGain = null;
let musicTimer = null;
let musicStep = 0;
let walls = [];
let theme = "neon";
let joystickX = 0;
let joystickY = 0;
let graphicsStyle = localStorage.getItem("echoGraphicsStyle") === "ps2" ? "ps2" : "original";
let playerName = localStorage.getItem("echoPlayerName") || "Player";
let playerAvatar = localStorage.getItem("echoPlayerAvatar") || "initial";
let playerAvatarImage = localStorage.getItem("echoPlayerAvatarImage") || "";
let drones = [];
let customMap = null;
let editingMap = null;
let mapDrag = null;
let selectedMapTarget = null;

const themes = [
  { name:"neon", top:"#171a3d", mid:"#10122b", bottom:"#080916", accent:"#70efff", lava:false },
  { name:"lava", top:"#4a171d", mid:"#28101b", bottom:"#120a14", accent:"#ff7a58", lava:true },
  { name:"ice", top:"#18374b", mid:"#10283a", bottom:"#091522", accent:"#86e7ff", lava:false },
  { name:"toxic", top:"#1f3b2c", mid:"#12251d", bottom:"#09130e", accent:"#8cff78", lava:false },
  { name:"void", top:"#34205b", mid:"#1d1638", bottom:"#090718", accent:"#c18cff", lava:false }
];

const progress = JSON.parse(localStorage.getItem("echoProgress") || '{"wins":0,"bestAttempts":0,"failures":0}');
wins = progress.wins || 0;
failures = progress.failures || 0;
const traps = [
  { x:760,y:300,baseX:760,baseY:300,motion:0,r:24,phase:0 },
  { x:1160,y:780,baseX:1160,baseY:780,motion:1,r:24,phase:1.7 }
];

const guard = { x: 1030, y: 540, r: 27, angle: 0, baseX: 1030, baseY: 540, phase: 0 };
const button = { x: 510, y: 540, r: 42 };
const treasure = { x: 1620, y: 540, r: 38 };
const door = { x: 1375, y: 350, w: 46, h: 380 };

function boundedNumber(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
}

function validateMap(raw) {
  if (!raw || typeof raw !== "object") return null;
  const point = value => value && typeof value === "object" ? {
    x: boundedNumber(value.x, 120, 1800, 500),
    y: boundedNumber(value.y, 150, 930, 500)
  } : null;
  const start = point(raw.start);
  const mapButton = point(raw.button);
  const mapGuard = point(raw.guard);
  const mapTreasure = point(raw.treasure);
  if (!start || !mapButton || !mapGuard || !mapTreasure || !raw.door) return null;
  const mapDoor = {
    x: boundedNumber(raw.door.x, 300, 1770, 1300),
    y: boundedNumber(raw.door.y, 150, 750, 350),
    w: boundedNumber(raw.door.w, 24, 100, 46),
    h: boundedNumber(raw.door.h, 180, 700, 380)
  };
  const supportedShapes = new Set(["rect","rounded","square","triangle","circle","hex"]);
  const mapWalls = Array.isArray(raw.walls) ? raw.walls.slice(0,60).map(wall => {
    if (!wall || typeof wall !== "object") return null;
    const shape = supportedShapes.has(wall.shape) ? wall.shape : "rect";
    return {
      x: boundedNumber(wall.x, 110, 1780, 600),
      y: boundedNumber(wall.y, 140, 930, 500),
      w: boundedNumber(wall.w, 34, 400, 150),
      h: boundedNumber(wall.h, 24, 300, 34),
      r: boundedNumber(wall.r, 30, 150, 60),
      shape
    };
  }).filter(Boolean) : [];
  const mapTraps = Array.isArray(raw.traps) ? raw.traps.slice(0,30).map(trap => {
    const position = point(trap);
    return position ? { ...position, r: boundedNumber(trap.r, 12, 40, 24) } : null;
  }).filter(Boolean) : [];
  return {
    name: String(raw.name || "Shared map").trim().slice(0,28) || "Shared map",
    start,
    button: mapButton,
    guard: mapGuard,
    treasure: mapTreasure,
    door: mapDoor,
    walls: mapWalls,
    traps: mapTraps
  };
}

function decodeSharedMap() {
  const token = new URLSearchParams(location.search).get("map");
  if (!token) return null;
  try {
    const base64 = token.replace(/-/g,"+").replace(/_/g,"/");
    const decoded = decodeURIComponent(escape(atob(base64)));
    const map = validateMap(JSON.parse(decoded));
    if (!map) throw new Error("Invalid map data");
    return map;
  } catch (error) {
    setTimeout(() => setToast("This shared map link is invalid"), 0);
    return null;
  }
}

function resize() {
  const dpr = qualityDpr();
  const width = Math.max(1, window.visualViewport?.width || innerWidth);
  const height = Math.max(1, window.visualViewport?.height || innerHeight);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(canvas.width / WORLD.w, 0, 0, canvas.height / WORLD.h, 0, 0);
  ctx.imageSmoothingEnabled = graphicsStyle !== "ps2";
}

function qualityDpr() {
  const mode = document.getElementById("quality")?.value || "medium";
  let ratio;
  if (mode === "low") ratio = 1;
  else if (mode === "high") ratio = Math.min(devicePixelRatio * 1.5, 3);
  else ratio = Math.min(devicePixelRatio, 2);
  return graphicsStyle === "ps2" ? Math.min(ratio * 0.45, 0.58) : ratio;
}

function currentQuality() {
  return document.getElementById("quality")?.value || "medium";
}

function qualityFactor() {
  const mode = currentQuality();
  if (mode === "low") return 0;
  if (mode === "high") return 1;
  return 0.55;
}

window.addEventListener("resize", resize);
window.visualViewport?.addEventListener("resize", resize);
window.visualViewport?.addEventListener("scroll", resize);
resize();

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

function initAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === "suspended") audioCtx.resume();
}

function tone(freq, duration = 0.12, type = "sine") {
  if (!audioCtx || volume <= 0) return;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(volume * 0.08, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

async function requestLandscape() {
  if (screen.orientation?.lock) {
    try { await screen.orientation.lock('landscape'); } catch (_) {} 
  }
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
    try { await document.documentElement.requestFullscreen(); } catch (_) {} 
  }
}

function startAmbient() {
  if (!audioCtx || ambientOsc) return;
  ambientOsc = audioCtx.createOscillator();
  ambientGain = audioCtx.createGain();
  ambientOsc.type = "sine";
  ambientOsc.frequency.value = 55;
  ambientGain.gain.value = volume * 0.018;
  ambientOsc.connect(ambientGain).connect(audioCtx.destination);
  ambientOsc.start();
}

function startMusic() {
  if (!audioCtx || musicTimer) return;
  musicGain = audioCtx.createGain();
  musicGain.gain.value = volume * 0.07;
  musicGain.connect(audioCtx.destination);

  const notes = [220, 246.94, 261.63, 293.66, 329.63, 293.66, 261.63, 246.94,
                 220, 261.63, 329.63, 392, 329.63, 293.66, 246.94, 261.63];
  const bassNotes = [55, 55, 65.41, 65.41, 73.42, 73.42, 49, 49];

  function playMusicStep() {
    if (!audioCtx || !running || paused || won) return;
    const now = audioCtx.currentTime;
    const stepIndex = musicStep % 16;

    const lead = audioCtx.createOscillator();
    const leadGain = audioCtx.createGain();
    lead.type = "triangle";
    lead.frequency.setValueAtTime(notes[stepIndex], now);
    leadGain.gain.setValueAtTime(volume * 0.024, now);
    leadGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    lead.connect(leadGain).connect(musicGain);
    lead.start(now);
    lead.stop(now + 0.30);

    if (musicStep % 4 === 0) {
      const bass = audioCtx.createOscillator();
      const bassGain = audioCtx.createGain();
      bass.type = "square";
      bass.frequency.setValueAtTime(bassNotes[Math.floor(musicStep / 4) % bassNotes.length], now);
      bassGain.gain.setValueAtTime(volume * 0.018, now);
      bassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      bass.connect(bassGain).connect(musicGain);
      bass.start(now);
      bass.stop(now + 0.36);
    }

    if (musicStep % 2 === 0) {
      const kick = audioCtx.createOscillator();
      const kickGain = audioCtx.createGain();
      kick.type = "sine";
      kick.frequency.setValueAtTime(120, now);
      kick.frequency.exponentialRampToValueAtTime(42, now + 0.09);
      kickGain.gain.setValueAtTime(volume * 0.09, now);
      kickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      kick.connect(kickGain).connect(musicGain);
      kick.start(now);
      kick.stop(now + 0.12);
    }

    if (musicStep % 4 === 2) {
      const noiseBuffer = audioCtx.createBuffer(1, audioCtx.sampleRate * 0.05, audioCtx.sampleRate);
      const noiseData = noiseBuffer.getChannelData(0);
      for (let i = 0; i < noiseData.length; i++) noiseData[i] = Math.random() * 2 - 1;
      const noise = audioCtx.createBufferSource();
      const noiseGain = audioCtx.createGain();
      noise.buffer = noiseBuffer;
      noiseGain.gain.setValueAtTime(volume * 0.018, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      noise.connect(noiseGain).connect(musicGain);
      noise.start(now);
    }

    musicStep++;
  }

  playMusicStep();
  musicTimer = window.setInterval(playMusicStep, 190);
}

function setupLevelLayout() {
  if (customMap) {
    theme = "neon";
    button.x = customMap.button.x; button.y = customMap.button.y;
    door.x = customMap.door.x; door.y = customMap.door.y; door.w = customMap.door.w; door.h = customMap.door.h;
    treasure.x = customMap.treasure.x; treasure.y = customMap.treasure.y;
    guard.baseX = customMap.guard.x; guard.baseY = customMap.guard.y;
    guard.x = guard.baseX; guard.y = guard.baseY;
    player.x = customMap.start.x; player.y = customMap.start.y;
    buttonHeld = false; doorOpen = false; treasureTaken = false; lured = false;
    walls = customMap.walls.map(wall => ({ ...wall }));
    traps.splice(0, traps.length, ...customMap.traps.map((trap, index) => ({
      x: trap.x, y: trap.y, baseX: trap.x, baseY: trap.y,
      motion: 0, r: trap.r, phase: index * 1.25, amp: 0
    })));
    drones = [];
    updateProgressLabels();
    updateMissionCard();
    return;
  }

  theme = themes[(level - 1) % themes.length].name;
  const layouts = [
    { button:[510,540], door:[1375,350,46,380], treasure:[1620,540], guard:[1030,540] },
    { button:[430,760], door:[1280,240,46,520], treasure:[1710,330], guard:[980,720] },
    { button:[720,300], door:[1490,210,46,600], treasure:[1680,820], guard:[1160,430] },
    { button:[360,330], door:[1320,390,46,300], treasure:[1740,540], guard:[900,760] },
    { button:[610,820], door:[1440,180,46,660], treasure:[1740,250], guard:[1120,600] },
    { button:[820,780], door:[1220,180,46,660], treasure:[1680,800], guard:[1040,320] },
    { button:[310,820], door:[1520,300,46,440], treasure:[1780,820], guard:[1260,820] },
    { button:[780,220], door:[1360,500,46,330], treasure:[1710,350], guard:[1080,760] },
    { button:[520,650], door:[1280,280,46,510], treasure:[1660,180], guard:[980,260] },
    { button:[300,260], door:[1460,180,46,700], treasure:[1780,540], guard:[1120,540] },
    { button:[410,220], door:[1180,320,46,460], treasure:[1760,220], guard:[930,700] },
    { button:[680,880], door:[1560,220,46,620], treasure:[1750,720], guard:[1250,240] },
    { button:[920,520], door:[1420,180,46,700], treasure:[1790,300], guard:[660,820] },
    { button:[330,440], door:[1080,180,46,680], treasure:[1740,880], guard:[1320,480] },
    { button:[760,740], door:[1480,360,46,460], treasure:[1760,180], guard:[1160,760] },
    { button:[530,280], door:[1340,220,46,600], treasure:[1720,760], guard:[1020,840] },
    { button:[860,840], door:[1240,500,46,330], treasure:[1680,220], guard:[720,520] },
    { button:[390,780], door:[1510,420,46,380], treasure:[1780,780], guard:[1180,300] },
    { button:[640,170], door:[1380,170,46,720], treasure:[1780,900], guard:[990,480] },
    { button:[470,530], door:[1160,260,46,520], treasure:[1740,460], guard:[820,780] },
    { button:[900,260], door:[1450,640,46,230], treasure:[1720,620], guard:[1200,240] },
    { button:[300,620], door:[1320,180,46,700], treasure:[1760,260], guard:[1060,520] },
    { button:[720,520], door:[1580,260,46,540], treasure:[1760,840], guard:[1280,740] },
    { button:[560,850], door:[1220,180,46,720], treasure:[1680,180], guard:[920,260] },
    { button:[840,740], door:[1400,280,46,520], treasure:[1780,500], guard:[1120,860] },
    { button:[330,180], door:[1500,200,46,650], treasure:[1740,820], guard:[1260,420] },
    { button:[680,620], door:[1280,600,46,280], treasure:[1760,180], guard:[980,330] },
    { button:[930,820], door:[1540,180,46,660], treasure:[1780,260], guard:[1180,500] },
    { button:[480,300], door:[1120,420,46,420], treasure:[1680,700], guard:[820,880] },
    { button:[760,360], door:[1460,220,46,620], treasure:[1780,760], guard:[1080,200] },
    { button:[360,860], door:[1340,300,46,520], treasure:[1720,360], guard:[1020,660] },
    { button:[820,180], door:[1580,380,46,420], treasure:[1760,880], guard:[1240,780] },
    { button:[520,720], door:[1200,220,46,620], treasure:[1680,320], guard:[900,180] }
  ];
  const layout = layouts[(level - 1) % layouts.length];
  button.x = layout.button[0]; button.y = layout.button[1];
  door.x = layout.door[0]; door.y = layout.door[1]; door.w = layout.door[2]; door.h = layout.door[3];
  treasure.x = layout.treasure[0]; treasure.y = layout.treasure[1];
  guard.baseX = layout.guard[0]; guard.baseY = layout.guard[1];
  guard.x = guard.baseX; guard.y = guard.baseY;
  player.x = 270; player.y = 540;
  buttonHeld = false; doorOpen = false; treasureTaken = false; lured = false;

  const wallLayouts = [
    [{x:820,y:360,shape:"circle",r:80},{x:1180,y:760,shape:"triangle",w:150,h:130},{x:620,y:720,w:180,h:34,shape:"rounded"}],
    [{x:820,y:180,w:35,h:260,shape:"square"},{x:820,y:700,w:35,h:220,shape:"rounded"},{x:1450,y:730,shape:"circle",r:70},{x:650,y:420,shape:"triangle",w:160,h:150}],
    [{x:620,y:390,w:260,h:34,shape:"rounded"},{x:1100,y:650,w:34,h:250,shape:"square"},{x:1450,y:250,shape:"hex",r:95},{x:760,y:820,shape:"triangle",w:180,h:150}],
    [{x:500,y:240,w:34,h:300,shape:"square"},{x:1050,y:180,w:290,h:34,shape:"rounded"},{x:1180,y:700,shape:"triangle",w:180,h:150},{x:720,y:820,shape:"circle",r:60}],
    [{x:390,y:700,w:280,h:34,shape:"rounded"},{x:760,y:300,w:34,h:300,shape:"square"},{x:1080,y:780,w:300,h:34,shape:"rect"},{x:1450,y:520,shape:"hex",r:110},{x:620,y:220,shape:"triangle",w:160,h:130}],
    [{x:470,y:500,w:300,h:34,shape:"rect"},{x:1020,y:180,w:34,h:360,shape:"rect"},{x:1420,y:640,shape:"circle",r:90},{x:760,y:820,shape:"hex",r:70}],
    [{x:500,y:300,w:34,h:300,shape:"rect"},{x:760,y:700,w:420,h:34,shape:"rect"},{x:1180,y:260,shape:"triangle",w:170,h:150},{x:1540,y:520,shape:"circle",r:75}],
    [{x:620,y:260,w:300,h:34,shape:"rect"},{x:620,y:520,w:34,h:310,shape:"rect"},{x:1180,y:400,shape:"hex",r:90},{x:1510,y:760,w:240,h:34,shape:"rect"}],
    [{x:720,y:170,w:34,h:300,shape:"rect"},{x:720,y:720,w:300,h:34,shape:"rect"},{x:1120,y:520,shape:"circle",r:90},{x:1450,y:300,shape:"triangle",w:170,h:150}],
    [{x:520,y:420,w:300,h:34,shape:"rect"},{x:880,y:180,w:34,h:280,shape:"rect"},{x:1280,y:700,w:34,h:220,shape:"rect"},{x:1580,y:380,shape:"hex",r:100},{x:1040,y:840,shape:"circle",r:65}],
    [{x:560,y:180,w:34,h:260,shape:"rect"},{x:760,y:620,w:280,h:34,shape:"rect"},{x:1320,y:280,shape:"circle",r:85}],
    [{x:430,y:620,w:360,h:34,shape:"rect"},{x:980,y:220,w:34,h:330,shape:"rect"},{x:1460,y:720,shape:"hex",r:95}],
    [{x:680,y:280,w:260,h:34,shape:"rect"},{x:1080,y:700,w:34,h:180,shape:"rect"},{x:1500,y:420,shape:"triangle",w:180,h:140}],
    [{x:400,y:360,w:34,h:300,shape:"rect"},{x:760,y:820,w:340,h:34,shape:"rect"},{x:1260,y:380,shape:"circle",r:100}],
    [{x:520,y:700,w:300,h:34,shape:"rect"},{x:920,y:320,w:34,h:260,shape:"rect"},{x:1360,y:800,shape:"hex",r:75}],
    [{x:620,y:180,w:34,h:220,shape:"rect"},{x:820,y:520,w:300,h:34,shape:"rect"},{x:1450,y:300,shape:"circle",r:80}],
    [{x:380,y:520,w:260,h:34,shape:"rect"},{x:900,y:180,w:34,h:320,shape:"rect"},{x:1120,y:760,shape:"triangle",w:180,h:150}],
    [{x:700,y:300,w:34,h:300,shape:"rect"},{x:1120,y:650,w:300,h:34,shape:"rect"},{x:1520,y:380,shape:"hex",r:85}],
    [{x:460,y:220,w:300,h:34,shape:"rect"},{x:880,y:700,w:34,h:220,shape:"rect"},{x:1280,y:420,shape:"circle",r:90}],
    [{x:560,y:520,w:34,h:340,shape:"rect"},{x:860,y:300,w:260,h:34,shape:"rect"},{x:1450,y:720,shape:"triangle",w:180,h:140}],
    [{x:420,y:780,w:300,h:34,shape:"rect"},{x:780,y:240,w:34,h:260,shape:"rect"},{x:1180,y:560,shape:"hex",r:100}],
    [{x:620,y:380,w:280,h:34,shape:"rect"},{x:1020,y:180,w:34,h:300,shape:"rect"},{x:1480,y:820,shape:"circle",r:70}],
    [{x:390,y:260,w:34,h:360,shape:"rect"},{x:760,y:760,w:340,h:34,shape:"rect"},{x:1180,y:320,shape:"triangle",w:170,h:150}],
    [{x:540,y:600,w:300,h:34,shape:"rect"},{x:940,y:300,w:34,h:260,shape:"rect"},{x:1320,y:720,shape:"hex",r:95}],
    [{x:680,y:180,w:34,h:300,shape:"rect"},{x:1080,y:520,w:300,h:34,shape:"rect"},{x:1500,y:260,shape:"circle",r:85}],
    [{x:460,y:420,w:280,h:34,shape:"rect"},{x:820,y:720,w:34,h:200,shape:"rect"},{x:1260,y:300,shape:"triangle",w:180,h:140}],
    [{x:600,y:700,w:34,h:220,shape:"rect"},{x:920,y:260,w:300,h:34,shape:"rect"},{x:1420,y:520,shape:"hex",r:90}],
    [{x:380,y:300,w:300,h:34,shape:"rect"},{x:780,y:500,w:34,h:340,shape:"rect"},{x:1180,y:780,shape:"circle",r:80}],
    [{x:560,y:180,w:34,h:280,shape:"rect"},{x:900,y:620,w:320,h:34,shape:"rect"},{x:1480,y:360,shape:"triangle",w:170,h:150}],
    [{x:430,y:740,w:280,h:34,shape:"rect"},{x:960,y:220,w:34,h:300,shape:"rect"},{x:1320,y:620,shape:"hex",r:100}],
    [{x:650,y:420,w:300,h:34,shape:"rect"},{x:1040,y:760,w:34,h:180,shape:"rect"},{x:1500,y:280,shape:"circle",r:75}],
    [{x:480,y:260,w:34,h:320,shape:"rect"},{x:820,y:820,w:300,h:34,shape:"rect"},{x:1180,y:440,shape:"triangle",w:180,h:140}],
    [{x:600,y:560,w:280,h:34,shape:"rect"},{x:980,y:180,w:34,h:260,shape:"rect"},{x:1380,y:760,shape:"hex",r:85}]
  ];
  walls = wallLayouts[(level - 1) % wallLayouts.length].map(w => ({...w}));
  walls.forEach((wall, index) => {
    if (!wall.shape && wall.w && wall.h) {
      const shapeIndex = (level + index + attemptSeed) % 3;
      wall.shape = shapeIndex === 0 ? "rounded" : shapeIndex === 1 ? "square" : "rect";
    }
  });

  traps.splice(0, traps.length);
  const trapCount = Math.min(2 + level - 1, 6);
  for (let i = 0; i < trapCount; i++) {
    const column = i % 3;
    const row = Math.floor(i / 3);
    const baseX = 260 + column * 610 + ((i * 137) % 180);
    const baseY = 220 + row * 520 + ((i * 83) % 210);
    traps.push({
      x: baseX,
      y: baseY,
      baseX,
      baseY,
      motion: i % 3,
      r: 20 + Math.min(level, 5),
      phase: i * 1.25
    });
  }
  drones = [];
  const droneCount = level >= 18 ? 4 : level >= 10 ? 3 : level >= 4 ? 2 : level >= 2 ? 1 : 0;
  for (let i = 0; i < droneCount; i++) {
    drones.push({
      centerX: 820 + ((i * 360) % 900),
      centerY: 260 + ((i * 250) % 650),
      radius: 90 + (i % 2) * 90,
      speed: 0.42 + level * 0.018 + i * 0.08,
      phase: i * 1.9 + level * 0.31,
      x: 0,
      y: 0,
      r: 18
    });
  }
  updateProgressLabels();
  updateMissionCard();
}

function resetWorldDifficulty() {
  setupLevelLayout();
  if (level >= 3) door.h = Math.max(300, 380 - (level - 2) * 20);
  else door.h = 380;
  updateProgressLabels();
}

function randomizeHazards() {
  attemptSeed++;
  if (customMap) return;
  guard.phase = attemptSeed * 0.73;

  traps.forEach((trap, i) => {
    trap.baseX = 180 + ((attemptSeed * 317 + i * 503) % 1640);
    trap.baseY = 180 + ((attemptSeed * 211 + i * 397) % 760);
    trap.x = trap.baseX;
    trap.y = trap.baseY;
  });

  drones.forEach((drone, i) => {
    drone.phase = attemptSeed * 0.37 + i * 1.9;
    drone.speed = 0.42 + level * 0.018 + i * 0.08 + Math.random() * 0.25;
    drone.centerX = 220 + ((attemptSeed * 431 + i * 557) % 1480);
    drone.centerY = 180 + ((attemptSeed * 263 + i * 421) % 700);
    drone.radius = 140 + (i % 3) * 70 + Math.random() * 120;
  });

  traps.forEach((trap, i) => {
    trap.motion = (attemptSeed + i + Math.floor(Math.random() * 3)) % 3;
    trap.phase = attemptSeed * 0.61 + i * 1.25 + Math.random() * Math.PI;
    trap.speed = 0.9 + level * 0.08 + Math.random() * 0.75;
    trap.amp = 55 + Math.min(level * 7, 55) + Math.random() * 45;
  });
}

function vibrate(pattern) {
  if (document.getElementById("vibration")?.checked && navigator.vibrate) navigator.vibrate(pattern);
}

function setToast(text) {
  const el = document.getElementById("toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(setToast.timer);
  setToast.timer = setTimeout(() => el.classList.remove("show"), 1800);
}

function saveProgress() {
  progress.wins = wins;
  progress.failures = failures;
  progress.bestAttempts = Math.max(progress.bestAttempts || 0, echoes.length);
  localStorage.setItem("echoProgress", JSON.stringify(progress));
  updateProgressLabels();
}

function updateProgressLabels() {
  const echoCount = document.getElementById("echoCount");
  const levelLabel = document.getElementById("levelLabel");
  if (echoCount) echoCount.textContent = `${echoes.length} echoes`;
  if (levelLabel) levelLabel.textContent = `Level ${level}`;
  updateAccountCard();
}

function updateMissionCard() {
  const text = document.getElementById("missionText");
  const guide = document.getElementById("guideCard");
  const guideStep = document.getElementById("guideStep");
  const guideTitle = document.getElementById("guideTitle");
  const guideText = document.getElementById("guideText");

  if (!text || !guide) return;
  if (missionState === 2) {
    text.textContent = "Treasure secured";
  } else if (doorOpen) {
    text.textContent = "Reach the treasure";
  } else if (lured) {
    text.textContent = "Guard distracted · reach the vault";
  } else if (missionState === 1) {
    text.textContent = "Distract the guard";
  } else {
    text.textContent = "Unlock the vault";
  }

  if (doorOpen) {
    guideStep.textContent = "3/3";
    guideTitle.textContent = "Cross the vault";
    guideText.textContent = "The door is open. Reach the treasure before time runs out.";
  } else if (lured) {
    guideStep.textContent = "2/3";
    guideTitle.textContent = "Vault is exposed";
    guideText.textContent = "The guard moved away. Use this chance to reach the control.";
  } else {
    guideStep.textContent = "1/3";
    guideTitle.textContent = "Find the blue control";
    guideText.textContent = "Reach it, then press E or tap Action.";
  }
}

function showDeathEffect() {
  const effect = document.getElementById("deathEffect");
  if (!effect) return;
  effect.style.setProperty("--death-x", `${Math.round((player.x / WORLD.w) * 100)}%`);
  effect.style.setProperty("--death-y", `${Math.round((player.y / WORLD.h) * 100)}%`);
  effect.classList.remove("active");
  void effect.offsetWidth;
  effect.classList.add("active");
  setTimeout(() => effect.classList.remove("active"), 800);
}

function updateAccountCard() {
  document.getElementById("accountName").textContent = playerName;
  const avatar = document.getElementById("accountAvatar");
  avatar.textContent = "";
  avatar.style.background = "";
  avatar.style.backgroundImage = "";
  avatar.style.backgroundSize = "";
  avatar.style.backgroundPosition = "";
  if (playerAvatarImage) {
    avatar.style.backgroundImage = `url("${playerAvatarImage}")`;
    avatar.style.backgroundSize = "cover";
    avatar.style.backgroundPosition = "center";
  } else {
    avatar.textContent = playerAvatar === "initial"
      ? (playerName.charAt(0).toUpperCase() || "E")
      : playerAvatar.toUpperCase().charAt(0);
    const colors = {
      initial: "linear-gradient(135deg,#70efff,#9d75ff)",
      cyan: "linear-gradient(135deg,#70efff,#247b9c)",
      violet: "linear-gradient(135deg,#9d75ff,#5537a5)",
      gold: "linear-gradient(135deg,#ffd36a,#a86c35)"
    };
    avatar.style.background = colors[playerAvatar] || colors.initial;
  }
  document.getElementById("accountLevel").textContent = `Level ${level} · ${wins} wins`;
}

function getLeaderboard() {
  const demo = [
    { name:"Nova", wins:42, level:12 },
    { name:"PixelCat", wins:31, level:9 },
    { name:"Shadow", wins:27, level:8 },
    { name:"EchoRunner", wins:18, level:6 },
    { name:playerName, wins, level, me:true }
  ];
  return demo.sort((a,b) => b.level-a.level || b.wins-a.wins);
}

function renderLeaderboard() {
  const list = document.getElementById("leaderboardList");
  list.innerHTML = "";
  getLeaderboard().forEach((player, index) => {
    const row = document.createElement("div");
    row.className = `leaderboard-row${player.me ? " me" : ""}`;
    row.innerHTML = `
      <span class="leaderboard-rank">${String(index+1).padStart(2,"0")}</span>
      <span class="leaderboard-avatar">${player.name.charAt(0).toUpperCase()}</span>
      <strong>${player.name.replace(/[<>&]/g,"")}</strong>
      <span class="leaderboard-score">${player.level}<small>Level · ${player.wins} wins</small></span>`;
    list.appendChild(row);
  });
}

function winGame() {
  if (won) return;
  won = true;
  wins++;
  saveProgress();
  updateMissionCard();
  burst(treasure.x, treasure.y, "#ffd36a", 90);
  tone(880, .55, "triangle");
  tone(660, .7, "sine");
  vibrate([60,40,100]);
  document.getElementById("winEchoes").textContent = echoes.length;
  document.getElementById("winAttempts").textContent = attempt;
  document.getElementById("winTime").textContent = remaining.toFixed(1);
  setTimeout(() => {
    const modal = document.getElementById("winModal");
    modal.classList.add("open");
    modal.setAttribute("aria-hidden","false");
  }, 450);
}

function resetAttempt() {
  if (currentRecording.length > 0) echoes.push({ frames: currentRecording, hue: echoes.length % 2 ? 190 : 270 });
  currentRecording = [];
  updateProgressLabels();
  failures++;
  saveProgress();
  updateMissionCard();
  showDeathEffect();
  won = false;
  remaining = 30;
  attempt++;
  player.x = customMap ? customMap.start.x : 270;
  player.y = customMap ? customMap.start.y : 540;
  player.angle = 0;
  buttonHeld = false;
  doorOpen = false;
  treasureTaken = false;
  lured = false;
  guard.x = guard.baseX;
  guard.y = guard.baseY;
  randomizeHazards();
  missionState = 0;
  particles = [];
  document.getElementById("attemptLabel").textContent = `Attempt ${attempt}`;
  setToast(`Echo ${attempt - 1} ready`);
  tone(220, .18, "triangle");
}

function restartAll() {
  echoes = [];
  attempt = 1;
  won = false;
  resetAttempt();
  attempt = 1;
  document.getElementById("attemptLabel").textContent = "Attempt 1";
  closeSettings();
  setToast("New squad started");
}

function recordFrame() {
  currentRecording.push({
    x: player.x,
    y: player.y,
    angle: player.angle,
    action: interacting
  });
  interacting = false;
}

let interacting = false;
function interact() {
  if (!running || paused) return;
  interacting = true;
  initAudio();
  if (dist(player, button) < 72) {
    buttonHeld = true;
    doorOpen = true;
    missionState = 1;
    updateMissionCard();
    burst(button.x, button.y, "#70efff", 24);
    tone(520, .18);
    vibrate(35);
    setToast("Door unlocked");
  }

  if (dist(player, guard) < 110) {
    lured = true;
    missionState = Math.max(missionState, 1);
    updateMissionCard();
    burst(guard.x, guard.y, "#ff75b8", 18);
    tone(300, .12, "triangle");
    vibrate([20, 30, 20]);
    setToast("Guard distracted");
  }

  if (doorOpen && !treasureTaken && dist(player, treasure) < 75) {
    treasureTaken = true;
    missionState = 2;
    updateMissionCard();
    burst(treasure.x, treasure.y, "#ffd36a", 50);
    tone(880, .35, "triangle");
    vibrate([40, 30, 80]);
    setToast("Treasure secured!");
    winGame();
  }
}

function burst(x, y, color, count) {
  const quality = currentQuality();
  if (quality === "low") count = Math.round(count * 0.35);
  if (quality === "medium") count = Math.round(count * 0.7);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = 40 + Math.random() * 180;
    particles.push({ x, y, vx: Math.cos(a)*s, vy: Math.sin(a)*s, life: .5+Math.random()*0.8, color });
  }
}

function update(dt) {
  if (!running || paused || won) return;

  remaining -= dt;
  if (level >= 14) remaining -= dt * Math.min((level - 13) * 0.012, 0.12);
  if (remaining <= 0) {
    remaining = 0;
    resetAttempt();
  }

  let dx = 0, dy = 0;
  if (keys.has("ArrowLeft") || keys.has("KeyA")) dx--;
  if (keys.has("ArrowRight") || keys.has("KeyD")) dx++;
  if (keys.has("ArrowUp") || keys.has("KeyW")) dy--;
  if (keys.has("ArrowDown") || keys.has("KeyS")) dy++;
  if (document.getElementById("controlStyle")?.value === "joystick") {
    dx += joystickX;
    dy += joystickY;
  }
  if (dx || dy) {
    const len = Math.hypot(dx, dy);
    dx /= len; dy /= len;
    const speed = 260;
    const nx = player.x + dx * speed * dt;
    const ny = player.y + dy * speed * dt;
    if (!hitsWall(nx, ny)) {
      player.x = nx;
      player.y = ny;
      player.angle = Math.atan2(dy, dx);
      player.trail.unshift({ x: player.x, y: player.y, life: 1 });
      if (player.trail.length > 14) player.trail.pop();
    }
  } else if (mouseTarget) {
    const mx = mouseTarget.x - player.x;
    const my = mouseTarget.y - player.y;
    const distance = Math.hypot(mx, my);
    if (distance > 8) {
      const nx = player.x + (mx / distance) * 260 * dt;
      const ny = player.y + (my / distance) * 260 * dt;
      if (!hitsWall(nx, ny)) {
        player.x = nx;
        player.y = ny;
        player.angle = Math.atan2(my, mx);
      }
    } else {
      mouseTarget = null;
    }
  }
  player.trail.forEach(t => t.life -= dt * 2.2);

  recordAccumulator += dt;
  if (recordAccumulator >= 0.05) {
    recordAccumulator -= 0.05;
    recordFrame();
  }

  guard.phase += dt;
  if (lured) {
    const target = button;
    const gx = target.x - guard.x;
    const gy = target.y - guard.y;
    const gl = Math.hypot(gx, gy) || 1;
    if (gl > 45) {
      const guardSpeed = 95 + level * 10;
      guard.x += gx / gl * guardSpeed * dt;
      guard.y += gy / gl * guardSpeed * dt;
    }
  } else {
    guard.y = guard.baseY + Math.sin(guard.phase * (1.15 + level * 0.08)) * (210 - Math.min(level * 12, 90));
  }
  guard.angle = lured
    ? Math.atan2(player.y - guard.y, player.x - guard.x)
    : Math.atan2(Math.sin(guard.phase * 0.75) * 0.7, 1);

  traps.forEach(trap => {
    trap.phase += dt * (1.15 + level * 0.11);
  });

  drones.forEach(drone => {
    drone.phase += dt * drone.speed;
    drone.x = drone.centerX + Math.cos(drone.phase) * drone.radius;
    drone.y = drone.centerY + Math.sin(drone.phase * 1.27) * drone.radius * 0.72;
    if (dist(player, drone) < player.r + drone.r) {
      burst(player.x, player.y, "#ff637f", 20);
      setToast("Drone intercepted");
      resetAttempt();
    }
  });

  if (!lured) {
    const guardDistance = dist(player, guard);
    let viewAngle = Math.atan2(player.y - guard.y, player.x - guard.x);
    let angleDiff = Math.atan2(Math.sin(viewAngle - guard.angle), Math.cos(viewAngle - guard.angle));
    if (guardDistance < 260 && Math.abs(angleDiff) < 0.72) {
      burst(player.x, player.y, "#ff637f", 4);
      resetAttempt();
    }
  }

  traps.forEach(trap => {
    if (customMap) {
      trap.x = trap.baseX;
      trap.y = trap.baseY;
      return;
    }
    const speed = trap.speed || 1.35 + level * 0.1;
    const amp = trap.amp || 110 + Math.min(level * 10, 130);
    if (trap.motion === 0) {
      trap.x = trap.baseX + Math.sin(trap.phase * speed) * amp;
      trap.y = trap.baseY;
    } else if (trap.motion === 1) {
      trap.x = trap.baseX;
      trap.y = trap.baseY + Math.sin(trap.phase * speed) * amp;
    } else {
      trap.x = trap.baseX + Math.cos(trap.phase * speed) * amp;
      trap.y = trap.baseY + Math.sin(trap.phase * speed) * amp;
    }
    if (dist(player, trap) < trap.r + player.r) {
      burst(player.x, player.y, "#ff7b65", 18);
      setToast("Laser detected");
      resetAttempt();
    }
  });

  if (dist(player, guard) < 58) {
    burst(player.x, player.y, "#ff637f", 8);
    resetAttempt();
  }
}

function hitsWall(x, y) {
  if (x < 100 || x > 1820 || y < 130 || y > 950) return true;
  if (!doorOpen && x > door.x - 35 && x < door.x + 50 && y > door.y - 20 && y < door.y + door.h + 20) return true;
  if (walls.some(w => {
    if (w.shape === "circle" || w.shape === "hex") return Math.hypot(x-w.x,y-w.y) < (w.r || 70)+player.r;
    if (w.shape === "triangle") {
      return x+w.r > w.x-w.w/2 && x-w.r < w.x+w.w/2 && y+w.r > w.y-w.h/2 && y-w.r < w.y+w.h/2;
    }
    return x + player.r > w.x && x - player.r < w.x + w.w && y + player.r > w.y && y - player.r < w.y + w.h;
  })) return true;
  return false;
}

function updateEchoes(dt) {
  echoes.forEach((echo, ei) => {
    const i = Math.floor((30 - remaining) * 20);
    if (i >= echo.frames.length) return;
    const state = echo.frames[i];
    if (!state) return;
    if (state.action) {
      if (!echo.lastAction) {
        if (dist(state, button) < 72) {
          doorOpen = true;
          buttonHeld = true;
          missionState = Math.max(missionState, 1);
        }
        if (dist(state, guard) < 110) lured = true;
        if (doorOpen && dist(state, treasure) < 75) {
          treasureTaken = true;
          missionState = 2;
          burst(treasure.x, treasure.y, "#ffd36a", 30);
          winGame();
        }
      }
      echo.lastAction = true;
    } else echo.lastAction = false;
  });
}

function draw() {
  ctx.save();
  ctx.setTransform(canvas.width / WORLD.w, 0, 0, canvas.height / WORLD.h, 0, 0);
  ctx.clearRect(0, 0, WORLD.w, WORLD.h);
  drawFloor();
  drawEchoes();
  drawObjects();
  drawPlayer();
  drawParticles();
  ctx.restore();

  document.getElementById("timer").textContent = remaining.toFixed(1);
}

function drawFloor() {
  const grad = ctx.createRadialGradient(960, 540, 80, 960, 540, 900);
  const ps2Palettes = {
    neon: { top:"#414234", mid:"#24271f", bottom:"#0d100e", accent:"#b7aa7a", lava:false },
    lava: { top:"#503129", mid:"#30201b", bottom:"#120e0d", accent:"#bd7657", lava:true },
    ice: { top:"#30444a", mid:"#202a2d", bottom:"#0b1114", accent:"#91aeb2", lava:false },
    toxic: { top:"#344332", mid:"#20291e", bottom:"#0c110d", accent:"#9ba66b", lava:false },
    void: { top:"#3c3348", mid:"#251f30", bottom:"#0d0b12", accent:"#a28cad", lava:false }
  };
  const palette = graphicsStyle === "ps2"
    ? ps2Palettes[theme] || ps2Palettes.neon
    : themes.find(t => t.name === theme) || themes[0];
  grad.addColorStop(0, palette.top);
  grad.addColorStop(.55, palette.mid);
  grad.addColorStop(1, palette.bottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, WORLD.w, WORLD.h);

  if (graphicsStyle === "ps2") {
    ctx.save();
    for (let i=0;i<54;i++) {
      const x=130+(i*317%1640);
      const y=150+(i*193%760);
      const size=28+(i*47%95);
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.lineTo(x+size,y+(i%2?size*.35:-size*.2));
      ctx.lineTo(x+size*.42,y+size);
      ctx.closePath();
      ctx.globalAlpha = i%3===0 ? .19 : .09;
      ctx.fillStyle = palette.accent;
      ctx.fill();
      ctx.globalAlpha = .12;
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth=3;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const fog=ctx.createRadialGradient(960,520,120,960,520,860);
    fog.addColorStop(0,`${palette.accent}18`);
    fog.addColorStop(1,"rgba(9,12,10,.12)");
    ctx.fillStyle=fog;
    ctx.fillRect(100,130,1720,820);
    ctx.restore();
  } else {
    ctx.save();
    ctx.translate(960,540);
    ctx.strokeStyle = "rgba(180,195,235,.055)";
    ctx.lineWidth = 4;
    [180,330,480,630].forEach(radius => {
      ctx.beginPath();
      ctx.arc(0,0,radius,0,Math.PI*2);
      ctx.stroke();
    });
    ctx.restore();
  }

  if (palette.lava) {
    ctx.save();
    ctx.globalAlpha = .42;
    for (let i = 0; i < 7; i++) {
      const y = 170 + i * 135 + Math.sin(performance.now() * .001 + i) * 12;
      ctx.strokeStyle = graphicsStyle === "ps2" ? palette.accent : i % 2 ? "#ff9b52" : "#ff4d38";
      ctx.lineWidth = 5 + (i % 3);
      ctx.beginPath();
      ctx.moveTo(110, y);
      ctx.bezierCurveTo(500, y - 55, 760, y + 65, 1100, y);
      ctx.bezierCurveTo(1380, y - 35, 1600, y + 45, 1810, y - 10);
      ctx.stroke();
    }
    ctx.restore();
  } else if (theme === "ice") {
    ctx.save();
    ctx.strokeStyle = graphicsStyle === "ps2" ? `${palette.accent}35` : "rgba(170,235,255,.12)";
    for(let i=0;i<18;i++){ctx.beginPath();ctx.moveTo(100+i*105,130);ctx.lineTo(100+i*105-180,950);ctx.stroke();}
    ctx.restore();
  } else if (theme === "toxic") {
    ctx.save();
    ctx.fillStyle = graphicsStyle === "ps2" ? `${palette.accent}20` : "rgba(92,255,118,.035)";
    for(let i=0;i<20;i++){ctx.beginPath();ctx.arc(150+(i*283)%1750,180+(i*137)%740,35+(i%4)*18,0,Math.PI*2);ctx.fill();}
    ctx.restore();
  } else if (theme === "void") {
    ctx.save();
    ctx.fillStyle = graphicsStyle === "ps2" ? `${palette.accent}25` : "rgba(193,140,255,.055)";
    for(let i=0;i<34;i++){
      const x=150+(i*389)%1650, y=160+(i*223)%760, size=3+(i%4)*2;
      ctx.fillRect(x,y,size,size);
    }
    ctx.restore();
  }

  ctx.strokeStyle = graphicsStyle === "ps2"
    ? "rgba(177,177,139,.045)"
    : currentQuality() === "low" ? "rgba(128,145,210,.025)" : "rgba(128,145,210,.055)";
  ctx.lineWidth = 1;
  const gridStep = graphicsStyle === "ps2" ? 128 : 64;
  for (let x = 100; x < 1820; x += gridStep) {
    ctx.beginPath(); ctx.moveTo(x,130); ctx.lineTo(x,950); ctx.stroke();
  }
  for (let y = 130; y < 950; y += gridStep) {
    ctx.beginPath(); ctx.moveTo(100,y); ctx.lineTo(1820,y); ctx.stroke();
  }

  ctx.strokeStyle = graphicsStyle === "ps2" ? "rgba(185,190,146,.16)" : "rgba(112,239,255,.09)";
  ctx.lineWidth = 3;
  ctx.strokeRect(100,130,1720,820);

  ctx.fillStyle = graphicsStyle === "ps2" ? "rgba(169,158,104,.035)" : "rgba(157,117,255,.025)";
  ctx.fillRect(1400,130,420,820);
  ctx.font = graphicsStyle === "ps2" ? "700 11px monospace" : "700 11px Segase, sans-serif";
  ctx.fillStyle = graphicsStyle === "ps2" ? "rgba(198,193,153,.3)" : "rgba(189,197,232,.25)";
  ctx.letterSpacing = "4px";
  ctx.fillText("RESTRICTED · ARCHIVE", 1455, 205);
}

function drawEchoes() {
  const frameIndex = Math.floor((30 - remaining) * 20);
  const quality = currentQuality();
  const visibleEchoes = quality === "low" ? echoes.slice(-1) : echoes;
  visibleEchoes.forEach((echo, ei) => {
    const state = echo.frames[Math.min(frameIndex, echo.frames.length - 1)];
    if (!state) return;
    ctx.save();
    ctx.globalAlpha = quality === "high" ? .48 - ei * .025 : quality === "medium" ? .38 - ei * .03 : .26;
    ctx.translate(state.x, state.y);
    ctx.rotate(state.angle);
    ctx.shadowColor = ei % 2 ? "#70efff" : "#9d75ff";
    ctx.shadowBlur = quality === "high" ? 26 : quality === "medium" ? 14 : 0;
    ctx.fillStyle = ei % 2 ? "rgba(112,239,255,.28)" : "rgba(157,117,255,.28)";
    ctx.beginPath();
    ctx.moveTo(25,0); ctx.lineTo(-16,-17); ctx.lineTo(-9,0); ctx.lineTo(-16,17); ctx.closePath();
    ctx.fill();
    ctx.restore();
  });
}

function drawObjects() {
  walls.forEach(w => {
    ctx.save();
    ctx.translate(w.x,w.y);
    ctx.fillStyle = theme === "lava" ? "rgba(70,28,33,.96)" : "rgba(28,32,64,.96)";
    ctx.strokeStyle = theme === "lava" ? "#b45a45" : "#59617f";
    ctx.lineWidth = 3;
    ctx.shadowColor = themes.find(t => t.name === theme)?.accent || "#70efff";
    ctx.shadowBlur = 8;
    if (w.shape === "circle") {
      ctx.beginPath();ctx.arc(0,0,w.r,0,Math.PI*2);ctx.fill();ctx.stroke();
    } else if (w.shape === "triangle") {
      ctx.beginPath();ctx.moveTo(0,-w.h/2);ctx.lineTo(w.w/2,w.h/2);ctx.lineTo(-w.w/2,w.h/2);ctx.closePath();ctx.fill();ctx.stroke();
    } else if (w.shape === "hex") {
      ctx.beginPath();
      for(let i=0;i<6;i++){const a=-Math.PI/2+i*Math.PI/3;const px=Math.cos(a)*w.r,py=Math.sin(a)*w.r;i?ctx.lineTo(px,py):ctx.moveTo(px,py);}
      ctx.closePath();ctx.fill();ctx.stroke();
    } else if (w.shape === "rounded") {
      ctx.translate(-w.x,-w.y);
      ctx.beginPath();
      ctx.roundRect(w.x,w.y,w.w,w.h,18);
      ctx.fill();
      ctx.stroke();
    } else if (w.shape === "square") {
      ctx.translate(-w.x,-w.y);
      ctx.fillRect(w.x,w.y,w.w,w.h);
      ctx.strokeRect(w.x,w.y,w.w,w.h);
    } else {
      ctx.translate(-w.x,-w.y);
      ctx.fillRect(w.x,w.y,w.w,w.h);
      ctx.strokeRect(w.x,w.y,w.w,w.h);
    }
    ctx.restore();
  });
  ctx.save();
  ctx.translate(button.x, button.y);
  ctx.shadowColor = buttonHeld ? "#70efff" : "#586174";
  ctx.shadowBlur = buttonHeld ? 35 : 8;
  ctx.fillStyle = buttonHeld ? "#70efff" : "#353a55";
  ctx.beginPath();ctx.arc(0,0,42,0,Math.PI*2);ctx.fill();
  ctx.lineWidth = 3;ctx.strokeStyle = buttonHeld ? "#d4fbff" : "#778096";ctx.stroke();
  ctx.fillStyle = buttonHeld ? "#172d43" : "#1b1d30";
  ctx.beginPath();ctx.arc(0,0,22,0,Math.PI*2);ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(treasure.x, treasure.y);
  ctx.shadowColor = treasureTaken ? "#ffd36a" : "#ad8c4d";
  ctx.shadowBlur = treasureTaken ? 55 : 16;
  ctx.fillStyle = treasureTaken ? "rgba(255,211,106,.18)" : "#80693e";
  ctx.beginPath();ctx.roundRect(-43,-31,86,62,10);ctx.fill();
  ctx.strokeStyle = treasureTaken ? "#ffe8a3" : "#c1a45f";
  ctx.lineWidth = 4;ctx.stroke();
  ctx.fillStyle = "#d7b86d";
  ctx.fillRect(-38,-3,76,7);
  ctx.restore();

  ctx.save();
  ctx.fillStyle = doorOpen ? "rgba(112,239,255,.12)" : "#090a18";
  ctx.shadowColor = doorOpen ? "#70efff" : "#000";
  ctx.shadowBlur = doorOpen ? 30 : 0;
  ctx.fillRect(door.x, door.y, door.w, door.h);
  ctx.strokeStyle = doorOpen ? "rgba(112,239,255,.85)" : "#30334f";
  ctx.lineWidth = 5;
  ctx.strokeRect(door.x,door.y,door.w,door.h);
  ctx.restore();

  ctx.save();
  ctx.translate(guard.x, guard.y);
  ctx.rotate(guard.angle);
  ctx.shadowColor = "#ff637f";
  ctx.shadowBlur = 16;
  ctx.fillStyle = "#b63d63";
  ctx.beginPath();ctx.arc(0,0,27,0,Math.PI*2);ctx.fill();
  ctx.fillStyle = "#ffb1c2";
  ctx.beginPath();ctx.moveTo(26,0);ctx.lineTo(4,-13);ctx.lineTo(4,13);ctx.closePath();ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(guard.x, guard.y);
  ctx.rotate(guard.angle);
  const cone = ctx.createLinearGradient(0,0,260,0);
  cone.addColorStop(0, lured ? "rgba(157,117,255,.02)" : "rgba(255,99,127,.14)");
  cone.addColorStop(1, "rgba(255,99,127,0)");
  ctx.fillStyle = cone;
  ctx.beginPath();
  ctx.moveTo(0,0);
  ctx.arc(0,0,260,-0.72,0.72);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.fillStyle = "rgba(255,99,127,.08)";
  ctx.strokeStyle = "rgba(255,99,127,.12)";
  ctx.beginPath();ctx.arc(guard.x,guard.y,155,0,Math.PI*2);ctx.fill();ctx.stroke();
  ctx.restore();

  drones.forEach(drone => {
    ctx.save();
    ctx.translate(drone.x, drone.y);
    ctx.rotate(drone.phase * 2);
    ctx.shadowColor = "#ff637f";
    ctx.shadowBlur = 18;
    ctx.strokeStyle = "rgba(255,99,127,.9)";
    ctx.fillStyle = "rgba(255,99,127,.18)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0,0,drone.r,0,Math.PI*2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-28,0);ctx.lineTo(28,0);
    ctx.moveTo(0,-28);ctx.lineTo(0,28);
    ctx.stroke();
    ctx.restore();
  });

  traps.forEach(trap => {
    ctx.save();
    ctx.translate(trap.x, trap.y);
    ctx.rotate(trap.phase);
    ctx.shadowColor = "#ff725e";
    ctx.shadowBlur = currentQuality() === "high" ? 24 : 10;
    ctx.strokeStyle = "rgba(255,114,94,.85)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0,0,trap.r,0,Math.PI*2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-34,0);ctx.lineTo(34,0);
    ctx.moveTo(0,-34);ctx.lineTo(0,34);
    ctx.stroke();
    ctx.restore();
  });
}

function drawPlayer() {
  if (currentQuality() !== "low") {
    const trailLimit = currentQuality() === "high" ? player.trail.length : Math.ceil(player.trail.length * 0.5);
    player.trail.slice(0, trailLimit).forEach(t => {
      ctx.save();
      ctx.globalAlpha = Math.max(0,t.life) * (currentQuality() === "high" ? 0.16 : 0.09);
      ctx.fillStyle = "#70efff";
      ctx.beginPath();ctx.arc(t.x,t.y,17,0,Math.PI*2);ctx.fill();
      ctx.restore();
    });
  }
  ctx.save();
  ctx.translate(player.x,player.y);
  ctx.rotate(player.angle);
  ctx.shadowColor = "#70efff";
  ctx.shadowBlur = currentQuality() === "high" ? 30 : currentQuality() === "medium" ? 18 : 0;
  ctx.fillStyle = "#b8faff";
  ctx.beginPath();ctx.moveTo(28,0);ctx.lineTo(-17,-20);ctx.lineTo(-10,0);ctx.lineTo(-17,20);ctx.closePath();ctx.fill();
  ctx.fillStyle = "#29396a";
  ctx.beginPath();ctx.arc(-3,0,11,0,Math.PI*2);ctx.fill();
  ctx.restore();
}

function particlesUpdate(dt) {
  particles.forEach(p => {
    p.x += p.vx*dt; p.y += p.vy*dt;
    p.vx *= .98; p.vy *= .98; p.life -= dt;
  });
  particles = particles.filter(p => p.life > 0);
}

function drawParticles() {
  particles.forEach(p => {
    ctx.save();ctx.globalAlpha=Math.min(1,p.life);
    ctx.fillStyle=p.color;ctx.shadowColor=p.color;ctx.shadowBlur=10;
    ctx.beginPath();ctx.arc(p.x,p.y,3+Math.random()*2,0,Math.PI*2);ctx.fill();ctx.restore();
  });
}

function loop(now) {
  const dt = Math.min((now-lastTime)/1000,.05);
  lastTime = now;
  update(dt);
  updateEchoes(dt);
  particlesUpdate(dt);
  draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

window.addEventListener("keydown", e => {
  keys.add(e.code);
  if (["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space"].includes(e.code)) e.preventDefault();
  if (e.code === "KeyE" || e.code === "Space") interact();
  if (e.code === "Escape") openSettings();
});
window.addEventListener("keyup", e => keys.delete(e.code));

canvas.addEventListener("pointerdown", e => {
  if (!running || paused) return;
  const rect = canvas.getBoundingClientRect();
  mouseTarget = {
    x: ((e.clientX - rect.left) / rect.width) * WORLD.w,
    y: ((e.clientY - rect.top) / rect.height) * WORLD.h
  };
});

document.querySelectorAll("[data-key]").forEach(btn => {
  const code = btn.dataset.key;
  const start = e => { e.preventDefault?.(); keys.add(code); };
  const end = e => { e.preventDefault?.(); keys.delete(code); };
  btn.addEventListener("pointerdown", start);
  btn.addEventListener("pointerup", end);
  btn.addEventListener("pointerleave", end);
  btn.addEventListener("pointercancel", end);
});
document.getElementById("actionBtn").addEventListener("pointerdown", e => { e.preventDefault(); interact(); });

const joystick = document.getElementById("joystick");
const joystickKnob = document.getElementById("joystickKnob");

function updateJoystick(event) {
  if (!joystick) return;
  const rect = joystick.getBoundingRect?.() || joystick.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  let dx = event.clientX - cx;
  let dy = event.clientY - cy;
  const radius = rect.width * 0.31;
  const distance = Math.hypot(dx, dy);
  if (distance > radius) {
    dx = dx / distance * radius;
    dy = dy / distance * radius;
  }
  joystickX = dx / radius;
  joystickY = dy / radius;
  joystickKnob.style.transform = `translate(${dx}px,${dy}px)`;
}

function resetJoystick() {
  joystickX = 0;
  joystickY = 0;
  if (joystickKnob) joystickKnob.style.transform = "translate(0,0)";
}

if (joystick) {
  joystick.addEventListener("pointerdown", event => {
    joystick.setPointerCapture?.(event.pointerId);
    updateJoystick(event);
  });
  joystick.addEventListener("pointermove", event => {
    if (event.buttons) updateJoystick(event);
  });
  joystick.addEventListener("pointerup", resetJoystick);
  joystick.addEventListener("pointercancel", resetJoystick);
}

const settingsModal = document.getElementById("settingsModal");
function openSettings() {
  const tutorialModal = document.getElementById("tutorialModal");
  tutorialModal.classList.remove("open");
  tutorialModal.setAttribute("aria-hidden","true");
  paused = true;
  settingsModal.classList.add("open");
  settingsModal.setAttribute("aria-hidden","false");
}
function closeSettings() {
  paused = false;
  settingsModal.classList.remove("open");
  settingsModal.setAttribute("aria-hidden","true");
}

const mapEditorModal = document.getElementById("mapEditorModal");
const mapEditorCanvas = document.getElementById("mapEditorCanvas");
const mapEditorContext = mapEditorCanvas.getContext("2d");
const mapTools = ["start","button","guard","door","treasure","wall","trap"];

function currentMapDraft() {
  if (customMap) return JSON.parse(JSON.stringify(customMap));
  return validateMap({
    name: "My map",
    start: { x: 270, y: 540 },
    button: { x: button.x, y: button.y },
    guard: { x: guard.baseX, y: guard.baseY },
    door: { x: door.x, y: door.y, w: door.w, h: door.h },
    treasure: { x: treasure.x, y: treasure.y },
    walls,
    traps: traps.map(trap => ({ x: trap.baseX, y: trap.baseY, r: trap.r }))
  });
}

function mapEntityCenter(map, kind, index) {
  if (kind === "door") return { x: map.door.x + map.door.w / 2, y: map.door.y + map.door.h / 2 };
  if (kind === "wall") {
    const wall = map.walls[index];
    if (wall.shape === "circle" || wall.shape === "hex") return { x: wall.x, y: wall.y };
    return { x: wall.x + wall.w / 2, y: wall.y + wall.h / 2 };
  }
  if (kind === "trap") return map.traps[index];
  return map[kind];
}

function getMapTargets(map) {
  return [
    { kind:"start", index:0, position:map.start, radius:40 },
    { kind:"button", index:0, position:map.button, radius:48 },
    { kind:"guard", index:0, position:map.guard, radius:42 },
    { kind:"door", index:0, position:mapEntityCenter(map,"door",0), radius:52 },
    { kind:"treasure", index:0, position:map.treasure, radius:48 },
    ...map.walls.map((_,index) => ({ kind:"wall", index, position:mapEntityCenter(map,"wall",index), radius:55 })),
    ...map.traps.map((_,index) => ({ kind:"trap", index, position:map.traps[index], radius:36 }))
  ];
}

function setMapEntityPosition(map, kind, index, position) {
  const x = boundedNumber(position.x, 120, 1800, 500);
  const y = boundedNumber(position.y, 150, 930, 500);
  if (["start","button","guard","treasure"].includes(kind)) {
    map[kind] = { x, y };
  } else if (kind === "door") {
    map.door.x = boundedNumber(x - map.door.w / 2, 300, 1770, 1300);
    map.door.y = boundedNumber(y - map.door.h / 2, 150, 750, 350);
  } else if (kind === "wall") {
    const wall = map.walls[index];
    if (wall.shape === "circle" || wall.shape === "hex") {
      wall.x = x; wall.y = y;
    } else {
      wall.x = boundedNumber(x - wall.w / 2, 110, 1780, 600);
      wall.y = boundedNumber(y - wall.h / 2, 140, 930, 500);
    }
  } else if (kind === "trap") {
    map.traps[index].x = x; map.traps[index].y = y;
  }
}

function drawMapEditor() {
  if (!editingMap) return;
  const context = mapEditorContext;
  context.setTransform(.5,0,0,.5,0,0);
  context.clearRect(0,0,WORLD.w,WORLD.h);
  const gradient = context.createLinearGradient(0,0,0,WORLD.h);
  gradient.addColorStop(0,"#171a3d");
  gradient.addColorStop(1,"#080916");
  context.fillStyle = gradient;
  context.fillRect(0,0,WORLD.w,WORLD.h);
  context.strokeStyle = "rgba(128,145,210,.16)";
  context.lineWidth = 2;
  for (let x=100;x<1820;x+=64) {
    context.beginPath();context.moveTo(x,130);context.lineTo(x,950);context.stroke();
  }
  for (let y=130;y<950;y+=64) {
    context.beginPath();context.moveTo(100,y);context.lineTo(1820,y);context.stroke();
  }
  context.strokeStyle = "rgba(112,239,255,.35)";
  context.lineWidth=5;
  context.strokeRect(100,130,1720,820);
  editingMap.walls.forEach(wall => {
    context.fillStyle="rgba(90,105,155,.75)";
    context.strokeStyle="#a5b4dc";
    context.lineWidth=4;
    if (wall.shape==="circle" || wall.shape==="hex") {
      context.beginPath();context.arc(wall.x,wall.y,wall.r,0,Math.PI*2);context.fill();context.stroke();
    } else {
      context.fillRect(wall.x,wall.y,wall.w,wall.h);
      context.strokeRect(wall.x,wall.y,wall.w,wall.h);
    }
  });
  editingMap.traps.forEach(trap => {
    context.beginPath();context.arc(trap.x,trap.y,trap.r,0,Math.PI*2);
    context.fillStyle="rgba(255,99,127,.2)";context.fill();
    context.strokeStyle="#ff637f";context.lineWidth=5;context.stroke();
    context.beginPath();context.moveTo(trap.x-trap.r,trap.y-trap.r);context.lineTo(trap.x+trap.r,trap.y+trap.r);
    context.moveTo(trap.x+trap.r,trap.y-trap.r);context.lineTo(trap.x-trap.r,trap.y+trap.r);context.stroke();
  });
  context.fillStyle="#101226";context.strokeStyle="#70efff";context.lineWidth=6;
  context.fillRect(editingMap.door.x,editingMap.door.y,editingMap.door.w,editingMap.door.h);
  context.strokeRect(editingMap.door.x,editingMap.door.y,editingMap.door.w,editingMap.door.h);
  const marker = (position,color,label,radius) => {
    context.beginPath();context.arc(position.x,position.y,radius,0,Math.PI*2);
    context.fillStyle=color;context.fill();context.strokeStyle="#fff";context.lineWidth=4;context.stroke();
    context.font="bold 22px Segoe UI, sans-serif";context.textAlign="center";context.fillStyle="#fff";
    context.fillText(label,position.x,position.y+7);
  };
  marker(editingMap.start,"#70efff","S",25);
  marker(editingMap.button,"#346e9c","B",31);
  marker(editingMap.guard,"#d44f79","G",28);
  marker(editingMap.treasure,"#b58a3d","★",31);
}

function refreshSavedMaps() {
  const select = document.getElementById("savedMaps");
  let saved = [];
  try {
    const stored = JSON.parse(localStorage.getItem("echoUserMaps") || "[]");
    if (Array.isArray(stored)) saved = stored;
  } catch (_) {}
  select.replaceChildren(new Option("Choose saved map",""));
  saved.forEach((map,index) => select.add(new Option(map.name || `Map ${index+1}`,String(index))));
}

function openMapEditor() {
  closeSettings();
  editingMap = currentMapDraft();
  document.getElementById("mapName").value = editingMap.name;
  document.getElementById("mapTool").value = "start";
  refreshSavedMaps();
  mapEditorModal.classList.add("open");
  mapEditorModal.setAttribute("aria-hidden","false");
  paused = true;
  drawMapEditor();
}

function closeMapEditor() {
  mapEditorModal.classList.remove("open");
  mapEditorModal.setAttribute("aria-hidden","true");
  mapDrag = null;
  paused = false;
}

function persistDraftName() {
  if (editingMap) editingMap.name = document.getElementById("mapName").value.trim().slice(0,28) || "My map";
}

document.getElementById("openMapEditor").addEventListener("click", openMapEditor);
document.getElementById("closeMapEditor").addEventListener("click", closeMapEditor);
document.getElementById("mapName").addEventListener("input", persistDraftName);
document.getElementById("newMapBtn").addEventListener("click", () => {
  editingMap = validateMap({
    name:"My map",
    start:{x:270,y:540},button:{x:510,y:540},guard:{x:1030,y:540},
    door:{x:1375,y:350,w:46,h:380},treasure:{x:1620,y:540},
    walls:[],traps:[]
  });
  document.getElementById("mapName").value = editingMap.name;
  drawMapEditor();
});
document.getElementById("savedMaps").addEventListener("change", event => {
  if (!event.target.value) return;
  try {
    const saved = JSON.parse(localStorage.getItem("echoUserMaps") || "[]");
    const map = validateMap(saved[Number(event.target.value)]);
    if (!map) throw new Error("Saved map data is invalid");
    editingMap = map;
    document.getElementById("mapName").value = map.name;
    drawMapEditor();
  } catch (error) {
    setToast("Could not load saved map");
  }
});
document.getElementById("saveMapBtn").addEventListener("click", () => {
  persistDraftName();
  try {
    let saved = JSON.parse(localStorage.getItem("echoUserMaps") || "[]");
    saved = saved.filter(map => map.name !== editingMap.name);
    saved.unshift(validateMap(editingMap));
    localStorage.setItem("echoUserMaps", JSON.stringify(saved.slice(0,20)));
    refreshSavedMaps();
    setToast("Map saved on this device");
  } catch (error) {
    setToast("Could not save map on this device");
  }
});
document.getElementById("publishMapBtn").addEventListener("click", async () => {
  persistDraftName();
  try {
    const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(validateMap(editingMap)))))
      .replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
    const url = new URL(location.href);
    url.searchParams.set("map",encoded);
    const shareUrl = url.href;
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(shareUrl);
    else {
      const field = document.createElement("textarea");
      field.value = shareUrl;
      field.style.position="fixed";field.style.opacity="0";
      document.body.appendChild(field);field.select();
      const copied = document.execCommand("copy");
      field.remove();
      if (!copied) throw new Error("Clipboard unavailable");
    }
    const localHost = ["localhost","127.0.0.1"].includes(location.hostname);
    setToast(location.protocol === "file:" || localHost
      ? "Link copied; host the game online so others can open it"
      : "Share link copied");
  } catch (error) {
    setToast("Could not create or copy share link");
  }
});
document.getElementById("playMapBtn").addEventListener("click", () => {
  persistDraftName();
  const map = validateMap(editingMap);
  if (!map) {
    setToast("Map data is incomplete");
    return;
  }
  customMap = map;
  level = 1;
  resetWorldDifficulty();
  echoes = [];
  currentRecording = [];
  attempt = 1;
  remaining = 30;
  won = false;
  particles = [];
  document.getElementById("attemptLabel").textContent = "Attempt 1";
  document.getElementById("tutorialModal").classList.remove("open");
  document.getElementById("tutorialModal").setAttribute("aria-hidden","true");
  document.getElementById("startOverlay").classList.add("hidden");
  document.getElementById("winModal").classList.remove("open");
  closeMapEditor();
  running = true;
  paused = false;
  initAudio();
  startAmbient();
  startMusic();
  lastTime = performance.now();
  setToast(`Playing: ${map.name}`);
});

mapEditorCanvas.addEventListener("pointerdown", event => {
  if (!editingMap) return;
  const rect = mapEditorCanvas.getBoundingClientRect();
  const position = {
    x: (event.clientX - rect.left) / rect.width * WORLD.w,
    y: (event.clientY - rect.top) / rect.height * WORLD.h
  };
  const target = getMapTargets(editingMap)
    .map(item => ({ ...item, distance: Math.hypot(item.position.x-position.x,item.position.y-position.y) }))
    .filter(item => item.distance < item.radius)
    .sort((a,b) => a.distance-b.distance)[0];
  if (target) {
    mapDrag = { ...target, position:{ ...target.position }, pointerId:event.pointerId, start:position };
    selectedMapTarget = { kind:target.kind, index:target.index };
    mapEditorCanvas.setPointerCapture?.(event.pointerId);
    document.getElementById("mapTool").value = target.kind;
  } else {
    selectedMapTarget = null;
    const tool = document.getElementById("mapTool").value;
    if (tool === "wall") {
      editingMap.walls.push({x:position.x-75,y:position.y-17,w:150,h:34,shape:"rect",r:60});
    } else if (tool === "trap") {
      editingMap.traps.push({x:position.x,y:position.y,r:24});
    } else if (tool === "door") {
      editingMap.door.x = position.x-editingMap.door.w/2;
      editingMap.door.y = position.y-editingMap.door.h/2;
    } else {
      setMapEntityPosition(editingMap,tool,0,position);
    }
  }
  drawMapEditor();
});
mapEditorCanvas.addEventListener("pointermove", event => {
  if (!mapDrag || mapDrag.pointerId !== event.pointerId) return;
  const rect = mapEditorCanvas.getBoundingClientRect();
  const position = {
    x: (event.clientX - rect.left) / rect.width * WORLD.w,
    y: (event.clientY - rect.top) / rect.height * WORLD.h
  };
  setMapEntityPosition(editingMap,mapDrag.kind,mapDrag.index,{
    x: mapDrag.position.x + position.x-mapDrag.start.x,
    y: mapDrag.position.y + position.y-mapDrag.start.y
  });
  drawMapEditor();
});
const finishMapDrag = event => {
  if (mapDrag && (!event || mapDrag.pointerId===event.pointerId)) mapDrag = null;
};
mapEditorCanvas.addEventListener("pointerup", finishMapDrag);
mapEditorCanvas.addEventListener("pointercancel", finishMapDrag);
document.getElementById("deleteMapItem").addEventListener("click", () => {
  if (!selectedMapTarget) {
    setToast("Select a wall or trap on the map first");
    return;
  }
  if (selectedMapTarget.kind === "wall") editingMap.walls.splice(selectedMapTarget.index,1);
  else if (selectedMapTarget.kind === "trap") editingMap.traps.splice(selectedMapTarget.index,1);
  else {
    setToast("The start, switch, guard, door, and treasure are required");
    return;
  }
  mapDrag = null;
  selectedMapTarget = null;
  drawMapEditor();
});

document.getElementById("settingsBtn").addEventListener("click", openSettings);
document.getElementById("closeSettings").addEventListener("click", closeSettings);
document.querySelector(".modal-backdrop").addEventListener("click", closeSettings);
document.getElementById("restartBtn").addEventListener("click", restartAll);
const layoutElements = {
  accountCard: document.getElementById("accountCard"),
  missionCard: document.getElementById("missionCard"),
  guideCard: document.getElementById("guideCard"),
  hud: document.querySelector(".hud"),
  leaderboardBtn: document.getElementById("leaderboardBtn"),
  mobileControls: document.querySelector(".mobile-controls"),
  desktopControls: document.querySelector(".desktop-controls")
};
let selectedLayoutElement = "accountCard";
let layoutState = {};
try {
  layoutState = JSON.parse(localStorage.getItem("echoLayout") || "{}");
} catch (_) {
  layoutState = {};
}

function applyLayoutElement(name) {
  const element = layoutElements[name];
  if (!element) return;
  const layout = layoutState[name] || { x: 0, y: 0, scale: 100 };
  element.style.translate = `${layout.x || 0}px ${layout.y || 0}px`;
  element.style.scale = String((layout.scale || 100) / 100);
}

function applyAllLayout() {
  Object.keys(layoutElements).forEach(applyLayoutElement);
}

function saveLayout() {
  localStorage.setItem("echoLayout", JSON.stringify(layoutState));
  applyAllLayout();
}

function syncLayoutToolbar() {
  const layout = layoutState[selectedLayoutElement] || { x: 0, y: 0, scale: 100 };
  document.getElementById("layoutX").value = String(layout.x || 0);
  document.getElementById("layoutY").value = String(layout.y || 0);
  document.getElementById("layoutScale").value = String(layout.scale || 100);
  document.getElementById("layoutXValue").textContent = String(layout.x || 0);
  document.getElementById("layoutYValue").textContent = String(layout.y || 0);
  document.getElementById("layoutScaleValue").textContent = `${layout.scale || 100}%`;
  const selected = document.querySelector(`#layoutElement option[value="${selectedLayoutElement}"]`);
  document.getElementById("layoutElementName").textContent = selected?.textContent || "Interface panel";
}

Object.entries(layoutElements).forEach(([name, element]) => {
  if (!element) return;
  element.classList.add("layout-movable");
  let drag = null;
  element.addEventListener("pointerdown", event => {
    if (!document.getElementById("app").classList.contains("layout-editing")) return;
    event.preventDefault();
    selectedLayoutElement = name;
    document.getElementById("layoutElement").value = name;
    syncLayoutToolbar();
    const layout = layoutState[name] || { x: 0, y: 0, scale: 100 };
    drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, x: layout.x || 0, y: layout.y || 0 };
    element.setPointerCapture?.(event.pointerId);
  });
  element.addEventListener("pointermove", event => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const x = Math.max(-300, Math.min(300, Math.round(drag.x + event.clientX - drag.startX)));
    const y = Math.max(-300, Math.min(300, Math.round(drag.y + event.clientY - drag.startY)));
    layoutState[name] = { ...(layoutState[name] || {}), x, y };
    applyLayoutElement(name);
    syncLayoutToolbar();
  });
  const endDrag = event => {
    if (!drag || (event && drag.pointerId !== event.pointerId)) return;
    drag = null;
    saveLayout();
  };
  element.addEventListener("pointerup", endDrag);
  element.addEventListener("pointercancel", endDrag);
});

document.getElementById("openLayoutEditor").addEventListener("click", () => {
  closeSettings();
  document.getElementById("app").classList.add("layout-editing");
  document.getElementById("layoutToolbar").classList.add("open");
  document.getElementById("layoutToolbar").setAttribute("aria-hidden","false");
  paused = true;
  syncLayoutToolbar();
  setToast("Drag a panel or use the controls");
});

document.getElementById("layoutElement").addEventListener("change", event => {
  selectedLayoutElement = event.target.value;
  syncLayoutToolbar();
});
["layoutX","layoutY","layoutScale"].forEach(id => {
  document.getElementById(id).addEventListener("input", event => {
    const layout = layoutState[selectedLayoutElement] || { x: 0, y: 0, scale: 100 };
    if (id === "layoutX") layout.x = Number(event.target.value);
    if (id === "layoutY") layout.y = Number(event.target.value);
    if (id === "layoutScale") layout.scale = Number(event.target.value);
    layoutState[selectedLayoutElement] = layout;
    applyLayoutElement(selectedLayoutElement);
    syncLayoutToolbar();
  });
  document.getElementById(id).addEventListener("change", saveLayout);
});

document.getElementById("finishLayout").addEventListener("click", () => {
  document.getElementById("app").classList.remove("layout-editing");
  document.getElementById("layoutToolbar").classList.remove("open");
  document.getElementById("layoutToolbar").setAttribute("aria-hidden","true");
  paused = false;
  saveLayout();
  setToast("Screen layout saved");
});
document.getElementById("reopenSettings").addEventListener("click", () => {
  document.getElementById("app").classList.remove("layout-editing");
  document.getElementById("layoutToolbar").classList.remove("open");
  document.getElementById("layoutToolbar").setAttribute("aria-hidden","true");
  openSettings();
});
document.getElementById("resetLayout").addEventListener("click", () => {
  layoutState = {};
  saveLayout();
  syncLayoutToolbar();
  setToast("Layout reset");
});
document.getElementById("closeGuide").addEventListener("click", () => {
  document.getElementById("guideCard").classList.add("hidden");
});
document.getElementById("fullscreenBtn").addEventListener("click", async () => {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    else await document.exitFullscreen();
  } catch (_) {
    setToast("Fullscreen unavailable");
  }
});

document.getElementById("volume").addEventListener("input", e => {
  volume = e.target.value / 100;
  document.getElementById("volumeOutput").textContent = `${e.target.value}%`;
  if (ambientGain) ambientGain.gain.setTargetAtTime(volume * 0.018, audioCtx.currentTime, 0.08);
  if (musicGain) musicGain.gain.setTargetAtTime(volume * 0.07, audioCtx.currentTime, 0.08);
  initAudio(); tone(440,.08);
});
document.getElementById("quality").addEventListener("change", e => {
  resize();
  particles = [];
  const names = { low: "Eco mode", medium: "High mode", high: "Ultra 4K mode" };
  setToast(`${names[e.target.value]} enabled`);
});
function applyGraphicsStyle() {
  document.getElementById("app").classList.toggle("ps2-mode", graphicsStyle === "ps2");
  document.getElementById("visualStyle").value = graphicsStyle;
  resize();
  particles = [];
}
document.getElementById("visualStyle").addEventListener("change", event => {
  graphicsStyle = event.target.value === "ps2" ? "ps2" : "original";
  localStorage.setItem("echoGraphicsStyle", graphicsStyle);
  applyGraphicsStyle();
  setToast(graphicsStyle === "ps2" ? "PS2 retro look enabled" : "Original neon look restored");
});

const TERMS_VERSION = "1";
const termsModal = document.getElementById("termsModal");
const termsCheckbox = document.getElementById("termsAcceptedCheckbox");
const acceptTermsButton = document.getElementById("acceptTermsBtn");
let termsLanguage = localStorage.getItem("echoTermsLanguage") === "en" ? "en" : "ka";

function hasAcceptedTerms() {
  return localStorage.getItem("echoTermsAccepted") === TERMS_VERSION;
}

function syncTermsButton() {
  const accepted = hasAcceptedTerms();
  acceptTermsButton.disabled = !accepted && !termsCheckbox.checked;
  acceptTermsButton.textContent = termsLanguage === "ka"
    ? accepted ? "დახურვა" : "ვეთანხმები და გაგრძელება"
    : accepted ? "Close Terms" : "I Agree & Continue";
}

function applyTermsLanguage(language) {
  termsLanguage = language === "en" ? "en" : "ka";
  localStorage.setItem("echoTermsLanguage", termsLanguage);
  document.querySelectorAll("[data-terms-copy]").forEach(section => {
    section.hidden = section.dataset.termsCopy !== termsLanguage;
  });
  document.getElementById("termsSubtitle").textContent = termsLanguage === "ka" ? "თამაშამდე" : "BEFORE YOU PLAY";
  document.getElementById("termsTitle").textContent = termsLanguage === "ka" ? "გამოყენების პირობები" : "Terms of Use";
  document.getElementById("termsConsentKa").hidden = termsLanguage !== "ka";
  document.getElementById("termsConsentEn").hidden = termsLanguage !== "en";
  document.getElementById("termsLanguageKa").setAttribute("aria-pressed", String(termsLanguage === "ka"));
  document.getElementById("termsLanguageEn").setAttribute("aria-pressed", String(termsLanguage === "en"));
  syncTermsButton();
}

function openTerms() {
  termsCheckbox.checked = hasAcceptedTerms();
  syncTermsButton();
  termsModal.classList.add("open");
  termsModal.setAttribute("aria-hidden", "false");
}

function closeTerms() {
  termsModal.classList.remove("open");
  termsModal.setAttribute("aria-hidden", "true");
}

document.getElementById("termsLanguageKa").addEventListener("click", () => applyTermsLanguage("ka"));
document.getElementById("termsLanguageEn").addEventListener("click", () => applyTermsLanguage("en"));
applyTermsLanguage(termsLanguage);
if (hasAcceptedTerms()) closeTerms();
termsCheckbox.addEventListener("change", syncTermsButton);
acceptTermsButton.addEventListener("click", () => {
  if (!hasAcceptedTerms()) {
    if (!termsCheckbox.checked) return;
    try {
      localStorage.setItem("echoTermsAccepted", TERMS_VERSION);
    } catch (error) {
      setToast("Could not save agreement. Check browser storage and try again.");
      return;
    }
  }
  closeTerms();
});
document.getElementById("openTermsFromStart").addEventListener("click", openTerms);
document.getElementById("openTermsFromSettings").addEventListener("click", openTerms);

document.getElementById("startBtn").addEventListener("click", () => {  requestLandscape();
  initAudio();
  startAmbient();
  startMusic();
  randomizeHazards();
  document.getElementById("startOverlay").classList.add("hidden");
  running = true;
  lastTime = performance.now();
  tone(440,.2,"triangle");
  setToast("30 seconds. Begin");
});

document.getElementById("tutorialStart").addEventListener("click", () => {  requestLandscape();
  initAudio();
  startAmbient();
  startMusic();
  randomizeHazards();
  document.getElementById("tutorialModal").classList.remove("open");
  document.getElementById("tutorialModal").setAttribute("aria-hidden","true");
  document.getElementById("startOverlay").classList.add("hidden");
  running = true;
  lastTime = performance.now();
  tone(440,.25,"triangle");
  setToast("30 seconds. Start the heist!");
});

document.getElementById("replayBtn").addEventListener("click", () => {
  document.getElementById("winModal").classList.remove("open");
  restartAll();
});

document.getElementById("nextLevelBtn").addEventListener("click", () => {
  level++;
  resetWorldDifficulty();
  document.getElementById("winModal").classList.remove("open");
  restartAll();
  setToast(`Level ${level} started`);
});

document.getElementById("shareBtn").addEventListener("click", async () => {
  const text = `I assembled ${attempt - 1} echoes in Echo and ${treasureTaken ? "secured the treasure" : "continue the heist"}!`;
  const url = location.href;
  const shareModal = document.getElementById("shareModal");
  const message = `${text} ${url}`;
  document.getElementById("whatsappShare").href = `https://wa.me/?text=${encodeURIComponent(message)}`;
  document.getElementById("telegramShare").href = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  document.getElementById("messengerShare").href = `https://www.facebook.com/dialog/send?link=${encodeURIComponent(url)}&redirect_uri=${encodeURIComponent(url)}`;
  document.getElementById("instagramShare").href = `https://www.instagram.com/?next=${encodeURIComponent(url)}`;
  shareModal.classList.add("open");
  shareModal.setAttribute("aria-hidden","false");
  document.getElementById("nativeShare").style.display = navigator.share ? "flex" : "none";
});

function closeShareSheet() {
  const shareModal = document.getElementById("shareModal");
  shareModal.classList.remove("open");
  shareModal.setAttribute("aria-hidden","true");
}

document.getElementById("closeShare").addEventListener("click", closeShareSheet);
document.querySelector(".share-backdrop").addEventListener("click", closeShareSheet);

document.getElementById("nativeShare").addEventListener("click", async () => {
  if (!navigator.share) return;
  const text = `I assembled ${attempt - 1} echoes in Echo and ${treasureTaken ? "secured the treasure" : "continue the heist"}!`;
  try {
    await navigator.share({ title:"Echo - Time Runner", text, url:location.href });
  } catch (error) {
    if (error?.name !== "AbortError") setToast("Sharing unavailable");
  }
});

document.getElementById("copyShare").addEventListener("click", async () => {
  const text = `I assembled ${attempt - 1} echoes in Echo and ${treasureTaken ? "secured the treasure" : "continue the heist"}!`;
  const value = `${text} ${location.href}`;
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
    else {
      const copyField = document.createElement("textarea");
      copyField.value = value;
      copyField.style.position = "fixed";
      copyField.style.opacity = "0";
      document.body.appendChild(copyField);
      copyField.select();
      document.execCommand("copy");
      copyField.remove();
    }
    setToast("Link copied");
  } catch (_) {
    setToast("Could not copy link");
  }
});


document.getElementById("controlStyle").addEventListener("change", e => {
  const joystickMode = e.target.value === "joystick";
  document.getElementById("app").classList.toggle("controls-joystick", joystickMode);
  localStorage.setItem("echoControlStyle", e.target.value);
  resetJoystick();
  setToast(joystickMode ? "Virtual joystick enabled" : "Arrow buttons enabled");
});

const savedControlStyle = localStorage.getItem("echoControlStyle");
if (savedControlStyle) {
  document.getElementById("controlStyle").value = savedControlStyle;
  document.getElementById("app").classList.toggle("controls-joystick", savedControlStyle === "joystick");
}

document.getElementById("playerName").value = playerName;
document.getElementById("playerName").addEventListener("change", e => {
  playerName = e.target.value.trim().slice(0,18) || "Player";
  localStorage.setItem("echoPlayerName", playerName);
  e.target.value = playerName;
  updateAccountCard();
  renderLeaderboard();
  setToast("Player profile saved");
});

document.querySelectorAll(".avatar-choice").forEach(button => {
  button.classList.toggle("selected", button.dataset.avatar === playerAvatar && !playerAvatarImage);
  button.addEventListener("click", () => {
    playerAvatar = button.dataset.avatar;
    playerAvatarImage = "";
    localStorage.setItem("echoPlayerAvatar", playerAvatar);
    localStorage.removeItem("echoPlayerAvatarImage");
    document.querySelectorAll(".avatar-choice").forEach(choice => choice.classList.remove("selected"));
    button.classList.add("selected");
    updateAccountCard();
    setToast("Profile photo updated");
  });
});

document.getElementById("avatarUpload").addEventListener("change", event => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    setToast("Choose an image file");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const image = new Image();
    image.onload = () => {
      const size = 160;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext("2d");
      const scale = Math.max(size / image.width, size / image.height);
      const width = image.width * scale;
      const height = image.height * scale;
      context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
      playerAvatarImage = canvas.toDataURL("image/jpeg", 0.82);
      try {
        localStorage.setItem("echoPlayerAvatarImage", playerAvatarImage);
      } catch (_) {
        setToast("Photo is too large to save");
        return;
      }
      document.querySelectorAll(".avatar-choice").forEach(choice => choice.classList.remove("selected"));
      updateAccountCard();
      setToast("Profile photo uploaded");
    };
    image.src = reader.result;
  };
  reader.readAsDataURL(file);
});

document.getElementById("leaderboardBtn").addEventListener("click", () => {
  renderLeaderboard();
  document.getElementById("leaderboardModal").classList.add("open");
  document.getElementById("leaderboardModal").setAttribute("aria-hidden","false");
});
document.getElementById("closeLeaderboard").addEventListener("click", () => {
  document.getElementById("leaderboardModal").classList.remove("open");
  document.getElementById("leaderboardModal").setAttribute("aria-hidden","true");
});

updateAccountCard();
applyAllLayout();
applyGraphicsStyle();
customMap = decodeSharedMap();
resetWorldDifficulty();

document.addEventListener("visibilitychange", () => {
  if (document.hidden && running) {
    paused = true;
  } else if (!document.hidden && !settingsModal.classList.contains("open")) {
    paused = false;
  }
});
