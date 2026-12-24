// Runs the backend on this computer with an empty database, and removes the database afterwards.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const folder = mkdtempSync(join(tmpdir(), 'badminton-live-'));
const wrangler = join('node_modules', 'wrangler', 'bin', 'wrangler.js');
const shared = ['-c', 'server/wrangler.jsonc', '--local', '--persist-to', folder];

const made = spawnSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'badminton-live', ...shared], { encoding: 'utf8' });
if (made.status !== 0) {
  console.error(made.stdout, made.stderr);
  process.exit(1);
}

const server = spawn(process.execPath, [wrangler, 'dev', ...shared, '--port', '8787', '--log-level', 'warn'], { stdio: ['ignore', 'inherit', 'inherit'] });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill('SIGTERM'));
server.on('exit', (code) => {
  rmSync(folder, { recursive: true, force: true });
  process.exit(code ?? 0);
});
