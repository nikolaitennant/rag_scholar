const { spawn } = require('node:child_process');
const path = require('node:path');
const { bundle } = require('../frontend/scripts/bundle-reader.cjs');
const { firebaseWebEnv } = require('../frontend/scripts/build-hosted.cjs');

// The normal preview shares real accounts and private libraries with the published app.
// Integration tests use start-local.sh and the isolated Firebase emulators.
async function start() {
  await bundle();
  const env = await firebaseWebEnv('ragscholarai');
  const frontend = path.resolve(__dirname, '../frontend');
  const server = spawn(process.execPath, [path.join(frontend, 'node_modules/.bin/craco'), 'start'], {
    cwd: frontend,
    env: { ...env, HOST: '127.0.0.1', PORT: '3000', BROWSER: 'none', REACT_APP_STUDY_WORKSPACE: 'true' },
    stdio: 'inherit',
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.kill(signal));
  server.on('exit', (code) => {
    process.exitCode = code || 0;
  });
}
start().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
