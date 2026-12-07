const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, writeFileSync, rmSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const project = process.argv[2];
if (!project || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)) throw new Error('Supply the Firebase project ID.');
const frontend = path.join(root, 'frontend');
const output = mkdtempSync(path.join(root, '.firebase-reader-'));
const configPath = output + '.json';
function run(program, args, env = process.env) {
  const p = spawnSync(program, args, { cwd: root, env, stdio: 'inherit' });
  if (p.error) throw p.error;
  if (p.status !== 0) throw new Error(program + ' exited with status ' + p.status);
}
try {
  run('npm', ['run', 'audit:dependencies']);
  run(process.execPath, [path.join(__dirname, 'build-hosted.cjs'), project, output], { ...process.env, REACT_APP_HOSTED_READER_ONLY: 'true' });
  const { hosting } = JSON.parse(readFileSync(path.join(frontend, 'firebase.json')));
  hosting.site = project;
  hosting.public = path.relative(root, output);
  hosting.rewrites = ['/reader', '/reader/**'].map(source => ({ source, destination: '/index.html' }));
  writeFileSync(configPath, JSON.stringify({ hosting, firestore: { rules: 'firestore.rules' } }));
  run('npx', ['--yes', 'firebase-tools@15.38.1', 'deploy', '--config', configPath, '--only', 'firestore:rules,hosting', '--project', project, '--non-interactive']);
} finally {
  rmSync(configPath, { force: true });
  rmSync(output, { recursive: true, force: true });
}
