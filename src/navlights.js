// Навигационные огни яхты и самолёта (Emissive): светящийся «камешек» с цветом ярче белого -- его подхватывает
// свечение (post.js) и даёт мягкий ореол, -- и ореол постоянного размера на экране, чтобы ночью огонь был виден за
// километры, как настоящий. Днём огни горят слабо (солнце их перебивает), в сумерки и ночью -- в полную силу.
// Проблесковые: маяк (красная вспышка раз в секунду) и стробы (двойная белая вспышка).
import * as THREE from 'three';
import { ENV } from './world.js';

let glowTex = null;
function halo() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); glowTex = new THREE.CanvasTexture(c); return glowTex;
}

// color -- цвет огня; r -- радиус «стекла», м; size -- ореол в долях высоты экрана; mode: 'steady' | 'beacon' | 'strobe'
export function navLight(color, { r = 0.05, size = 0.03, mode = 'steady', power = 6, phase = 0 } = {}) {
  const base = new THREE.Color(color), g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color: base.clone().multiplyScalar(power), fog: false });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), m); bulb.castShadow = false; g.add(bulb);
  const sm = new THREE.SpriteMaterial({ map: halo(), color: base, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false, fog: false });
  const sp = new THREE.Sprite(sm); sp.scale.setScalar(size); g.add(sp);
  g.userData.nav = { base, m, sm, sp, size, mode, power, phase };
  return g;
}

// k -- общий множитель (0 -- огни выключены); t -- время, с
export function updateLights(list, t, k = 1) {
  const day = ENV.uDay.value, dusk = 1 - Math.min(1, Math.max(0, day)); // 0 днём, 1 ночью
  for (const o of list) { const L = o.userData.nav; let on = 1;
    if (L.mode === 'beacon') { const f = (t + L.phase) % 1.1; on = f < 0.12 ? 1 : 0; }
    else if (L.mode === 'strobe') { const f = (t + L.phase) % 1.3; on = f < 0.05 || (f > 0.16 && f < 0.21) ? 1 : 0; }
    const I = k * on, glow = L.mode === 'steady' ? 0.25 + 0.75 * dusk : 0.7 + 0.3 * dusk; // вспышка видна и днём
    L.m.color.copy(L.base).multiplyScalar(0.25 + L.power * I * (0.35 + 0.65 * dusk));
    L.sm.opacity = I * glow; L.sp.visible = I > 0.01; L.sp.scale.setScalar(L.size * (0.7 + 0.6 * dusk)); }
}
