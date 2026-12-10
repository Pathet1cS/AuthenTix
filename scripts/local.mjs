#!/usr/bin/env node
// One-command local environment for AuthenTix (Windows, macOS, Linux).
//   node scripts/local.mjs up              start Mongo + local chain, deploy contract, start backend + website
//   node scripts/local.mjs down            stop backend, website, chain and Mongo (data is kept)
//   node scripts/local.mjs status          show what is running
//   node scripts/local.mjs fund 0xADDR [eth]   send test ETH (default 100) from Hardhat account #0
//   node scripts/local.mjs organizer 0xADDR    make that wallet an organizer (it must have signed in once)
//   node scripts/local.mjs admin 0xADDR        make that wallet an admin (it must have signed in once)
// Needs Node 18+ and Docker running. No dependencies.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, openSync, copyFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const STATE = join(ROOT, '.local');
const PIDS = join(STATE, 'pids.json');
const IS_WIN = process.platform === 'win32';
const RPC = 'http://127.0.0.1:8545';
// Hardhat default account #0 (public test key, local chain only). It deploys the contract as its
// first transaction on a fresh chain, so the address below is always the same.
const ACCOUNT0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const ACCOUNT0_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const CONTRACT = '0x5FbDB2315678afecb367f032d93F642f64180aa3';

const log = (m) => console.log(m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const docker = (args, opts = {}) =>
  execFileSync('docker', args, { cwd: ROOT, encoding: 'utf8', stdio: opts.inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'] });

async function rpc(method, params = []) {
  let lastErr;
  for (let i = 0; i < 5; i++) {
    try {
      const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(10000) });
      const j = await r.json();
      if (j.error) throw new Error(j.error.message);
      return j.result;
    } catch (e) { lastErr = e; await sleep(1000); }
  }
  throw lastErr;
}
async function waitFor(fn, what, ms = 90000) {
  const end = Date.now() + ms;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch { /* retry */ }
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(1500);
  }
}
async function httpUp(url) {
  try { const r = await fetch(url, { signal: AbortSignal.timeout(5000) }); return r.status < 500; } catch { return false; }
}
function mongosh(js) {
  return docker(['compose', 'exec', '-T', 'mongodb', 'mongosh', 'authentix', '--quiet', '--eval', js]);
}

// ---- env files ------------------------------------------------------------------------------
function readEnv(path) { return existsSync(path) ? readFileSync(path, 'utf8') : ''; }
function setEnv(path, key, value) {
  let t = readEnv(path);
  const re = new RegExp(`^${key}=.*$`, 'm');
  t = re.test(t) ? t.replace(re, () => `${key}=${value}`) : `${t.replace(/\s*$/, '')}${t ? '\n' : ''}${key}=${value}\n`;
  writeFileSync(path, t);
}
function getEnv(path, key) {
  const m = readEnv(path).match(new RegExp(`^${key}=(.*)$`, 'm'));
  return m ? m[1].trim() : '';
}
const isPlaceholder = (v) => !v || /^your_|^<|0xyour/.test(v);

