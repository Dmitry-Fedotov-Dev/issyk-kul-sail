// Достопримечательности: настоящие места котловины в настоящих точках (sightdata.js). Видны с воды и с воздуха,
// опознаются в подзорную трубу (spyglass.js), засчитываются, когда подойдёшь, подплывёшь или пролетишь низко рядом.
// Посещение -- карточка с коротким фактом и запись в журнал; три района дают по достижению.
// Модели -- простые объёмы плоскими цветами: контур и штриховку даёт комикс-обработка (post.js), как у причала.
import * as THREE from 'three';
import { SIGHTS, AREAS } from './sightdata.js';

const R_EARTH = 14866000; // как CURVE в world.js: вдали предметы опускаются вместе с рельефом
const SHOW = 26000; // дальше модели не рисуются (в окуляре они и так меньше пикселя)

const mats = new Map(); const lam = (c, o = {}) => { const k = c + JSON.stringify(o); if (!mats.has(k)) mats.set(k, new THREE.MeshLambertMaterial({ color: c, flatShading: true, ...o })); return mats.get(k); };
function add(g, geo, c, x, y, z, o = {}) { const m = new THREE.Mesh(geo, c.isMaterial ? c : lam(c)); m.position.set(x, y, z); if (o.ry) m.rotation.y = o.ry; if (o.rx) m.rotation.x = o.rx; if (o.rz) m.rotation.z = o.rz; if (o.s) m.scale.set(...o.s); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; }
const box = (w, h, d) => { const b = new THREE.BoxGeometry(w, h, d); b.translate(0, h / 2, 0); return b; };
const cyl = (r0, r1, h, n = 12) => { const b = new THREE.CylinderGeometry(r1, r0, h, n); b.translate(0, h / 2, 0); return b; };
const cone = (r, h, n = 4) => { const b = new THREE.ConeGeometry(r, h, n); b.translate(0, h / 2, 0); return b; };
function onion(r, h) { const p = []; for (let i = 0; i <= 10; i++) { const t = i / 10; p.push(new THREE.Vector2(r * (t < 0.55 ? Math.sin((t / 0.55) * Math.PI * 0.62) * 1.08 : (1 - (t - 0.55) / 0.45) ** 1.4 * 0.95), t * h)); } return new THREE.LatheGeometry(p, 12); }
function pagodaRoof(w, h, lift) { // скат с загнутыми углами: четыре угла приподняты -- силуэт пагоды
  const g = new THREE.ConeGeometry(w * 0.72, h, 4, 1, true); g.rotateY(Math.PI / 4); const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setY(i, p.getY(i) + lift); g.translate(0, h / 2, 0); g.computeVertexNormals(); return g; }
let rs = 11; const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647;

