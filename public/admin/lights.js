// Controls for the light, opened with ?lights on your own computer. Nothing here is deployed.
// Changes stay in this browser until they're pasted over LIGHTING in js/rendering.js.
function LightingAdmin({ scene, camera, LIGHTING, setLighting, setOverview }) {
  const SUN_DISTANCE = 13; // where the sun is drawn; only its direction affects the light
  const TABLE = -0.19;
  const LOWEST = 25; // any lower, and shadows run past the edge of the shadow map

  const percent = { min: 0, max: 100, step: 1, unit: '%', scale: 100 };
  const SECTIONS = [
    ['Sun', {
      sunDirection: { label: 'Direction', hint: 'Clockwise from the top of the player’s screen, whichever way the board is turned', min: 0, max: 360, step: 1, unit: '°' },
      sunHeight: { label: 'Height', min: LOWEST, max: 90, step: 0.1, unit: '°' },
      sunBrightness: { label: 'Brightness', ...percent },
      sunColor: { label: 'Color' },
    }],
    ['Soft light', {
      skyBrightness: { label: 'From above', ...percent },
      skyColor: { label: 'Color from above' },
      groundBrightness: { label: 'From below', ...percent },
      groundColor: { label: 'Color from below' },
    }],
    ['Shadows', {
      shadowSoftness: { label: 'Softness', min: 0, max: 12, step: 0.1, unit: '' },
      tableShadow: { label: 'Darkness on table', ...percent },
    }],
  ];

  const { values, change, draw, show } = createAdminPanel({
    title: 'Lighting',
    name: 'LIGHTING',
    defaults: LIGHTING,
    saved: 'blockdays-lights',
    sections: SECTIONS,
    views: ['Zoomed out', 'What players see'],
    side: 'right',
    tip: 'Drag the sun to move it. Drag anywhere else to look around.',
    onView: showOverview,
    onChange() {
      placeSun();
      setLighting(values);
      const total = Math.round((values.sunBrightness + values.skyBrightness) * 100);
      return `Sun brightness + Soft light from above = ${total}%. ${
        total === 100 ? 'Colors are accurate.' : `${total > 100 ? 'Lower' : 'Raise'} either by ${Math.abs(total - 100)}% for accurate colors.`}`;
    },
  });

  // --- The sun, as an object in the scene --------------------------------------------
  // The whole guide is turned to the player's view, as the light is.
  const guide = new THREE.Group();
  guide.visible = false;
  scene.add(guide);
  const shape = (geometry, color, opacity = 1) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity }));
    guide.add(mesh);
    return mesh;
  };
  const UP = new THREE.Vector3(0, 1, 0);
  const rod = (color, thickness, opacity) => {
    const mesh = shape(new THREE.CylinderGeometry(thickness, thickness, 1, 12), color, opacity);
    mesh.between = (a, b) => {
      mesh.position.addVectors(a, b).multiplyScalar(0.5);
      mesh.scale.y = Math.max(a.distanceTo(b), 0.001);
      mesh.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
    };
    return mesh;
  };
  const ball = shape(new THREE.SphereGeometry(0.85, 32, 16), '#ffc21a');
  const beam = rod('#f0a800', 0.07);
  const tip = shape(new THREE.ConeGeometry(0.3, 0.8, 20), '#f0a800');
  const drop = rod('#8a8a8a', 0.03);
  const spoke = rod('#8a8a8a', 0.03);
  // The path the sun takes around the board at its height, and its shadow on the table.
  const path = shape(new THREE.TorusGeometry(1, 0.003, 6, 128), '#f0a800', 0.6);
  const ground = shape(new THREE.TorusGeometry(1, 0.003, 6, 128), '#8a8a8a', 0.6);

  function placeSun() {
    const around = THREE.MathUtils.degToRad(values.sunDirection);
    const up = THREE.MathUtils.degToRad(values.sunHeight);
    const toSun = new THREE.Vector3(Math.sin(around) * Math.cos(up), Math.cos(around) * Math.cos(up), Math.sin(up));
    const at = toSun.clone().multiplyScalar(SUN_DISTANCE);
    ball.position.copy(at);
    ball.material.color.set(values.sunColor === '#ffffff' ? '#ffc21a' : values.sunColor);
    const end = toSun.clone().multiplyScalar(SUN_DISTANCE - 4);
    beam.between(at, end);
    tip.position.copy(end);
    tip.quaternion.setFromUnitVectors(UP, toSun.clone().negate());
    const below = new THREE.Vector3(at.x, at.y, TABLE);
    drop.between(at, below);
    spoke.between(below, new THREE.Vector3(0, 0, TABLE));
    const radius = Math.max(Math.hypot(at.x, at.y), 0.001);
    path.position.z = at.z;
    path.scale.set(radius, radius, SUN_DISTANCE);
    ground.position.z = TABLE;
    ground.scale.copy(path.scale);
  }

  // --- Zoomed-out view -----------------------------------------------------------------
  const canvas = document.getElementById('scene');
  const orbit = { tilt: 1.05, yaw: 0.35 };
  let overview = false;

  function overviewCamera() {
    // Far enough that the sun stays on screen wherever it goes, whichever way the screen is shaped.
    const distance = 64 * Math.max(1, 1.15 / (canvas.clientWidth / canvas.clientHeight));
    // The camera aims at the table, so to center on a spot above the board, aim at what's behind that spot.
    // In narrow windows, that spot is below the board, which lifts everything clear of the panel.
    const height = innerWidth <= 650 ? -9 : 4.5;
    const behind = Math.tan(orbit.tilt) * height;
    return {
      ...orbit,
      distance: distance + height / Math.cos(orbit.tilt),
      x: 0,
      y: behind,
    };
  }

  function showOverview(on) {
    overview = on;
    guide.visible = on;
    document.body.classList.toggle('lights-overview', on);
    guide.rotation.z = setOverview(on ? overviewCamera() : null);
  }
  addEventListener('resize', () => { if (overview) setOverview(overviewCamera()); });

  const ray = new THREE.Raycaster();
  // The line under the pointer, as seen from the guide.
  function rayAt(e) {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    return ray.ray.applyMatrix4(guide.matrixWorld.clone().invert());
  }
  // Sun and pointer, in pixels apart.
  function nearSun(e) {
    const r = canvas.getBoundingClientRect();
    const p = ball.getWorldPosition(new THREE.Vector3()).project(camera);
    return Math.hypot(r.left + ((p.x + 1) / 2) * r.width - e.clientX, r.top + ((1 - p.y) / 2) * r.height - e.clientY) < 34;
  }

  // The sun moves over a dome. A pointer is over two places on it, front and back, so take the closest.
  function dragSun(e) {
    const { origin, direction } = rayAt(e);
    const middle = -origin.dot(direction);
    const closest = origin.clone().addScaledVector(direction, middle);
    const half = Math.sqrt(Math.max(0, SUN_DISTANCE ** 2 - closest.lengthSq()));
    const spots = [-half, half].map((offset) => closest.clone().addScaledVector(direction, offset));
    const spot = spots.sort((a, b) => a.distanceTo(ball.position) - b.distanceTo(ball.position))[0].normalize();
    const degrees = THREE.MathUtils.radToDeg;
    change({
      sunDirection: Math.round((degrees(Math.atan2(spot.x, spot.y)) + 360) % 360),
      sunHeight: Number(Math.max(LOWEST, degrees(Math.asin(Math.min(1, spot.z)))).toFixed(1)),
    });
  }

  // These run before the game's own handlers, which would pick up pieces.
  let dragging = null;
  const handlers = {
    pointerdown(e) {
      if (dragging || e.button !== 0) return;
      dragging = { id: e.pointerId, sun: nearSun(e), x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    },
    pointermove(e) {
      if (!dragging) {
        canvas.classList.toggle('on-sun', nearSun(e));
        return;
      }
      if (e.pointerId !== dragging.id) return;
      if (dragging.sun) {
        dragSun(e);
        return;
      }
      orbit.yaw -= (e.clientX - dragging.x) * 0.006;
      orbit.tilt = Math.max(0.05, Math.min(1.4, orbit.tilt - (e.clientY - dragging.y) * 0.006));
      dragging.x = e.clientX;
      dragging.y = e.clientY;
      setOverview(overviewCamera());
    },
    pointerup: endDrag,
    pointercancel: endDrag,
  };
  function endDrag(e) {
    if (e.pointerId === dragging?.id) dragging = null;
  }
  for (const [type, handle] of Object.entries(handlers)) {
    addEventListener(type, (e) => {
      if (!overview || e.target !== canvas) return;
      e.stopPropagation();
      handle(e);
    }, true);
  }

  draw();
  show(true);
}
