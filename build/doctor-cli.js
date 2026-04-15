#!/usr/bin/env node
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

function resolveAdb() {
  const explicit = (process.env.ADB_BINARY || '').trim();
  if (explicit) return explicit;
  const localAppData = process.env.LOCALAPPDATA || '';
  const sdkRoot = process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME || '';
  const candidates = [
    path.join(localAppData, 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
    path.join(sdkRoot, 'platform-tools', 'adb.exe'),
    path.join(sdkRoot, 'platform-tools', 'adb'),
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return 'adb';
}

function main() {
  const adb = resolveAdb();
  const result = spawnSync(adb, ['version'], { encoding: 'utf8' });

  const payload = {
    ok: result.status === 0,
    node: process.version,
    adb,
    adb_exit_code: result.status,
    adb_stdout_tail: (result.stdout || '').slice(-1000) || null,
    adb_stderr_tail: (result.stderr || '').slice(-1000) || null,
    cwd: process.cwd(),
    script: path.resolve(__filename),
  };

  console.log(JSON.stringify(payload, null, 2));
  process.exit(payload.ok ? 0 : 1);
}

main();