function ensureEnvFiles() {
  const be = join(ROOT, 'backend', '.env');
  if (!existsSync(be)) {
    copyFileSync(join(ROOT, 'backend', '.env.example'), be);
    log('Created backend/.env from .env.example');
  }
  if (isPlaceholder(getEnv(be, 'JWT_SECRET')) || getEnv(be, 'JWT_SECRET').length < 32) setEnv(be, 'JWT_SECRET', randomBytes(32).toString('hex'));
  setEnv(be, 'MONGO_URI', 'mongodb://localhost:27017/authentix');
  setEnv(be, 'RPC_URL', RPC);
  setEnv(be, 'RELAYER_PRIVATE_KEY', ACCOUNT0_KEY);
  setEnv(be, 'CONTRACT_ADDRESS', CONTRACT);
  setEnv(be, 'CONTRACT_DEPLOYMENT_BLOCK', '0');
  setEnv(be, 'AUTH_DOMAIN', 'localhost:3000');
  // No websocket in local mode; the listener polls over HTTP.
  writeFileSync(be, readEnv(be).replace(/^WS_RPC_URL=.*\r?\n?/m, ''));

  const fe = join(ROOT, 'frontend', '.env.local');
  const clientId = getEnv(be, 'THIRDWEB_CLIENT_ID');
  if (!isPlaceholder(clientId)) setEnv(fe, 'NEXT_PUBLIC_THIRDWEB_CLIENT_ID', clientId);
  else if (!existsSync(fe)) setEnv(fe, 'NEXT_PUBLIC_THIRDWEB_CLIENT_ID', '');
  setEnv(fe, 'NEXT_PUBLIC_API_URL', 'http://localhost:3001');
  setEnv(fe, 'NEXT_PUBLIC_CONTRACT_ADDRESS', CONTRACT);
  setEnv(fe, 'NEXT_PUBLIC_LOCAL_RPC_URL', RPC);

  const missing = ['THIRDWEB_CLIENT_ID', 'THIRDWEB_SECRET_KEY', 'PINATA_JWT'].filter((k) => isPlaceholder(getEnv(be, k)));
  if (missing.length) {
    log(`\n!! Fill these in backend/.env, then run "node scripts/local.mjs up" again: ${missing.join(', ')}`);
    log('   (Thirdweb client ID + secret key must be from the SAME Thirdweb project; see README.)');
  }
  if (isPlaceholder(getEnv(fe, 'NEXT_PUBLIC_THIRDWEB_CLIENT_ID'))) log('!! frontend/.env.local needs NEXT_PUBLIC_THIRDWEB_CLIENT_ID (same value as the backend).');
  return missing.length === 0;
}

