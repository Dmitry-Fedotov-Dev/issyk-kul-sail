// Комикс-обработка кадра: чернильные контуры у объектов и рисованная подача цвета.
// Сцена рисуется во внеэкранный буфер с картой глубины, затем один проход по экрану:
//   - контур ставится там, где глубина меняется скачком (силуэт объекта, гребень хребта на фоне неба, кромка берега).
//     Берётся вторая разность глубины, а не первая: на ровной наклонной поверхности она равна нулю, поэтому склоны и
//     палуба не зарисовываются. Линия сглажена, так что отдельное сглаживание краёв (MSAA) больше не нужно --
//     это экономит видеопамять: вместо четырёх копий кадра хранится одна;
//   - внутри объектов тушью подчёркиваются резкие перепады яркости (швы паруса, окна, пена на палубе);
//   - тени слегка заштрихованы, цвет чуть плотнее.
// Вода, брызги и небо глубину не пишут, поэтому остаются чистыми: волны не обводятся.
import * as THREE from 'three';

// Комикс-обработке нужен WebGL2 и запись в буфер с плавающей точкой. Проверяем на контексте самой игры.
export function postSupported(gl) { return !!gl && !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')); }

// Свет и воздух (шесть приёмов «как в кино», вписанных в комикс):
//   - свечение (bloom): всё, что ярче белого, -- огни яхты и самолёта, окна, солнечная дорожка -- мягко расплывается
//     ореолом. Ярких точек выделяется четверть кадра, размывается в уменьшенном буфере, поэтому проход дешёвый;
//   - объёмный свет: лучи от солнца в дымке. Из точки экрана шагаем к солнцу и считаем, сколько по пути открытого неба
//     (по карте глубины): гора, парус, крыло дают тень-просвет, лучи расходятся веером. Тоже в уменьшенном буфере;
//   - цвет: тёплые блики, холодные тени -- светлое тянем к золотистому, тёмное к сине-голубому (ночью только холод).
const VQ = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
export function makePost(renderer) {
  const depth = new THREE.DepthTexture(4, 4); depth.type = THREE.UnsignedIntType;
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthTexture: depth, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, stencilBuffer: false });
  const lo = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false });
  const rtA = lo(), rtB = lo();
  const u = { tC: { value: rt.texture }, tD: { value: depth }, tG: { value: rtA.texture }, uPx: { value: new THREE.Vector2(1, 1) }, uNF: { value: new THREE.Vector2(0.5, 3e5) }, uK: { value: 1 }, uInk: { value: 1 }, uSunP: { value: new THREE.Vector3(0.5, 0.5, 0) }, uSunC: { value: new THREE.Vector3(1, 0.93, 0.78) }, uSpy: { value: 0 }, uSpyB: { value: 0 },
    uBloom: { value: 0 }, uRays: { value: 0 }, uGrade: { value: new THREE.Vector2(0, 0) }, uMB: { value: 0 }, uIVP: { value: new THREE.Matrix4() }, uPVP: { value: new THREE.Matrix4() } };
  // общие для проходов свечения: исходный кадр, глубина, шаг пикселя уменьшенного буфера, солнце на экране
  const g = { tC: { value: rt.texture }, tD: { value: depth }, tS: { value: rtA.texture }, uLPx: { value: new THREE.Vector2(1, 1) }, uDir: { value: new THREE.Vector2(1, 0) }, uNF: u.uNF, uSunP: u.uSunP, uRays: u.uRays, uThr: { value: 2.2 } };
  const pass = (fs) => new THREE.ShaderMaterial({ uniforms: g, depthTest: false, depthWrite: false, vertexShader: VQ, fragmentShader: 'precision highp float; varying vec2 vUv; uniform sampler2D tC, tD, tS; uniform vec2 uLPx, uDir, uNF; uniform vec3 uSunP; uniform float uRays, uThr;\n' + fs });
  // 1) выборка ярких точек (4 отсчёта на пиксель четверти кадра) и маска открытого неба для лучей
  const mExtract = pass(`void main(){ vec2 o=uLPx*0.25; vec3 c=vec3(0.); float sky=0.;
  for(int i=0;i<4;i++){ vec2 q=vUv+vec2(i==1||i==3?o.x:-o.x, i>1?o.y:-o.y); vec3 s=texture2D(tC,q).rgb; float l=max(s.r,max(s.g,s.b));
    c+=s*(max(l-uThr,0.)/max(l,1e-3)); if(uRays>0.01) sky+=step(0.9999,texture2D(tD,q).x)*smoothstep(0.85,2.2,l); } // глубину читаем, только когда лучи видны // лучи дают только яркие места неба у солнца  // мягкий порог: светится только то, что ярче белого
  // источник лучей -- открытое небо (и вода: она тоже не пишет глубину) возле солнца: чем ближе к диску, тем ярче
  vec2 asp=vec2(uLPx.y/uLPx.x,1.); float ls=length((vUv-uSunP.xy)*asp);
  gl_FragColor=vec4(min(c*0.25,vec3(24.)), sky*0.25*(exp(-ls*4.)+0.25*exp(-ls*1.2))); }`);
  // 2) размытие по одной оси (9 отсчётов гауссом); в альфу -- лучи: шаги от точки к солнцу по маске неба
  const mBlur = pass(`void main(){ const float W0=0.2270, W1=0.1946, W2=0.1216, W3=0.0541, W4=0.0162; vec2 d=uDir*uLPx*1.6;
  vec4 c4=texture2D(tS,vUv)*W0; c4+=(texture2D(tS,vUv+d)+texture2D(tS,vUv-d))*W1; c4+=(texture2D(tS,vUv+2.*d)+texture2D(tS,vUv-2.*d))*W2;
  c4+=(texture2D(tS,vUv+3.*d)+texture2D(tS,vUv-3.*d))*W3; c4+=(texture2D(tS,vUv+4.*d)+texture2D(tS,vUv-4.*d))*W4;
  vec3 c=c4.rgb; float r=c4.a; // во втором проходе (по вертикали) размывается и альфа -- лучи без зерна
  if(uDir.x>0.5 && uRays>0.01){ vec2 asp=vec2(uLPx.y/uLPx.x,1.), dv=uSunP.xy-vUv; float len=length(dv*asp); vec2 st=dv*min(1.,0.9/max(len,1e-3))/20.;
    float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453); vec2 q=vUv+st*j; float acc=0., w=1.;
    for(int i=0;i<20;i++){ acc+=texture2D(tS,q).a*w; w*=0.94; q+=st; }
    r=acc/9.*exp(-len*0.6); }
  gl_FragColor=vec4(c, r); }`);
  const mat = new THREE.ShaderMaterial({ uniforms: u, depthTest: false, depthWrite: false,
    vertexShader: VQ,
    fragmentShader: `precision highp float; uniform sampler2D tC, tD, tG; uniform vec2 uPx, uNF, uGrade; uniform float uK, uInk, uSpy, uSpyB, uBloom, uRays, uMB; uniform mat4 uIVP, uPVP; uniform vec3 uSunP, uSunC; varying vec2 vUv;
float Z(vec2 uv){ float d=texture2D(tD,uv).x; return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x)); }
float L(vec2 uv){ vec3 c=texture2D(tC,uv).rgb; c=c/(1.+c); return dot(c,vec3(0.3,0.59,0.11)); }
void main(){
  // подзорная труба: r -- расстояние от центра в радиусах окуляра (круг 92% меньшей стороны экрана); бочка поджимает края
  vec2 U=vUv; float spr=0.; if(uSpy>0.){ vec2 wh=1./uPx; vec2 d=(vUv-0.5)*wh/(0.46*min(wh.x,wh.y)); spr=length(d); U=0.5+(vUv-0.5)*(1.-0.07*uSpy*min(spr*spr,1.3)); }
  // размытие в движении: по глубине восстанавливаем точку мира (координаты -- от камеры, иначе точности float не хватит),
  // проецируем матрицей прошлого кадра и размываем вдоль пути. Своё судно едет вместе с камерой -- ближе 25 м не размываем
  float zc=Z(U), solid=step(zc,uNF.y*0.9); vec3 col;
  vec2 mv=vec2(0.); if(uMB>0.){ vec4 wp=uIVP*vec4(U*2.-1., texture2D(tD,U).x*2.-1., 1.); wp/=wp.w; vec4 pp=uPVP*wp;
    if(pp.w>0.){ mv=(U-(pp.xy/pp.w*0.5+0.5))*uMB*smoothstep(25.,60.,zc); float ml=length(mv/uPx); if(ml>36.) mv*=36./ml; } }
  if(dot(mv/uPx,mv/uPx)>1.5){ vec3 a=vec3(0.); for(int i=0;i<10;i++){ a+=texture2D(tC,U+mv*((float(i)+0.5)/10.-0.5)).rgb; } col=a/10.; }
  else col=texture2D(tC,U).rgb;
  // толщина линии: вблизи жирнее, вдали тоньше (иначе дальний берег и горы тонут в туши)
  // ближний план (лодка, причал) -- жирная линия; уже с 200-500 м -- тонкая, как тушь хребтов, иначе мелкие тополя
  // и дома на берегу тонут в обводке
  float nearK=1.-smoothstep(40.,2500.,zc), thinK=1.-smoothstep(60.,500.,zc); vec2 o=uPx*uK*mix(0.75,1.7,thinK*nearK);
  float zl=Z(U-vec2(o.x,0.)), zr=Z(U+vec2(o.x,0.)), zu=Z(U+vec2(0.,o.y)), zd=Z(U-vec2(0.,o.y));
  float zm=min(zc,min(min(zl,zr),min(zu,zd)));
  float lap=(abs(zl+zr-2.*zc)+abs(zu+zd-2.*zc))/zm;
  // порог растёт с расстоянием: вдали буфер глубины грубеет, и без этого появились бы ложные штрихи
  float t0=0.03+zm/2.5e6, edge=smoothstep(t0,t0*2.6,lap);
  float ink=edge*mix(0.55,0.95,1.-smoothstep(300.,8000.,zm))*mix(0.5,1.,1.-smoothstep(150.,1200.,zm)); // берег -- линия светлее
  if(solid>0.5){ // рисованные детали внутри объекта
    float a=L(U-vec2(o.x,0.)), b=L(U+vec2(o.x,0.)), c2=L(U+vec2(0.,o.y)), d=L(U-vec2(0.,o.y));
    float g=length(vec2(a-b,c2-d)); ink=max(ink, smoothstep(0.10,0.26,g)*0.5*nearK);
    // штриховка в тенях
    float lum=L(U), h=step(0.55,fract((gl_FragCoord.x+gl_FragCoord.y)/(5.*uK)));
    col*=1.-0.3*h*smoothstep(0.18,0.05,lum)*(1.-smoothstep(40.,150.,zc))*(1.-smoothstep(0.5,3.,length(mv/uPx))); // штриховка привязана к экрану: вдали и в движении она ползёт по миру и мерцает -- только вблизи и в покое
    // цел-шейдинг: яркость ступенями (4 тона), примешано на треть -- плоские пятна света и тени, цвет не трогаем
    float lq=max(dot(col/(1.+col),vec3(0.3,0.59,0.11)),1e-3), st=(floor(lq*4.+0.5)+0.15)/4.; col*=mix(1.,clamp(st/lq,0.6,1.5),0.33*mix(0.6,1.,nearK)); }
  col=mix(vec3(dot(col,vec3(0.3,0.59,0.11))),col,1.12);              // цвет плотнее
  // тёплые блики, холодные тени: по яркости после сжатия -- светлое золотится, тёмное голубеет; uGrade.x -- сила,
  // uGrade.y -- доля тепла (днём 1, ночью 0: при луне тёплых бликов не бывает)
  if(uGrade.x>0.){ vec3 cm=col/(1.+col); float lg=dot(cm,vec3(0.3,0.59,0.11)), wS=1.-smoothstep(0.06,0.42,lg), wH=smoothstep(0.38,0.85,lg);
    col*=mix(vec3(1.), vec3(0.86,0.95,1.14), wS*uGrade.x); col*=mix(vec3(1.), vec3(1.10,1.02,0.88), wH*uGrade.x*uGrade.y); }
  col=mix(col, vec3(0.012,0.016,0.03), min(1.,ink*uInk*1.15)); // обводка чуть плотнее
  // свечение и лучи из уменьшенного буфера: ореол ложится поверх туши -- огонь светится и через контур
  if(uBloom>0.||uRays>0.){ vec4 gl=texture2D(tG,vUv); col+=gl.rgb*uBloom; col+=uSunC*gl.a*uRays; }
  // Солнце в кадре: засветка объектива. Ореол, лучи, большое кольцо-гало и цепочка бликов-кругов по линии от солнца
  // через центр кадра. Если солнце закрыто парусом или горой (по карте глубины), блики гаснут, остаётся слабый ореол.
  if(uSunP.z>0.003){ vec2 sp=uSunP.xy, asp=vec2(uPx.y/uPx.x,1.), dv=(U-sp)*asp; float len=length(dv), an=atan(dv.y,dv.x);
    float open=(sp.x>0.&&sp.x<1.&&sp.y>0.&&sp.y<1.) ? step(uNF.y*0.9, Z(sp)) : 1., A=uSunP.z*(0.12+0.88*open);
    vec3 warm=uSunC, fl=warm*(exp(-len*3.2)*0.20+exp(-len*10.)*0.5+exp(-len*40.)*3.);
    fl+=warm*(pow(abs(sin(an*4.+0.4)),14.)*0.22+pow(abs(sin(an*7.-1.1)),22.)*0.14)*exp(-len*2.6);          // лучи
    fl+=vec3(1.,0.85,0.6)*exp(-pow((len-0.34)/0.014,2.))*0.16+vec3(0.6,0.8,1.)*exp(-pow((len-0.365)/0.012,2.))*0.12; // гало
    vec2 ax=vec2(0.5)-sp;                                                                                 // блики по оси
    for(int i=0;i<6;i++){ float k=float(i), t=0.38+k*0.33, r=(i==2||i==5)?0.115:(0.028+0.017*k); vec2 q=(U-(sp+ax*t))*asp; float dq=length(q)/r;
      vec3 tint=i==1?vec3(0.5,1.,0.7):i==3?vec3(1.,0.6,0.45):i==4?vec3(0.55,0.7,1.):vec3(1.,0.9,0.7);
      fl+=tint*((1.-smoothstep(0.8,1.,dq))*0.10+exp(-pow((dq-0.93)/0.06,2.))*0.14)*open; }
    col+=fl*A; col+=warm*0.03*A; }
  if(uSpy>0.){ vec3 base=texture2D(tC,U).rgb; vec2 off=(U-0.5)*0.014*spr*spr*uSpy;                    // цветная кайма к краю
    col.r+=texture2D(tC,U+off).r-base.r; col.b+=texture2D(tC,U-off).b-base.b;
    if(uSpyB>0.02){ vec3 acc=vec3(0.); for(int i=0;i<12;i++){ float an=float(i)*0.5236; acc+=texture2D(tC,U+vec2(cos(an),sin(an))*uPx*uK*uSpyB*8.).rgb; }  // расфокус
      col=mix(col,acc/12.,clamp(uSpyB*1.3,0.,0.92)); }
    col*=mix(1.,0.45,smoothstep(0.5,1.,spr)*uSpy);                                                       // виньетка
    col+=vec3(0.06,0.14,0.22)*exp(-pow((spr-0.97)/0.018,2.))*uSpy;                                         // блик просветления
    float Rr=mix(3.,1.,uSpy); col*=smoothstep(Rr,Rr-0.03,spr); }
  gl_FragColor=vec4(col,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}` });
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false; scene.add(quad);
  let ok = true, checked = false, mbK = 0, havePrev = false; const size = new THREE.Vector2(), cP = new THREE.Vector3(), pPos = new THREE.Vector3(), mV = new THREE.Matrix4(), mT = new THREE.Matrix4(), pVP = new THREE.Matrix4();
  return { get ok() { return ok; }, setSun(x, y, a, c) { u.uSunP.value.set(x, y, a); if (c) u.uSunC.value.set(c.x, 0.12 + 0.88 * c.y, 0.08 + 0.92 * c.z); }, // засветка -- цвета солнца: на закате оранжевая
    setSpy(a, b) { u.uSpy.value = a; u.uSpyB.value = b; },
    setInk(k) { u.uInk.value = k; }, // плотность обводки: в горах с воздуха -- тоньше (иначе гребни и склоны тонут в туши)
    // свет и воздух: bloom -- сила свечения, rays -- сила лучей, grade -- [сила тёплого/холодного, доля тепла]
    setLight(bloom, rays, grade, warm) { u.uBloom.value = bloom; u.uRays.value = rays; u.uGrade.value.set(grade, warm); },
    resize() { renderer.getDrawingBufferSize(size); rt.setSize(Math.max(2, size.x), Math.max(2, size.y)); u.uPx.value.set(1 / size.x, 1 / size.y); u.uK.value = Math.max(0.75, size.y / 720); checked = false;
      // буфер свечения -- ~200 строк при любом разрешении: на плотном экране (2560x1440) четверть кадра была дорогой, а ореол мягкий и так
      const dv = Math.max(4, Math.round(size.y / 200)), lw = Math.max(2, Math.round(size.x / dv)), lh = Math.max(2, Math.round(size.y / dv)); rtA.setSize(lw, lh); rtB.setSize(lw, lh); g.uLPx.value.set(1 / lw, 1 / lh); },
    // размытие в движении: k -- выдержка в долях кадра (0 -- выключено)
    setMotion(k) { mbK = k; },
    render(sc, camera) {
      if (!ok) { renderer.render(sc, camera); return; }
      { camera.updateMatrixWorld(); cP.setFromMatrixPosition(camera.matrixWorld); const jump = havePrev && cP.distanceTo(pPos) > 150; // скачок камеры (телепорт) -- без размытия
        mV.copy(camera.matrixWorld).setPosition(0, 0, 0).invert();
        u.uIVP.value.multiplyMatrices(camera.projectionMatrix, mV).invert();
        u.uPVP.value.copy(pVP).multiply(mT.makeTranslation(cP.x, cP.y, cP.z));
        u.uMB.value = havePrev && !jump && u.uSpy.value === 0 ? mbK : 0; pVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); pPos.copy(cP); havePrev = true; }
      renderer.setRenderTarget(rt); renderer.render(sc, camera);
      if (!checked) { checked = true; const gl = renderer.getContext(); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { ok = false; renderer.setRenderTarget(null); rt.dispose(); renderer.render(sc, camera); return; } } // устройство не умеет такой буфер -- рисуем напрямую
      u.uNF.value.set(camera.near, camera.far);
      if (u.uBloom.value > 0 || u.uRays.value > 0) { // четверть кадра: яркое и небо -> размытие по X (+лучи) -> по Y
        quad.material = mExtract; renderer.setRenderTarget(rtA); renderer.render(scene, cam);
        quad.material = mBlur; g.tS.value = rtA.texture; g.uDir.value.set(1, 0); renderer.setRenderTarget(rtB); renderer.render(scene, cam);
        g.tS.value = rtB.texture; g.uDir.value.set(0, 1); renderer.setRenderTarget(rtA); renderer.render(scene, cam); quad.material = mat; }
      renderer.setRenderTarget(null); renderer.render(scene, cam); } };
}