// рисунок на камне: горный козёл с дугой рогов, олень, охотник -- светлые выбоины на тёмном «загаре» валуна
function glyphTex() { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#4a3f38'; x.fillRect(0, 0, 256, 256); for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(${rnd() < 0.5 ? '30,24,20' : '110,96,84'},0.25)`; x.fillRect(rnd() * 256, rnd() * 256, 2, 2); }
  x.strokeStyle = '#d9c7a6'; x.lineWidth = 5; x.lineCap = 'round';
  const ibex = (cx, cy, s) => { x.beginPath(); x.moveTo(cx - 22 * s, cy); x.lineTo(cx + 18 * s, cy); for (const dx of [-18, -10, 10, 16]) { x.moveTo(cx + dx * s, cy); x.lineTo(cx + dx * s, cy + 16 * s); } x.moveTo(cx + 18 * s, cy); x.lineTo(cx + 24 * s, cy - 10 * s);
    x.moveTo(cx + 22 * s, cy - 10 * s); x.quadraticCurveTo(cx - 6 * s, cy - 40 * s, cx - 12 * s, cy - 8 * s); x.moveTo(cx - 22 * s, cy); x.lineTo(cx - 26 * s, cy - 6 * s); x.stroke(); };
  ibex(70, 80, 1.2); ibex(180, 170, 1); ibex(170, 60, 0.8);
  x.beginPath(); x.moveTo(60, 200); x.lineTo(60, 160); x.moveTo(48, 172); x.lineTo(72, 172); x.moveTo(60, 200); x.lineTo(50, 222); x.moveTo(60, 200); x.lineTo(70, 222); x.arc(60, 152, 7, 0, 6.3); x.moveTo(74, 172); x.lineTo(104, 160); x.stroke(); // охотник с луком
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
function mantraTex() { const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d'); x.fillStyle = '#6d625a'; x.fillRect(0, 0, 256, 128);
  x.fillStyle = '#efe4c8'; x.font = 'bold 44px serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('ༀ་མ་ཎི་པ་དྨེ་ཧཱུྃ', 128, 64); // ом мани падме хум (если шрифта нет -- останутся штрихи-«буквы»)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }

// ---------- модели (метры; ось -Z -- от склона к воде/улице: группа разворачивается фасадом вниз по склону) ----------
const MODELS = {
  ruh(g) { // пять белых часовен в ряд вдоль берега, у каждой -- свой верх
    const W = 0xf4f1ea, roofs = [(x) => add(g, new THREE.SphereGeometry(3.4, 12, 8, 0, 6.3, 0, 1.6), 0xe9e4d8, x, 8, 0), (x) => add(g, cone(3.6, 9, 4), 0xd9d2c4, x, 8, 0, { ry: Math.PI / 4 }),
      (x) => add(g, onion(3, 7), 0xe8c45a, x, 8, 0), (x) => add(g, cone(4.2, 4, 4), 0xc9b9a0, x, 8, 0, { ry: Math.PI / 4 }), (x) => { add(g, cyl(2.6, 2.6, 2.2, 12), W, x, 8, 0); add(g, cone(2.8, 3, 12), 0xe8c45a, x, 10.2, 0); }];
    for (let i = 0; i < 5; i++) { const x = (i - 2) * 16; add(g, box(8, 8, 8), W, x, 0, 0); add(g, box(2.4, 4.4, 0.4), 0x5b4a3a, x, 0, -4.05); roofs[i](x); }
    add(g, box(76, 0.6, 22), 0xd8cfbf, 0, -0.3, 0); // площадь
    add(g, box(2, 6, 2), 0x8c8378, 0, 0, -18); add(g, box(3.5, 1.6, 1.4), 0x6b5038, 0, 6, -18); // постамент с конём у воды
  },
  petro(g) { const tex = glyphTex(), rock = new THREE.MeshLambertMaterial({ color: 0x8a7a6c, flatShading: true }), art = new THREE.MeshLambertMaterial({ map: tex, flatShading: true });
    for (let i = 0; i < 46; i++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 110, s = 0.9 + rnd() * 2.6, geo = new THREE.IcosahedronGeometry(s, 0);
      add(g, geo, i % 3 === 0 ? art : rock, Math.cos(a) * r, s * 0.35, Math.sin(a) * r, { s: [1.3 + rnd() * 0.5, 0.8 + rnd() * 0.4, 1 + rnd() * 0.5], ry: rnd() * 6, rx: rnd() * 0.5 }); }
    add(g, new THREE.IcosahedronGeometry(4, 0), art, 0, 1.4, 0, { s: [1.5, 0.9, 1.2], ry: 0.6 }); // большой камень с охотой
  },
  hippo(g, h0, H) { // овальная беговая дорожка по рельефу, белые бровки, трибуна
    const A = 260, B = 120, N = 96, pos = [], idx = [], rail = [];
    for (let i = 0; i <= N; i++) { const t = (i / N) * 6.283; for (const k of [0.9, 1]) { const x = Math.cos(t) * A * k, z = Math.sin(t) * B * k; pos.push(x, H(x, z) - h0 + 0.35, z); } }
    for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, lam(0xb48a5e, { side: THREE.DoubleSide, flatShading: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })); m.receiveShadow = true; g.add(m);
    const post = box(0.25, 1.2, 0.25); for (let i = 0; i < N; i += 2) for (const k of [0.9, 1]) { const t = (i / N) * 6.283, x = Math.cos(t) * A * k, z = Math.sin(t) * B * k; rail.push([x, H(x, z) - h0, z]); }
    const im = new THREE.InstancedMesh(post, lam(0xffffff), rail.length), d = new THREE.Object3D(); rail.forEach(([x, y, z], i) => { d.position.set(x, y, z); d.updateMatrix(); im.setMatrixAt(i, d.matrix); }); g.add(im);
    const sy = H(0, -B - 20) - h0; add(g, box(90, 6, 12), 0xe6e0d4, 0, sy, -B - 22); add(g, box(92, 0.8, 16), 0x2f6fb4, 0, sy + 9, -B - 22); for (const x of [-44, 0, 44]) add(g, box(0.8, 3, 0.8), 0xe6e0d4, x, sy + 6, -B - 16); // трибуна с синим навесом
  },
  przh(g) { // гранитная скала-постамент с крестом, на вершине -- бронзовый орёл с распахнутыми крыльями
    add(g, box(9, 1, 9), 0x8d8a84, 0, 0, 0); add(g, box(6, 8, 5), 0x6f6a66, 0, 1, 0); add(g, box(4.4, 2.6, 4), 0x6f6a66, 0, 9, 0);
    add(g, box(0.5, 2.6, 0.2), 0xe2d7b8, 0, 3.2, -2.55); add(g, box(1.6, 0.5, 0.2), 0xe2d7b8, 0, 4.7, -2.55); // крест на лицевой грани
    const br = 0x5a4a2c; add(g, new THREE.SphereGeometry(0.9, 8, 6), br, 0, 12.4, 0, { s: [1, 1.2, 1.4] }); add(g, cone(0.35, 1, 6), br, 0, 13.2, -0.9, { rx: -1.2 });
    for (const s of [-1, 1]) add(g, box(3.2, 0.25, 1.4), br, s * 1.9, 12.6, 0, { rz: s * 0.45 });
    for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283; add(g, cone(0.8, 1.6, 6), 0x2f5a2f, Math.cos(a) * 9, 0, Math.sin(a) * 9); } // ели вокруг
  },
  trinity(g) { // деревянный собор: сруб крестом, зелёные кровли, пять луковиц и колокольня
    const wood = 0x8a5a32, roof = 0x3e8a5a, gold = 0xe2b64a;
    add(g, box(14, 8, 26), wood, 0, 0, 0); add(g, box(26, 8, 12), wood, 0, 0, 2); add(g, cone(10.5, 5, 4), roof, 0, 8, 0, { ry: Math.PI / 4, s: [1, 1, 1.8] }); add(g, cone(10.5, 5, 4), roof, 0, 8, 2, { ry: Math.PI / 4, s: [1.8, 1, 0.8] });
    add(g, cyl(3, 3, 5, 8), wood, 0, 12, 2); add(g, onion(3.2, 6), roof, 0, 17, 2); add(g, cyl(0.15, 0.15, 2.5, 4), gold, 0, 23, 2);
    for (const [x, z] of [[-6, -3], [6, -3], [-6, 7], [6, 7]]) { add(g, cyl(1.4, 1.4, 3, 8), wood, x, 9.5, z); add(g, onion(1.6, 3.4), roof, x, 12.5, z); }
    add(g, box(6, 14, 6), wood, 0, 0, -15); add(g, cone(4.4, 5, 4), roof, 0, 14, -15, { ry: Math.PI / 4 }); add(g, onion(1.4, 3), gold, 0, 19, -15); // колокольня у входа
  },
  mosque(g) { // зал под многоярусной крышей и трёхъярусный минарет-пагода; красное дерево и зелёные скаты
    const red = 0xa8392c, roof = 0x3f6e58, wood = 0x7a4d2a;
    add(g, box(16, 6, 24), red, 0, 0, 4); add(g, pagodaRoof(26, 4, 1.2), roof, 0, 6, 4, { s: [1, 1, 1.45] }); add(g, pagodaRoof(18, 3, 0.9), roof, 0, 9, 4, { s: [1, 1, 1.45] });
    add(g, box(8, 5, 8), wood, 0, 0, -12); add(g, pagodaRoof(13, 2.2, 0.8), roof, 0, 5, -12); add(g, box(5, 3.6, 5), wood, 0, 6.4, -12); add(g, pagodaRoof(9, 2, 0.7), roof, 0, 10, -12);
    add(g, box(3, 2.6, 3), wood, 0, 11.4, -12); add(g, pagodaRoof(6, 2.4, 0.5), roof, 0, 14, -12); add(g, cyl(0.12, 0.12, 2, 4), 0xe2b64a, 0, 16.2, -12);
    for (let i = 0; i < 8; i++) add(g, cone(1.2, 6, 6), 0x3d6b3d, -14 + (i % 2) * 28, 0, -10 + i * 4); // тополя двора
  },
  bulls(g) { // семь красных скал-«быков» в ряд: тупые лбы, рыжий песчаник с тёмными полосами
    for (let i = 0; i < 7; i++) { const s = 34 + rnd() * 22, x = (i - 3) * 62 + (rnd() - 0.5) * 14, geo = new THREE.DodecahedronGeometry(s, 0);
      add(g, geo, i % 2 ? 0xb0442c : 0xc2552f, x, s * 0.45 - 12, (rnd() - 0.5) * 30, { s: [0.75, 1.15 + rnd() * 0.3, 1], ry: rnd() * 3, rz: (rnd() - 0.5) * 0.3 });
      add(g, new THREE.DodecahedronGeometry(s * 0.6, 0), 0x8f3623, x + 8, s * 0.25 - 14, 20, { s: [1, 0.8, 1], ry: rnd() * 3 }); }
    for (let i = 0; i < 26; i++) add(g, cone(4, 16 + rnd() * 10, 6), 0x2e5a34, (rnd() - 0.5) * 520, -2, 60 + rnd() * 80); // ельник у подножия
  },
  lighthouse(g, h0, H, sight) { // бело-красная башня с фонарём; огонь -- вспышками, ночью видно издалека
    for (let i = 0; i < 6; i++) add(g, cyl(2.4 - i * 0.22, 2.2 - i * 0.22, 3, 12), i % 2 ? 0xd23b2a : 0xf4f1ea, 0, i * 3, 0);
    add(g, cyl(1.6, 1.6, 0.4, 12), 0x333333, 0, 18, 0); add(g, cyl(1, 1, 1.8, 8), 0xfff2b0, 0, 18.4, 0); add(g, cone(1.5, 1.6, 12), 0xd23b2a, 0, 20.2, 0); add(g, box(4, 2.4, 3), 0xf4f1ea, 4, 0, 0);
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), rg = x.createRadialGradient(32, 32, 0, 32, 32, 32); rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.25, 'rgba(255,240,190,0.6)'); rg.addColorStop(1, 'rgba(255,220,150,0)'); x.fillStyle = rg; x.fillRect(0, 0, 64, 64);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), opacity: 0, color: 0xffe9a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    glow.position.set(0, 19.3, 0); glow.scale.set(10, 10, 1); g.add(glow); sight.glow = glow;
  },
  skazka(g) { // гряды и башенки разноцветных глин: красные, рыжие, жёлтые слои, острые гребни -- «замки» и «драконы»
    const cols = [0xb3452f, 0xd2763a, 0xe2b25a, 0xc85a36, 0x9c3a2a];
    for (let i = 0; i < 34; i++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 260, h = 14 + rnd() * 40, w = 8 + rnd() * 18, x = Math.cos(a) * r, z = Math.sin(a) * r;
      for (let k = 0; k < 3; k++) add(g, cone(w * (1 - k * 0.25), h * (0.5 - k * 0.1), 5 + (i % 3)), cols[(i + k) % 5], x, -4 + k * h * 0.28, z, { ry: rnd() * 6 }); }
  },
  tamga(g) { const m = new THREE.MeshLambertMaterial({ map: mantraTex() }), rock = lam(0x7a6e66);
    add(g, new THREE.DodecahedronGeometry(2.6, 0), rock, 0, 1.3, 0, { s: [1.5, 1, 1.2], ry: 0.4 }); add(g, new THREE.PlaneGeometry(3.4, 1.7), m, 0, 2.2, -2.85, { ry: Math.PI }); // надпись к тропе
    for (let i = 0; i < 6; i++) { add(g, cyl(0.04, 0.04, 2.4, 4), 0x5a4a3a, -5 + i * 2, 0, -4); add(g, box(1.6, 0.5, 0.02), [0x2f6fd0, 0xf4f1ea, 0xd23b2a, 0x3f9a4f, 0xe8c43a][i % 5], -4.2 + i * 2, 2, -4); } // молитвенные флажки
  },
};

