import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const cliArgs = new Set(process.argv.slice(2));
const includeMobile = !cliArgs.has('--no-mobile');
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';
const children = [];
let shuttingDown = false;

function getLanIp() {
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const info of entries ?? []) {
      if (info.family === 'IPv4' && !info.internal) {
        return info.address;
      }
    }
  }
  return '127.0.0.1';
}

function isPortFree(port, host) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => resolve(false));
    tester.once('listening', () => {
      tester.close(() => resolve(true));
    });
    tester.listen(port, host);
  });
}

async function findFreePort(startPort, host = '0.0.0.0', maxTries = 25) {
  for (let i = 0; i < maxTries; i += 1) {
    const port = startPort + i;
    if (await isPortFree(port, host)) return port;
  }
  throw new Error(`No free port found starting at ${startPort}`);
}

function pipeLines(stream, label, target) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) {
        target.write(`[${label}] ${line}\n`);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      target.write(`[${label}] ${buffer}\n`);
    }
  });
}

function killChildTree(child) {
  if (!child.pid || child.killed) return;
  if (isWin) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
    });
  } else {
    child.kill('SIGTERM');
  }
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\nStopping all FacMart services...');
  for (const child of children) {
    killChildTree(child);
  }
  process.exit(exitCode);
}

// Build initial web bundle synchronously so the single server immediately serves Website + API
const devWebEnv = { ...process.env, VITE_API_BASE_URL: '', VITE_DEV_API_URL: '' };
const buildRes = spawnSync(npmCmd, ['run', 'build:web'], {
  cwd: rootDir,
  shell: isWin,
  stdio: 'inherit',
  env: devWebEnv,
});
if (buildRes.status !== 0) {
  process.exit(buildRes.status ?? 1);
}

const lanIp = getLanIp();
const apiPort = await findFreePort(Number(process.env.PORT || 4000), '0.0.0.0');
const expoPort = includeMobile ? await findFreePort(8081, '0.0.0.0') : 8081;

const localServerUrl = `http://localhost:${apiPort}`;
const lanServerUrl = `http://${lanIp}:${apiPort}`;
const corsOrigins = [
  localServerUrl,
  `http://127.0.0.1:${apiPort}`,
  lanServerUrl,
  `http://localhost:${expoPort}`,
  `http://127.0.0.1:${expoPort}`,
  `http://${lanIp}:${expoPort}`,
].join(',');

const services = [
  {
    name: 'server',
    command: npmCmd,
    args: ['run', 'dev:api'],
    env: {
      NODE_ENV: 'development',
      HOST: '0.0.0.0',
      PORT: String(apiPort),
      CORS_ORIGINS: corsOrigins,
    },
  },
  {
    name: 'web-watch',
    command: npmCmd,
    args: ['exec', '--workspace=@facmart/web', '--', 'vite', 'build', '--watch'],
    env: {
      VITE_API_BASE_URL: '',
      VITE_DEV_API_URL: '',
    },
  },
  ...(includeMobile
    ? [
        {
          name: 'app',
          command: npmCmd,
          args: ['run', 'start', '--workspace=@facmart/mobile', '--', '--port', String(expoPort)],
          env: {
            EXPO_PUBLIC_API_URL: lanServerUrl,
            EXPO_NO_TELEMETRY: '1',
          },
        },
      ]
    : []),
];

console.log('\nFacMart Unified Server & Apps Ready:');
console.log(`  1. Single Server (Website + API):  ${localServerUrl}  (LAN: ${lanServerUrl})`);
if (includeMobile) {
  console.log(`  2. Mobile App (Web Preview):       http://localhost:${expoPort}`);
  console.log(`  3. Mobile App (Android/iOS Expo):  exp://${lanIp}:${expoPort}`);
}
console.log('Press Ctrl+C to stop.\n');

for (const svc of services) {
  const child = spawn(svc.command, svc.args, {
    cwd: rootDir,
    shell: isWin,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ...svc.env,
    },
  });

  children.push(child);
  pipeLines(child.stdout, svc.name, process.stdout);
  pipeLines(child.stderr, svc.name, process.stderr);

  child.on('exit', (code) => {
    if (!shuttingDown && svc.name === 'server' && code !== 0) {
      console.error(`[${svc.name}] exited unexpectedly (code ${code ?? 'null'}).`);
      shutdown(code ?? 1);
    }
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
