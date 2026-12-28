// Як-130 -- учебно-боевой самолёт, на нём учат будущих лётчиков-истребителей (Армавир, Борисоглебск).
// Физика -- точечная масса с ориентацией (базис: f -- вектор скорости, u -- «вверх» кабины, r -- правое крыло).
// Это даёт настоящую петлю, бочку, боевой разворот без особых случаев. Мир: X -- восток, Y -- север, Z -- вверх.
//
// Философия управления та же, что у яхты («паруса подбирает экипаж»): лётчик задаёт намерение, рутину делает
// автоматика, как у настоящей СДУ Як-130:
//  * Телефон: один джойстик. Отклонил -- ручка;
//    двойной тап по джойстику -- максимал, пока палец на джойстике. На полосе: потянул на себя -- разбег и отрыв.
//  * ← → -- крен. Отпустил -- самолёт сам выводит в горизонт крыла (кроме случая, когда тянешь ручку -- петля
//    не должна разваливаться на вершине).
//  * ↓ -- ручку на себя (перегрузка, нос вверх), ↑ -- от себя. Отпустил -- автомат держит угол наклона траектории,
//    а в крене сам добирает перегрузку на координированный вираж -- высота в развороте не теряется.
//  * Тягу держит автомат (650 км/ч). Пробел -- «максимал», Shift -- малый газ и щитки.
//  * Ограничитель перегрузки (+8/-3) и сваливания -- ручку «до упора» тянуть безопасно, но скорость тает.
export const YAK = {
  m: 7250, Vs: 52, Vr: 58, Vmax: 295, nMax: 8, nMin: -3, // сваливание ~190 км/ч, отрыв ~210, максимум ~1060
  T: 13.8,         // тяга на максимале, м/с^2 (две АИ-222-25 по 2500 кгс) x2 -- игровая мощь
  cd: 6.9 / (295 * 295), ki: 5200, // сопротивление: вредное ~V^2, индуктивное ~n^2/V^2 -- в глубоком вираже скорость тает
  roll: 6.0,       // предельная угловая скорость крена, рад/с (бочка ~1 с) -- на малой скорости рули вялые
  cruise: 180,     // автомат тяги: 650 км/ч
};
const g = 9.81, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const rot = (v, k, a) => { const c = Math.cos(a), s = Math.sin(a), kv = cross(k, v), kd = dot(k, v); return [v[0] * c + kv[0] * s + k[0] * kd * (1 - c), v[1] * c + kv[1] * s + k[1] * kd * (1 - c), v[2] * c + kv[2] * s + k[2] * kd * (1 - c)]; };
const W = [0, 0, 1];

// Корпус Як-130 точками (вперёд, вправо, вверх) от точки касания колёс Z -- по модели jetmodel.js (она нарисована
// на 1.8 м выше Z): нос, низ фюзеляжа, сопла, законцовки крыла, стабилизатор, верх киля. Касание засчитывается, когда
// поверхности (земли или воды с волнами) коснулась любая из них, а не воображаемая точка под самолётом
const HULL = [[5.95, 0, 1.8], [4.0, 0, 1.35], [2.0, 0, 1.17], [0, 0, 1.14], [-2.6, 0, 1.22], [-4.4, 0, 1.4], [-5.7, 0.72, 1.4], [-5.7, -0.72, 1.4],
  [0, 2.0, 1.95], [0, -2.0, 1.95], [-1.7, 5.4, 1.98], [-1.7, -5.4, 1.98], [-4.7, 2.5, 1.75], [-4.7, -2.5, 1.75], [-5.4, 0, 4.5]];
