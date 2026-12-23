#!/usr/bin/env node
/**
 * Provision the pinned RetainPDF Python/Typst sidecar runtime.
 *
 * The plugin source tree vendors RetainPDF's Python packages (MIT, pinned in
 * vendor/retain-pdf/UPSTREAM.json). This script only installs third-party
 * wheels into a plugin-local Python 3.11 venv via uv and installs the Typst
 * Python binding plus a CLI launcher compatible with upstream's subprocess
 * commands. No API key or user data is involved.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const RUNTIME = path.join(ROOT, 'runtime');
const VENV = path.join(RUNTIME, 'venv');
const PYTHON = process.platform === 'win32'
  ? path.join(VENV, 'Scripts', 'python.exe')
  : path.join(VENV, 'bin', 'python');
const DEFAULT_INDEX = 'https://pypi.tuna.tsinghua.edu.cn/simple';
const PACKAGES = [
  'Pillow==10.4.0',
  'PyMuPDF==1.26.5',
  'pikepdf==10.13.0.post1',
  'requests==2.32.5',
  'urllib3==2.5.0',
  'lxml==6.2.1',
  'packaging==26.4',
  'typst==0.15.2',
];

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    env: { ...process.env, ...(options.env || {}) },
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.error) throw result.error;
  return result;
}

function checkRuntime() {
  if (!fs.existsSync(PYTHON)) return { ok: false, reason: 'Python runtime is not installed' };
  const check = run(PYTHON, ['-c', 'import fitz, pikepdf, PIL, requests, typst, lxml; print("ok")'], { capture: true });
  if (check.status !== 0) return { ok: false, reason: (check.stderr || check.stdout || '').trim().slice(0, 400) };
  return { ok: true };
}

async function installTypstLauncher() {
  const binDir = path.join(RUNTIME, 'bin');
  await fsp.mkdir(binDir, { recursive: true });
  const shim = path.join(ROOT, 'upstream', 'typst_shim.py');
  if (!fs.existsSync(shim)) throw new Error(`Missing Typst shim: ${shim}`);
  if (process.platform === 'win32') {
    const launcher = path.join(binDir, 'typst.cmd');
    const body = [
      '@echo off',
      '"%~dp0..\\venv\\Scripts\\python.exe" "%~dp0..\\..\\upstream\\typst_shim.py" %*',
      '',
    ].join('\r\n');
    await fsp.writeFile(launcher, body, 'ascii');
  } else {
    const launcher = path.join(binDir, 'typst');
    const body = [
      '#!/bin/sh',
      'exec "$(dirname "$0")/../venv/bin/python" "$(dirname "$0")/../../upstream/typst_shim.py" "$@"',
      '',
    ].join('\n');
    await fsp.writeFile(launcher, body, 'utf8');
    await fsp.chmod(launcher, 0o755);
  }
  const cache = path.join(RUNTIME, 'typst-cache');
  await fsp.mkdir(cache, { recursive: true });
  const bundled = path.join(ROOT, 'upstream', 'typst-cache');
  if (fs.existsSync(bundled)) {
    await fsp.cp(bundled, cache, { recursive: true, force: false, errorOnExist: false });
  }
}

async function installRprEngine() {
  const source = path.join(ROOT, 'vendor', 'retain-pdf', 'backend', 'rendering-engine');
  if (!fs.existsSync(path.join(source, 'engine', 'bin', 'rpr-fit.js'))) return;
  const target = path.join(RUNTIME, 'rpr-engine');
  // Refresh the tiny engine wrapper and fallback fonts; node_modules is a
  // link to the plugin's already-installed pinned dependencies.
  await fsp.rm(target, { recursive: true, force: true });
  await fsp.mkdir(target, { recursive: true });
  await fsp.cp(path.join(source, 'engine'), path.join(target, 'engine'), { recursive: true });
  for (const name of ['package.json', 'package-lock.json', 'UPSTREAM']) {
    const from = path.join(source, name);
    if (fs.existsSync(from)) await fsp.copyFile(from, path.join(target, name));
  }
  const linked = path.join(target, 'node_modules');
  try {
    await fsp.symlink(path.join(ROOT, 'node_modules'), linked, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    console.warn(`[dsh-RetainPDF] Could not link rpr engine node_modules (${error?.message || error}). The original rpr engine will fall back to Typst until npm dependencies are available.`);
    return;
  }
  const required = ['fontkit', 'mathjax-full'];
  if (required.every((name) => fs.existsSync(path.join(linked, name, 'package.json')))) {
    console.log('[dsh-RetainPDF] Original rpr_fit layout engine ready at runtime/rpr-engine.');
  } else {
    console.warn('[dsh-RetainPDF] rpr engine dependencies are incomplete; run npm install. The renderer will fall back to Typst.');
  }
}

async function main() {
  const ifNeeded = process.argv.includes('--if-needed');
  const force = process.argv.includes('--force');
  if (ifNeeded && !force) {
    const status = checkRuntime();
    if (status.ok) {
      await installTypstLauncher();
      await installRprEngine();
      console.log('[dsh-RetainPDF] Upstream Python/Typst runtime already provisioned.');
      return;
    }
  }
  const uvCheck = run('uv', ['--version'], { capture: true });
  if (uvCheck.status !== 0) {
    throw new Error('uv is required to install the upstream RetainPDF runtime. Install uv (https://docs.astral.sh/uv/) and run `npm run setup:upstream` again.');
  }
  console.log(`[dsh-RetainPDF] Using ${uvCheck.stdout.trim()}`);
  await fsp.mkdir(RUNTIME, { recursive: true });
  await fsp.mkdir(path.join(RUNTIME, 'tmp'), { recursive: true });
  if (force) await fsp.rm(VENV, { recursive: true, force: true });
  if (!fs.existsSync(PYTHON)) {
    console.log('[dsh-RetainPDF] Creating Python 3.11 runtime venv…');
    const venv = run('uv', ['venv', VENV, '--python', '3.11']);
    if (venv.status !== 0) throw new Error(`uv venv failed (exit ${venv.status})`);
  }
  const index = process.env.RETAINPDF_PIP_INDEX || DEFAULT_INDEX;
  console.log(`[dsh-RetainPDF] Installing pinned upstream dependencies from ${index}…`);
  const install = run('uv', [
    'pip', 'install',
    '--python', PYTHON,
    '--default-index', index,
    ...PACKAGES,
  ]);
  if (install.status !== 0) throw new Error(`uv pip install failed (exit ${install.status})`);
  await installTypstLauncher();
  await installRprEngine();
  const status = checkRuntime();
  if (!status.ok) throw new Error(`Runtime verification failed: ${status.reason}`);
  console.log('[dsh-RetainPDF] Upstream runtime ready at runtime/venv.');
}

main().catch((error) => {
  console.error(`[dsh-RetainPDF] Runtime setup failed: ${error?.message || error}`);
  if (process.argv.includes('--optional')) {
    console.error('[dsh-RetainPDF] Optional postinstall skipped the upstream runtime. Run `npm run setup:upstream` after installing uv.');
    process.exitCode = 0;
  } else {
    process.exitCode = 1;
  }
});
