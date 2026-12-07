/** Camera presets shared by the 3-D Hansen scene and its view controls. */
export type CameraPreset = 'iso' | 'dp' | 'dh' | 'ph';

/**
 * Camera positions for the 3-D scene: an oblique view, and straight views onto each pair
 * of axes. All use perspective projection: Plotly does not reliably switch a live scene
 * between perspective and orthographic through relayout.
 */
export const CAMERA_PRESETS: Record<CameraPreset, Record<string, unknown>> = {
  iso: {
    eye: { x: 1.95, y: 1.65, z: 0.85 },
    up: { x: 0, y: 0, z: 1 },
    center: { x: 0, y: 0, z: -0.08 },
    projection: { type: 'perspective' },
  },
  dp: {
    eye: { x: 0, y: 0, z: 2.6 },
    up: { x: 0, y: 1, z: 0 },
    center: { x: 0, y: 0, z: 0 },
    projection: { type: 'perspective' },
  },
  dh: {
    eye: { x: 0, y: -2.6, z: 0 },
    up: { x: 0, y: 0, z: 1 },
    center: { x: 0, y: 0, z: 0 },
    projection: { type: 'perspective' },
  },
  ph: {
    eye: { x: 2.6, y: 0, z: 0 },
    up: { x: 0, y: 0, z: 1 },
    center: { x: 0, y: 0, z: 0 },
    projection: { type: 'perspective' },
  },
};