const WHEELS = [[3.6, 0, 0], [-0.9, 1.35, 0], [-0.9, -1.35, 0]];
export class Jet {
  constructor() { this.reset(0, 0, 0, 0, 'ground'); }
  // th -- курс (0 -- на север, по часовой), mode: 'ground' (на полосе) или 'air'
  reset(X, Y, Z, th, mode = 'ground', V = 0) {
    Object.assign(this, { X, Y, Z, V, mode, thr: 0, n: 1, gear: mode === 'ground', brake: false, max: false, t: 0, stall: false, pull: false, gpws: false, nPeak: 0, p: 0, aoa: 0, buf: 0, q: 1, onRwy: mode === 'ground' });
    this.f = [Math.sin(th), Math.cos(th), 0]; this.u = [0, 0, 1]; this.r = cross(this.f, this.u);
  }
  get th() { return Math.atan2(this.f[0], this.f[1]); }                       // курс
  get gamma() { return Math.asin(clamp(this.f[2], -1, 1)); }                  // наклон траектории
  get phi() { return Math.atan2(-dot(this.r, W), dot(this.u, W)); }
  get vz() { return this.V * this.f[2]; }
  get mach() { return this.V / 335; }
  // ctl: { roll -1..1, pitch -1..1 (+ на себя), max, brake, auto: {Vset, gear} }; h(X,Y) -- рельеф; rwy(X,Y) -- на полосе ли
  step(dt, ctl, h, rwy = () => false) {
    const P = YAK; this.t += dt; const roll = clamp(ctl.roll || 0, -1, 1), pitch = clamp(ctl.pitch || 0, -1, 1);
    this.max = !!ctl.max; this.brake = !!ctl.brake;
    // тяга: максимал -- кнопкой, иначе автомат держит скорость; на земле без газа стоим
    const Vset = ctl.Vset || P.cruise, auto = clamp(0.35 + (Vset - this.V) * 0.03, 0.05, 1);
    const thrW = this.brake ? 0.02 : this.max ? 1 : this.mode === 'ground' ? (this.V > 3 || ctl.go ? 1 : 0) : auto;
    this.thr += (thrW - this.thr) * Math.min(1, dt * (thrW > this.thr ? 2.4 : 1.8)); // двигатель раскручивается быстро -- газ чувствуется сразу
    if (this.mode === 'ground') return this.ground(dt, roll, pitch, h, rwy, ctl.wind);
    if (this.mode === 'slide') return this.slide(dt, h, rwy);
    if (this.mode !== 'air') return;
    // ---- в воздухе ----
    const sig = Math.exp(-(this.Z + 1601) / 9500); this.sig = sig; // плотность воздуха: Иссык-Куль -- 1601 м над морем, на 12 км её меньше трети
    const cg = Math.sqrt(Math.max(0, 1 - this.f[2] * this.f[2])), uw = dot(this.u, W);
    // автомат: держит наклон траектории, в крене добирает перегрузку на вираж (до 75° крена)
    let n0 = uw > 0.26 * cg ? (cg * cg) / uw : uw; n0 = clamp(n0, -1, 4);
    // автомат выравнивания: шасси выпущено, до земли меньше 12 м, ручку не трогают -- гасит снижение к касанию ~1 м/с
    if (this.gear && (this.agl ?? 99) < 12 && Math.abs(pitch) < 0.05 && this.f[2] < 0) { const want = -0.8 - (this.agl ?? 0) * 0.15; n0 += clamp((want - this.vz) * 0.25, -0.5, 1.2); }
    // защита по скорости: держать набор, когда скорость тает к сваливанию, автомат не станет -- плавно опустит нос
    if (this.f[2] > 0 && this.V < P.Vs * 1.6 && Math.abs(pitch) < 0.05) n0 -= (P.Vs * 1.6 - this.V) / P.Vs * 1.2 * cg;
    let n = pitch >= 0 ? n0 + pitch * (P.nMax - n0) : n0 + -pitch * (P.nMin - n0);
    const nAero = (this.V / P.Vs) ** 2 * sig / 0.84; this.stall = nAero < Math.abs(n0) * 0.95 && this.V < P.Vs * 1.05; // меньше скорости сваливания -- крыло не держит
    n = clamp(n, -nAero * 0.6, nAero); n = clamp(n, P.nMin, P.nMax);
    // контакт с воздухом: перегрузка нарастает за доли секунды (самолёт «опирается» на воздух), быстрее на большой скорости
    const q = clamp((this.V / 140) ** 2 * sig / 0.84, 0.25, 1.6); this.q = q;
    this.n = (this.n ?? 1) + (n - (this.n ?? 1)) * Math.min(1, dt * (5 + 5 * Math.min(1, q))); n = this.n; this.nPeak = Math.max(this.nPeak, n); this.pull = pitch > 0.5;
    // угол атаки: нос выше вектора скорости тем сильнее, чем больше перегрузка и меньше скорость; у предела крыла -- тряска
    const lim = Math.max(0.6, nAero), aw = clamp(0.3 * n / lim, -0.12, 0.36); this.aoa = (this.aoa || 0) + (aw - (this.aoa || 0)) * Math.min(1, dt * 8);
    this.buf = clamp((Math.abs(n) / lim - 0.78) / 0.22, 0, 1) * (pitch > 0.2 || this.stall ? 1 : 0.4) + (this.stall ? 0.6 : 0);
    // крен: ручкой -- до 3.2 рад/с; отпустил -- автомат выводит крылья в горизонт (если не тянешь петлю)
    let p; const phi = this.phi;
    const ra = clamp(0.35 + 0.65 * q, 0.35, 1.15); // эффективность элеронов -- от скоростного напора
    if (Math.abs(roll) > 0.05) p = roll * P.roll * ra; else if (pitch > 0.4 || cg < 0.3) p = 0; else p = clamp(-phi * 2.6, -2, 2);
    // инерция крена: разгон и останов вращения за ~0.1 с -- крыло «врезается» в воздух, а не щёлкает
    p = (this.p || 0) + (p - (this.p || 0)) * Math.min(1, dt * (8 + 6 * Math.min(1, q)));
    this.u = rot(this.u, this.f, p * dt); this.p = p;
    // силы: тяга и сопротивление -- по скорости, подъёмная -- по u, вес -- вниз
    const ind = P.ki * n * n / Math.max(this.V * this.V * sig / 0.84, 400), drag = P.cd * sig / 0.84 * this.V * this.V * (this.brake ? 2.6 : 1) + ind + (this.gear ? 0.0012 * this.V * this.V * 0.06 : 0);
    const al = P.T * Math.pow(sig / 0.84, 0.7) * this.thr * (this.max ? 1.25 : 1) - drag, v = [this.f[0] * this.V, this.f[1] * this.V, this.f[2] * this.V];
    for (let k = 0; k < 3; k++) v[k] += (this.f[k] * al + this.u[k] * n * g - W[k] * g) * dt;
    this.V = Math.hypot(v[0], v[1], v[2]); this.f = norm(v);
    // сваливание: нос опускается сам (флюгер), крылья покачивает
    if (this.stall) { this.f = norm([this.f[0], this.f[1], this.f[2] - dt * 0.6]); }
    this.u = norm(this.u.map((x, k) => x - this.f[k] * dot(this.u, this.f))); this.r = cross(this.f, this.u);
    // ветер: самолёт летит в движущемся воздухе -- его сносит, а с высотой ветер сильнее (у гребней -- вдвое);
    // у земли и над хребтами в сильный ветер -- болтанка (короткие толчки по перегрузке и крену)
    const wd = ctl.wind || null; let wx = 0, wy = 0;
    if (wd) { const k = 1 + Math.min(1.6, Math.max(0, this.Z) / 1800); wx = wd.sx * k; wy = wd.sy * k;
      const ws = Math.hypot(wd.sx, wd.sy), low = Math.max(0, 1 - (this.agl ?? 999) / 900), mtn = Math.min(1, Math.max(0, h(this.X, this.Y)) / 1500);
      const tb = ws * 0.018 * (0.25 + low + 0.8 * mtn); this.tb = tb;
      if (tb > 0.01) { this.tbT = (this.tbT || 0) - dt; if (this.tbT <= 0) { this.tbT = 0.12 + Math.random() * 0.35; this.tbA = (Math.random() - 0.5) * 2; this.tbR = (Math.random() - 0.5) * 2; }
        for (let k2 = 0; k2 < 3; k2++) v[k2] += this.u[k2] * this.tbA * tb * g * dt * 3; this.u = rot(this.u, this.f, this.tbR * tb * 0.6 * dt); this.bump = Math.abs(this.tbA) * tb; } }
    this.gx = v[0] + wx; this.gy = v[1] + wy; // путевая скорость
    this.X += (v[0] + wx) * dt; this.Y += (v[1] + wy) * dt; this.Z += v[2] * dt;
    // земля: шасси выпущено, снижение мягкое, крылья ровно -- касание; иначе -- столкновение
    const gz = Math.max(h(this.X, this.Y), 0), agl = this.Z - gz; this.agl = agl;
    // СРПБЗ: земля близко по курсу -- «Вывод!»
    const ahead = 6; this.gpws = false; if (this.f[2] < 0.05) { const tz = this.Z + v[2] * ahead, hx = Math.max(h(this.X + v[0] * ahead, this.Y + v[1] * ahead), 0); this.gpws = tz < hx + 30 && agl < 1500; }
    // касание: самая низкая точка корпуса (с шасси -- и колёс) против рельефа или воды с волнами (this.wh -- высота воды)
    let cl = agl, wheel = false, wet = false;
    if (agl < 8) { cl = Infinity; const f = this.f, r = this.r, u = this.u, wh = this.wh;
      for (const pts of this.gear ? [HULL, WHEELS] : [HULL]) for (const [a, b, c] of pts) {
        const px = this.X + f[0] * a + r[0] * b + u[0] * c, py = this.Y + f[1] * a + r[1] * b + u[1] * c, pz = this.Z + f[2] * a + r[2] * b + u[2] * c;
        const th = h(px, py), w = th < 0 ? (wh ? wh(px, py) : 0) : -1e9, d = pz - Math.max(th, w);
        if (d < cl) { cl = d; wheel = pts === WHEELS; wet = th < 0; } } }
    this.clear = cl;
    if (cl <= 0) {
      const soft = wheel && !wet && this.gear && this.vz > -4.5 && Math.abs(phi) < 0.25 && this.f[2] > -0.12 && h(this.X, this.Y) > 0.5;
      if (soft) { this.mode = 'ground'; this.Z = gz; this.f = norm([this.f[0], this.f[1], 0]); this.u = [0, 0, 1]; this.r = cross(this.f, this.u); this.touch = { vz: this.vz, rwy: rwy(this.X, this.Y), V: this.V }; this.onRwy = this.touch.rwy; }
      else this.impact(h, rwy, gz, v);
    }
  }
  // Удар о землю или воду. Катапульты нет: что будет с самолётом, решает сам удар, как в жизни.
  //  - скорость по нормали к поверхности (вертикальная на ровном, «в склон» на горе), крен и путевая скорость;
  //  - на ровной суше пологое касание без шасси -- посадка на брюхо: планер скользит, тормозит трением, рыскает;
  //    жёсткое касание на шасси -- стойки ломаются, дальше то же скольжение;
  //  - на воде -- приводнение: только очень полого, крылья ровно и не быстро, иначе вода -- как бетон;
  //  - всё остальное (пике, крен, удар в склон, слишком быстро) -- разрушение планера.
  impact(h, rwy, gz, v) {
    const e = 6, nx = h(this.X - e, this.Y) - h(this.X + e, this.Y), ny = h(this.X, this.Y - e) - h(this.X, this.Y + e), water = h(this.X, this.Y) < 0;
    const n = water ? [0, 0, 1] : norm([nx, ny, 2 * e]), vn = -dot(v, n), vt = Math.sqrt(Math.max(0, this.V * this.V - vn * vn)), bank = Math.abs(this.phi), ang = Math.asin(clamp(vn / Math.max(this.V, 1), 0, 1));
    this.thr = 0; this.max = false;
    const okLand = !water && n[2] > 0.94 && vn < (this.gear ? 8 : 6) && bank < 0.35 && vt < 115 && this.u[2] > 0.5;
    const okWater = water && vn < 4 && bank < 0.2 && vt < 88 && this.u[2] > 0.5;
    this.crash = { water, V: this.V, vn, ang, bank, gearUp: !this.gear };
    if (okLand || okWater) { this.mode = 'slide'; this.slideK = { water, gear: this.gear, t: 0, yaw: 0 }; this.gear = false; // стойки сломаны или убраны -- дальше на брюхе
      this.Z = gz; this.V = vt * (water ? 0.8 : 0.92); this.f = norm([this.f[0], this.f[1], 0]); this.u = [...n]; this.r = cross(this.f, this.u); return; }
    this.mode = 'crash';
  }
  // скольжение на брюхе: трение (суша -- грунт и обшивка, полоса -- меньше; вода -- сопротивление растёт с квадратом
  // скорости), рыскание от неровностей, планер ложится по склону. Подъём, в который не въехать, -- удар; с суши в воду -- приводнение
  slide(dt, h, rwy) {
    const S = this.slideK; S.t += dt; this.agl = 0; this.n = 1; this.aoa = 0; this.buf = 0; this.p = 0; this.stall = false; this.gpws = false; this.thr = 0;
    const onR = !S.water && rwy(this.X, this.Y), mu = S.water ? 0.5 : onR ? 0.32 : 0.55, k2 = S.water ? 0.003 : 0.0002;
    this.V = Math.max(0, this.V - (mu * g + k2 * this.V * this.V) * dt);
    S.yaw += ((Math.random() - 0.5) * 1.6 - S.yaw * 0.8) * dt; const yr = S.yaw * Math.min(1, this.V / 25) * (S.water ? 1.5 : 1);
    this.f = norm(rot(this.f, W, yr * dt));
    const X1 = this.X + this.f[0] * this.V * dt, Y1 = this.Y + this.f[1] * this.V * dt, z0 = Math.max(h(this.X, this.Y), 0), z1 = Math.max(h(X1, Y1), 0);
    if ((z1 - z0) / dt > 9 + this.V * 0.05) { this.mode = 'crash'; Object.assign(this.crash, { V: this.V, vn: (z1 - z0) / dt, slope: true }); return; } // въехал в склон
    this.X = X1; this.Y = Y1; const wet = h(this.X, this.Y) < 0;
    if (wet && !S.water) { if (this.V > 45) { this.mode = 'crash'; Object.assign(this.crash, { water: true, V: this.V }); return; } S.water = true; }
    if (S.water) { S.sink = (S.sink || 0) + dt * (this.V < 3 ? 0.08 : 0.01); this.Z = -Math.min(1.6, S.sink * 3); }        // на воде -- осадка, потом тонет
    else this.Z = z1;
    const e = 4, n = S.water ? [0, 0, 1] : norm([h(this.X - e, this.Y) - h(this.X + e, this.Y), h(this.X, this.Y - e) - h(this.X, this.Y + e), 2 * e]);
    this.u = norm(this.u.map((x, i) => x + (n[i] - x) * Math.min(1, dt * 6))); const fh = norm(this.f.map((x, i) => x - this.u[i] * dot(this.f, this.u))); this.f = fh; this.r = cross(this.f, this.u);
    this.gx = this.f[0] * this.V; this.gy = this.f[1] * this.V;
    if (this.V < 0.4) { this.V = 0; if (!S.stopT) S.stopT = S.t; }
  }
  ground(dt, roll, pitch, h, rwy, wind) {
    const P = YAK, f = this.f, onR = rwy(this.X, this.Y); this.onRwy = onR; this.tb = 0; this.bump = 0;
    // разбег: тяга против трения; на малой скорости ← → -- поворот передней стойкой
    const fr = (this.brake || this.thr < 0.1 ? 2.2 : 0.25) + (onR ? 0 : 1.2) + P.cd * this.V * this.V * 2;
    this.V = Math.max(0, this.V + (P.T * this.thr - fr) * dt);
    const steer = roll * clamp(9 / Math.max(this.V, 4), 0.02, 0.6); this.f = norm(rot(f, W, -steer * dt)); this.u = [0, 0, 1]; this.r = cross(this.f, this.u);
    this.X += this.f[0] * this.V * dt; this.Y += this.f[1] * this.V * dt; this.Z = Math.max(h(this.X, this.Y), 0); this.agl = 0; this.n = 1; this.aoa = 0; this.buf = 0; this.p = 0; this.stall = false; this.gpws = false;
    if (h(this.X, this.Y) < -0.3) { if (this.V > 30) { this.mode = 'crash'; this.crash = { water: true, V: this.V, vn: 0, ang: 0 }; return; } this.mode = 'slide'; this.crash = { water: true, V: this.V, vn: 0, ang: 0 }; this.slideK = { water: true, gear: true, t: 0, yaw: 0 }; this.gear = false; return; } // укатились в воду: тихо -- съехали и плаваем
    // отрыв: на скорости отрыва ручку на себя
    const head = wind ? -(wind.sx * this.f[0] + wind.sy * this.f[1]) : 0; this.Vair = this.V + head; // встречный ветер -- короче разбег
    if (this.Vair > P.Vr && pitch > 0.2) { this.mode = 'air'; this.f = norm([this.f[0], this.f[1], 0.14]); this.Z += 0.5; this.liftoff = true; }
  }
}
