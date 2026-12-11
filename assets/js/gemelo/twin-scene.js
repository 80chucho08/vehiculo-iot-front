// Visor Three.js del gemelo: escena, cámara, luces, sombras, suelo, OrbitControls, tamaño adaptable y UN SOLO
// bucle requestAnimationFrame con delta en segundos acotado. No sabe nada de comandos, REST ni WSS: en cada
// cuadro llama a onTick(dt, now) (ahí main.js integra el movimiento) y luego dibuja la pose recibida.
// La escena está en METROS: el modelo (cm) cuelga de `twin_root` con escala 0.01.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SAFETY, SCENE } from './twin-config.js';
import { buildExcavator } from './twin-model.js';

/**
 * @param {HTMLElement} container elemento con tamaño definido por CSS
 * @param {{onTick?:(dt:number, now:number)=>void, onFrame?:(info:{now:number, fps:number})=>void}} [hooks]
 */
export function createTwinScene(container, { onTick = () => {}, onFrame = () => {} } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, SCENE.maxPixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = SCENE.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.className = 'twin-canvas';
  renderer.domElement.setAttribute('role', 'img');
  renderer.domElement.setAttribute('aria-label', 'Gemelo digital 3D de la excavadora 970. Arrastra para girar la cámara, rueda o pellizco para acercar.');
  container.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(SCENE.camera.fov, 1, 0.005, 30);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.06;
  controls.maxDistance = 1.6;
  controls.maxPolarAngle = Math.PI / 2 - 0.03; // nunca por debajo del piso
  controls.screenSpacePanning = true;

  // ---------- luces y sombras ----------
  scene.add(new THREE.HemisphereLight('#ffffff', '#4a4540', 1.1));
  const sun = new THREE.DirectionalLight('#fff4e0', 2.6);
  sun.position.set(0.25, 0.5, 0.18);
  sun.castShadow = SCENE.shadows;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -0.3; sc.right = 0.3; sc.top = 0.3; sc.bottom = -0.3; sc.near = 0.01; sc.far = 1.5;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.0004;
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight('#bcd2ff', 0.55);
  fill.position.set(-0.2, 0.15, -0.25);
  scene.add(fill);

  // ---------- suelo ----------
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(SCENE.floorSizeM, SCENE.floorSizeM),
    new THREE.MeshStandardMaterial({ color: '#1b1f27', roughness: 0.95, metalness: 0 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.name = 'floor';
  scene.add(floor);
  const grid = new THREE.GridHelper(SCENE.floorSizeM, SCENE.gridDivisions, '#46506a', '#2a303d');
  grid.position.y = 0.0002;
  scene.add(grid);
  const axes = new THREE.AxesHelper(0.05); // X rojo = frente inicial · Y verde = arriba · Z azul = derecha
  axes.position.y = 0.0004;
  axes.visible = false;
  scene.add(axes);

  // ---------- modelo ----------
  const twinRoot = new THREE.Group();
  twinRoot.name = 'twin_root';
  twinRoot.scale.setScalar(SCENE.modelScale);
  const model = buildExcavator(THREE);
  twinRoot.add(model.root);
  scene.add(twinRoot);

  // ---------- cámara ----------
  const followed = new THREE.Vector3();
  const lastFollowed = new THREE.Vector3();
  function resetView() {
    camera.position.set(...SCENE.camera.position).add(followed);
    controls.target.set(...SCENE.camera.target).add(followed);
    controls.update();
    lastFollowed.copy(followed);
  }
  resetView();

  function resize() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  // ---------- bucle (uno solo) ----------
  let raf = 0;
  let running = false;
  let last = 0;
  let frames = 0; let fpsWindowStart = 0; let fps = 0;
  const frameWaiters = [];

  function frame(now) {
    raf = requestAnimationFrame(frame);
    // Delta en segundos, acotado: tras una pausa o pestaña oculta no hay saltos.
    const dt = last ? Math.min((now - last) / 1000, SAFETY.maxDeltaS) : 0;
    last = now;
    try { onTick(dt, now); } catch (e) { console.error('Error en el cuadro del gemelo:', e); }
    // La cámara acompaña al vehículo (sin perder el ángulo que eligió el usuario).
    model.root.getWorldPosition(followed);
    followed.y = 0;
    const d = followed.clone().sub(lastFollowed);
    if (d.lengthSq() > 0) { camera.position.add(d); controls.target.add(d); lastFollowed.copy(followed); }
    controls.update();
    renderer.render(scene, camera);
    frames += 1;
    if (now - fpsWindowStart >= 1000) { fps = (frames * 1000) / (now - fpsWindowStart); frames = 0; fpsWindowStart = now; }
    while (frameWaiters.length) frameWaiters.shift()(now);
    onFrame({ now, fps });
  }
  function start() {
    if (running) return; // evita bucles duplicados
    running = true; last = 0; fpsWindowStart = performance.now(); frames = 0;
    raf = requestAnimationFrame(frame);
  }
  function stop() { running = false; cancelAnimationFrame(raf); raf = 0; }
  const onVisibility = () => { if (document.hidden) stop(); else start(); };
  document.addEventListener('visibilitychange', onVisibility);
  start();

  return {
    nodes: model.nodes,
    /** Dibuja una pose (cm/rad) de twin-kinematics. */
    setPose(pose) { model.applyPose(pose); },
    setLamp(on) { model.setLamp(on); },
    resetView,
    setAxesVisible(v) { axes.visible = Boolean(v); },
    /** Resuelve con el instante del próximo cuadro dibujado (latencia recepción → render). */
    nextFrame() { return new Promise((resolve) => frameWaiters.push(resolve)); },
    get fps() { return fps; },
    /** Conteo de triángulos y mallas (peso del modelo procedural). */
    stats() {
      let meshes = 0; let tris = 0;
      model.root.traverse((o) => {
        if (!o.isMesh) return;
        meshes += 1;
        const g = o.geometry;
        const n = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
        tris += o.isInstancedMesh ? n * o.count : n;
      });
      return { meshes, triangles: Math.round(tris) };
    },
    dispose() {
      stop(); ro.disconnect(); document.removeEventListener('visibilitychange', onVisibility);
      controls.dispose(); model.dispose(); renderer.dispose(); renderer.domElement.remove();
    }
  };
}
