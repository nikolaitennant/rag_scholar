// Firebase Hosting exposes the public web app configuration for each site.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

async function firebaseWebEnv(project) {
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project || '')) {
    throw new Error('Pass the Firebase project ID.');
  }
  const response = await fetch('https://' + project + '.web.app/__/firebase/init.json');
  if (!response.ok) throw new Error('Firebase Hosting configuration is unavailable.');
  const config = await response.json();
  if (config.projectId !== project || !config.appId || !config.apiKey || !config.authDomain) {
    throw new Error('The Firebase app configuration is incomplete or belongs to another project.');
  }
  const env = { ...process.env, REACT_APP_API_URL: '/api/v1', REACT_APP_USE_EMULATORS: 'false' };
  const fields = {
    API_KEY: 'apiKey', PROJECT_ID: 'projectId', AUTH_DOMAIN: 'authDomain',
    APP_ID: 'appId', STORAGE_BUCKET: 'storageBucket', MESSAGING_SENDER_ID: 'messagingSenderId',
  };
  for (const [name, field] of Object.entries(fields)) {
    env['REACT_APP_FIREBASE_' + name] = config[field] || '';
  }
  return env;
}
async function build(project, output) {
  const env = await firebaseWebEnv(project);
  const args = ['run', 'build'];
  if (output) args.push('--', '--outDir', output);
  const result = spawnSync('npm', args, {
    cwd: path.resolve(__dirname, '..'), env, stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

module.exports = { firebaseWebEnv };
if (require.main === module) build(process.argv[2], process.argv[3]).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