// ---- processes ------------------------------------------------------------------------------
function loadPids() { try { return JSON.parse(readFileSync(PIDS, 'utf8')); } catch { return {}; } }
function killTree(pid) {
  try {
    if (IS_WIN) execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-pid, 'SIGTERM');
  } catch { /* already gone */ }
}
function stopApps() {
  const pids = loadPids();
  for (const [name, pid] of Object.entries(pids)) { killTree(pid); log(`Stopped ${name} (pid ${pid})`); }
  mkdirSync(STATE, { recursive: true });
  writeFileSync(PIDS, '{}');
}
function startApp(name, dir) {
  mkdirSync(STATE, { recursive: true });
  const out = openSync(join(STATE, `${name}.log`), 'w');
  const child = spawn(IS_WIN ? 'npm.cmd' : 'npm', ['run', 'dev'], { cwd: join(ROOT, dir), detached: !IS_WIN, stdio: ['ignore', out, out], shell: IS_WIN, windowsHide: true });
  child.unref();
  const pids = loadPids();
  pids[name] = child.pid;
  writeFileSync(PIDS, JSON.stringify(pids));
  log(`Started ${name} (log: .local/${name}.log)`);
}
function npmInstall(dir) {
  if (existsSync(join(ROOT, dir, 'node_modules'))) return;
  log(`Installing ${dir} dependencies (first run only)...`);
  execFileSync(IS_WIN ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund'], { cwd: join(ROOT, dir), stdio: 'inherit', shell: IS_WIN });
}

// ---- commands -------------------------------------------------------------------------------
async function up() {
  try { docker(['info']); } catch { throw new Error('Docker is not running. Start Docker Desktop and try again.'); }
  stopApps();

  log('Starting Mongo and the local chain (first run builds the chain image, a few minutes)...');
  docker(['compose', 'up', '-d', '--build', 'mongodb', 'chain'], { inherit: true });
  await waitFor(async () => (await rpc('eth_chainId')) === '0x7a69', 'the local chain on port 8545');
  await waitFor(() => mongosh('db.adminCommand({ping:1}).ok').trim() === '1', 'MongoDB');

  const code = await rpc('eth_getCode', [CONTRACT, 'latest']);
  if (code === '0x') {
    log('Fresh chain: deploying the contract and resetting Mongo (accounts/roles are kept)...');
    docker(['compose', 'exec', '-T', 'chain', 'npx', 'hardhat', 'run', 'scripts/deploy.ts', '--network', 'localhost'], { inherit: true });
    if ((await rpc('eth_getCode', [CONTRACT, 'latest'])) === '0x') throw new Error(`Deploy did not produce a contract at ${CONTRACT}`);
    mongosh("db.getCollectionNames().filter(n => n !== 'users').forEach(n => db[n].drop())");
    log('Contract deployed, Mongo events/tickets/transactions cleared.');
  } else {
    log('Chain already has the contract; keeping existing data.');
  }

  const envOk = ensureEnvFiles();
  npmInstall('backend');
  npmInstall('frontend');

  // Sequential: starting both at once makes slow machines crawl.
  startApp('backend', 'backend');
  log('Waiting for the backend (can take a few minutes on a slow disk)...');
  const api = await waitFor(() => httpUp('http://localhost:3001/api/events'), 'the backend on port 3001', 600000).catch(() => false);
  if (!api) log('!! Backend did not come up; see .local/backend.log');
  startApp('frontend', 'frontend');
  log('Waiting for the website (it compiles on the first request)...');
  fetch('http://localhost:3000').catch(() => {}); // trigger first compile
  const web = await waitFor(() => httpUp('http://localhost:3000'), 'the website on port 3000', 600000).catch(() => false);
  if (!web) log('!! Website did not come up yet; see .local/frontend.log');
  log(`\nReady. Website: http://localhost:3000   API: http://localhost:3001   Chain: ${RPC}`);
  log(`Contract: ${CONTRACT}`);
  if (!envOk) log('Reminder: add the missing keys above before signing in.');
  log('Next: sign in once, then  node scripts/local.mjs fund <your wallet>  and  node scripts/local.mjs organizer <your wallet>');
}

async function down() {
  stopApps();
  try { docker(['compose', 'stop', 'chain', 'mongodb'], { inherit: true }); } catch { /* docker not running */ }
}

async function status() {
  const pids = loadPids();
  log(`backend  ${await httpUp('http://localhost:3001/api/events') ? 'up' : 'down'} (pid ${pids.backend ?? '-'})`);
  log(`website  ${await httpUp('http://localhost:3000') ? 'up' : 'down'} (pid ${pids.frontend ?? '-'})`);
  try { log(`chain    ${(await rpc('eth_chainId')) === '0x7a69' ? 'up' : 'wrong chain'}, contract ${(await rpc('eth_getCode', [CONTRACT, 'latest'])) === '0x' ? 'NOT deployed' : 'deployed'}`); } catch { log('chain    down'); }
  try { log(`mongo    ${mongosh('db.adminCommand({ping:1}).ok').trim() === '1' ? 'up' : 'down'}`); } catch { log('mongo    down'); }
}

const ADDR = /^0x[0-9a-fA-F]{40}$/;
async function fund(addr, eth = '100') {
  if (!ADDR.test(addr ?? '')) throw new Error('Usage: node scripts/local.mjs fund 0xYourWallet [eth]');
  const wei = BigInt(Math.round(Number(eth) * 1e6)) * 10n ** 12n;
  const hash = await rpc('eth_sendTransaction', [{ from: ACCOUNT0, to: addr, value: '0x' + wei.toString(16) }]);
  log(`Sent ${eth} ETH to ${addr} (tx ${hash})`);
}
async function setRole(role, addr) {
  if (!ADDR.test(addr ?? '')) throw new Error(`Usage: node scripts/local.mjs ${role} 0xYourWallet`);
  const out = mongosh(`JSON.stringify(db.users.updateOne({walletAddress:'${addr.toLowerCase()}'},{$set:{role:'${role}'}}))`);
  if (/"matchedCount":0/.test(out)) throw new Error('No user with that wallet yet. Sign in on the website once first, then retry.');
  log(`Done (${role}). Sign out and in again on the website (or clear localStorage "authentix.jwt") so the new role applies.`);
}
const organizer = (addr) => setRole('organizer', addr);
const admin = (addr) => setRole('admin', addr);

const [cmd = 'up', ...args] = process.argv.slice(2);
const commands = { up, down, status, fund, organizer, admin };
if (!commands[cmd]) { log('Commands: up | down | status | fund <addr> [eth] | organizer <addr> | admin <addr>'); process.exit(1); }
commands[cmd](...args).catch((e) => { console.error(`\nError: ${e.message}`); process.exit(1); });
