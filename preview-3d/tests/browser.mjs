/**
 * WebGL works without a GPU through ANGLE. ANGLE_BACKEND=swiftshader is the
 * portable choice; "gl" uses the system driver (Mesa llvmpipe on a headless box).
 */
const backend = process.env.ANGLE_BACKEND ?? 'swiftshader';

export const launch = {
  channel: process.env.PW_CHANNEL ?? 'chrome',
  options: { args: ['--use-gl=angle', `--use-angle=${backend}`, '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
};