export function makeSights({ G, scene, camera, store, toast, audio, ach, $ }) {
  const H = (x, y) => Math.max(G.h(x, y), G.hVis ? G.hVis(x, y) : -1e9), list = [], seen = new Set(store.get('sights') || []); // высота -- большая из расчётной и нарисованной: вдали они расходятся на метры, и модель не должна уйти под землю
  for (const s0 of SIGHTS) { const s = { ...s0 };
    // вдали рельеф -- сетка 600 м, и береговая точка OSM может оказаться «в озере»: ставим на ближайшую сушу
    const dry = (x, y) => Math.min(G.h(x, y), G.hVis ? G.hVis(x, y) : 1e9) > 3; // суша и по расчёту, и по рисунку
    if (!dry(s.X, s.Y)) { let best = null; for (let r = 50; r <= 3000 && !best; r += 50) for (let a = 0; a < 6.283; a += 0.13) { const x = s.X + Math.cos(a) * r, y = s.Y + Math.sin(a) * r; if (dry(x, y)) { best = [x, y]; break; } } if (best) [s.X, s.Y] = best; }
    const g = new THREE.Group(), h0 = H(s.X, s.Y); g.userData.h0 = h0;
    // фасадом вниз по склону: к воде или к улице
    const e = 40, dx = H(s.X + e, s.Y) - H(s.X - e, s.Y), dy = H(s.X, s.Y + e) - H(s.X, s.Y - e), fall = Math.hypot(dx, dy) > 0.5 ? Math.atan2(dx, -dy) : 0;
    const sight = { ...s, g, h0 };
    MODELS[s.model](g, h0, (lx, lz) => { const c = Math.cos(fall), sn = Math.sin(fall); return H(s.X + lx * c + lz * sn, s.Y + lx * sn - lz * c); }, sight);
    g.position.set(s.X, h0 - 0.4, -s.Y); g.rotation.y = fall; g.visible = false; scene.add(g); list.push(sight); }

  // карточка с фактом: бумага и тушь, как в инструктажах; держится 8 секунд или до клика
  const card = document.createElement('div'); card.id = 'sightcard';
  card.style.cssText = 'position:fixed;left:50%;top:13%;transform:translateX(-50%);max-width:min(560px,88vw);padding:12px 18px 14px;background:#f1e4c3;color:#1c1712;border:3px solid #1c1712;border-radius:10px;box-shadow:4px 4px 0 #1c1712;font:15px/1.4 Georgia,serif;z-index:30;opacity:0;transition:opacity .4s;pointer-events:auto;cursor:pointer';
  document.body.appendChild(card); let cardT = 0; card.onclick = () => { cardT = 0; card.style.opacity = 0; };
  function show(s, first) { card.innerHTML = `<div style="font:800 12px Arial,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#d6402b">${first ? 'Новое место · ' : ''}${AREAS[s.area]} · ${seen.size}/${list.length}</div><div style="font:800 19px Arial,sans-serif;margin:2px 0 4px">${s.name}</div>${s.fact}`;
    card.style.opacity = 1; cardT = 8; }

  function visit(s) { const first = !seen.has(s.id); if (first) { seen.add(s.id); store.set('sights', [...seen]); audio.spyFound ? audio.spyFound(2) : audio.chime && audio.chime(); }
    show(s, first); if (!first) return;
    ach('sg_first'); for (const a of Object.keys(AREAS)) if (list.filter((q) => q.area === a).every((q) => seen.has(q.id))) ach('sg_' + a); if (seen.size >= list.length) ach('sg_all');
  }

  let near = null; // место, у которого сейчас стоим: второй раз карточка всплывает, только если отошли и вернулись
  function update(dt) {
    if (cardT > 0) { cardT -= dt; if (cardT <= 0) card.style.opacity = 0; }
    const cx = camera.position.x, cy = -camera.position.z, cz = camera.position.y, night = G.night ? 1 : 0, t = G.t || 0; let here = null;
    for (const s of list) { const d = Math.hypot(s.X - cx, s.Y - cy); s.g.visible = d < SHOW;
      if (!s.g.visible) continue; s.g.position.y = s.h0 - 0.4 - d * d / R_EARTH; // опускание из-за кривизны -- как у рельефа под моделью
      if (s.glow) { const blink = Math.pow(Math.max(0, Math.sin(t * 2.1)), 8); s.glow.material.opacity = (0.25 + 0.75 * night) * blink; const k = Math.min(60, 8 + d * 0.004); s.glow.scale.set(k, k, 1); }
      if (G.mode !== 'menu' && d < s.r && cz - H(cx, cy) < 400) here = s; }
    if (here && here !== near) visit(here); near = here;
  }
  // цели для подзорной трубы: точка -- середина модели
  const spy = () => list.map((s) => ({ id: 'sg:' + s.id, cat: 'Достопримечательности', name: s.name, X: s.X, Y: s.Y, y: s.h0 + Math.min(40, s.size * 0.15), size: s.size, rare: 2, far: 22000 }));
  const html = () => Object.entries(AREAS).map(([a, n]) => `<div class="ja coll"><b>${n}</b><span>${list.filter((s) => s.area === a).map((s) => (seen.has(s.id) ? s.name : '???')).join(' · ')}</span></div>`).join('');
  // старт из меню у достопримечательности: лодка -- в ближайшей воде; если место далеко от берега (Каракол, ущелья),
  // Дымок сразу стоит пешком в 60 м от него, лицом к нему, а лодка ждёт у берега
  function startFor(s) {
    let w = null; for (let r = 60; r <= 30000 && !w; r += r < 2000 ? 40 : 150) { const n = Math.max(24, Math.min(160, Math.round(r / 25))); for (let k = 0; k < n; k++) { const a = (k / n) * 6.283, x = s.X + Math.cos(a) * r, y = s.Y + Math.sin(a) * r; if (G.h(x, y) < -3) { w = { X: x, Y: y, r }; break; } } }
    if (!w) return null; const at = { X: w.X, Y: w.Y, land: false, label: `у «${s.name}»`, sight: s.id };
    if (w.r > 700) { const dx = w.X - s.X, dy = w.Y - s.Y, L = Math.hypot(dx, dy); let fx = s.X + (dx / L) * 60, fy = s.Y + (dy / L) * 60;
      for (let k = 0; k < 20 && G.h(fx, fy) < 1; k++) { fx -= (dx / L) * 5; fy -= (dy / L) * 5; } at.foot = { X: fx, Y: fy, th: Math.atan2(s.X - fx, s.Y - fy) }; }
    return at; }
  return { update, spy, html, list, seen, startFor, _visit: visit };
}
