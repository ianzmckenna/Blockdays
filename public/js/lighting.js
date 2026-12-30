// The light in the scene. rendering.js lights everything in 3D with it. flatRendering.js only has shadows, which fall
// away from the same sun.

// To try other values, open the page with ?lights (see admin/lights.js).
// A surface facing straight up gets sunBrightness + skyBrightness. Those add up to exactly 1,
// so the tops of the pieces show their true colors. Other sides are shaded by how far they face away.
const LIGHTING = {
  sunDirection: 330, // where the sun is, in degrees clockwise from the top of the screen
  sunHeight: 75, // degrees above the table
  sunBrightness: 0.25,
  sunColor: '#ffffff',
  skyBrightness: 0.75, // soft light from above
  skyColor: '#ffffff',
  groundBrightness: 0.7, // soft light from below
  groundColor: '#ffffff',
  shadowSoftness: 4,
  tableShadow: 0.14, // how dark shadows on the table are
};

const Sun = {
  lighting: LIGHTING, // what's used now
  // Which way the sun is, for a player who looks from `yaw`. It keeps its place on the screen.
  direction(yaw = 0) {
    const around = THREE.MathUtils.degToRad(Sun.lighting.sunDirection) - yaw;
    const up = THREE.MathUtils.degToRad(Sun.lighting.sunHeight);
    return { x: Math.sin(around) * Math.cos(up), y: Math.cos(around) * Math.cos(up), z: Math.sin(up) };
  },
  // How far a shadow falls for each unit of height.
  drift(yaw = 0) {
    const { x, y, z } = Sun.direction(yaw);
    return { x: -x / z, y: -y / z };
  },
};
