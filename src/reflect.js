// Отражения в озере (planar reflections): сцена второй раз рисуется камерой-зеркалом -- отражённой в плоскости воды,
// с косой ближней плоскостью отсечения (всё, что ниже воды, в отражение не попадает). Вода берёт из этого кадра цвет
// по своей точке, сдвинутой уклоном волн, -- в озере отражаются берег, горы, облака, своя яхта и чужие суда.
// Рисуется в половинном разрешении, без воды, неба и звёзд (небо вода считает сама) и без пересчёта тени.
// Альфа кадра -- есть ли в этой точке отражённый предмет: где пусто, вода показывает своё небо.
import * as THREE from 'three';

export function makeReflection(renderer, U) { // U -- общие юниформы воды (REFL из world.js)
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, stencilBuffer: false });
  const cam = new THREE.PerspectiveCamera(), N = new THREE.Vector3(0, 1, 0), P0 = new THREE.Vector3(), cp = new THREE.Vector3(), view = new THREE.Vector3(), look = new THREE.Vector3(), tgt = new THREE.Vector3();
  const rot = new THREE.Matrix4(), plane = new THREE.Plane(), clip = new THREE.Vector4(), q = new THREE.Vector4(), size = new THREE.Vector2(), cc = new THREE.Color();
  const M = new THREE.Matrix4(), T = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  U.tRefl.value = rt.texture; U.uReflM.value = M;
  let scale = 0.5;
  return {
    uniforms: U,
    setScale(s) { scale = s; this.resize(); },
    resize() { renderer.getDrawingBufferSize(size); rt.setSize(Math.max(2, Math.round(size.x * scale)), Math.max(2, Math.round(size.y * scale))); },
    // hide -- то, что в отражении не рисуется (вода, небо, звёзды); on=false -- отражения выключены (слабое устройство)
    render(scene, camera, hide, on) {
      camera.updateMatrixWorld(); cp.setFromMatrixPosition(camera.matrixWorld);
      if (!on || cp.y < 0.2) { U.uReflOn.value = 0; return; } // под водой и на самой воде -- без зеркала
      P0.set(cp.x, 0, cp.z); view.subVectors(P0, cp).reflect(N).negate().add(P0);
      rot.extractRotation(camera.matrixWorld); look.set(0, 0, -1).applyMatrix4(rot).add(cp);
      tgt.subVectors(P0, look).reflect(N).negate().add(P0);
      cam.position.copy(view); cam.up.set(0, 1, 0).applyMatrix4(rot).reflect(N); cam.lookAt(tgt);
      cam.near = camera.near; cam.far = camera.far; cam.updateMatrixWorld(); cam.projectionMatrix.copy(camera.projectionMatrix);
      // камера-зеркало видит мир отражённым по горизонтали (её «право» -- наше «лево»), поэтому сдвиг кадра вбок
      // (меню держит озеро левее панели -- setViewOffset) ей нужен с обратным знаком; иначе половина отражения
      // выходит за её кадр и растягивается краевым пикселем
      cam.projectionMatrix.elements[8] *= -1;
      M.copy(T).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
      // косая ближняя плоскость = плоскость воды (Ленгьел): то, что под водой, отсекается самой проекцией,
      // поэтому годится для всех материалов игры, включая свои шейдеры
      plane.setFromNormalAndCoplanarPoint(N, P0).applyMatrix4(cam.matrixWorldInverse); clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const e = cam.projectionMatrix.elements; q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
      clip.multiplyScalar(2 / clip.dot(q)); e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1 - 0.003; e[14] = clip.w;
      const vis = hide.map((o) => { const v = o.visible; o.visible = false; return v; });
      const sh = renderer.shadowMap.autoUpdate, ca = renderer.getClearAlpha(); renderer.getClearColor(cc); const prev = renderer.getRenderTarget();
      renderer.shadowMap.autoUpdate = false; renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam);
      renderer.setRenderTarget(prev); renderer.setClearColor(cc, ca); renderer.shadowMap.autoUpdate = sh;
      hide.forEach((o, i) => { o.visible = vis[i]; });
      U.uReflOn.value = 1;
    },
  };
}
