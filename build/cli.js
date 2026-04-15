#!/usr/bin/env node
const { spawnSync } = require('child_process');
const readline = require('readline');
const fs = require('fs');
const path = require('path');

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

function jsonOut(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function parseArg(name, argv, fallback = null) {
  const idx = argv.indexOf(name);
  if (idx < 0 || idx + 1 >= argv.length) return fallback;
  return argv[idx + 1];
}

function adbRun(serial, args, opts = {}) {
  const adb = resolveAdb();
  const cmd = [];
  if (serial) cmd.push('-s', serial);
  cmd.push(...args);
  const res = spawnSync(adb, cmd, {
    encoding: opts.encoding || 'utf8',
    maxBuffer: opts.maxBuffer || 16 * 1024 * 1024,
  });
  return { adb, cmd, res };
}

function normalizeDeviceId(raw) {
  if (raw && String(raw).trim()) return String(raw).trim();
  if (process.env.NEXTMOBILE_DEVICE_ID && process.env.NEXTMOBILE_DEVICE_ID.trim()) {
    return process.env.NEXTMOBILE_DEVICE_ID.trim();
  }
  if (process.env.EXECUTOR && process.env.EXECUTOR.trim()) {
    return process.env.EXECUTOR.trim();
  }
  return '';
}

function parseDevices(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.toLowerCase().startsWith('list of devices attached')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    out.push({ serial: parts[0], state: parts[1], raw: line });
  }
  return out;
}

function ensureDevice(deviceId) {
  let serial = normalizeDeviceId(deviceId);
  const probe = adbRun('', ['devices', '-l']);
  if (probe.res.status !== 0) {
    throw new Error(`adb devices failed: ${(probe.res.stderr || probe.res.stdout || '').slice(0, 500)}`);
  }
  const online = parseDevices(probe.res.stdout).filter((d) => d.state === 'device');
  if (!online.length) {
    throw new Error('No online android devices/emulators found.');
  }
  if (!serial) return online[0].serial;
  const exact = online.find((d) => d.serial === serial);
  if (exact) return exact.serial;
  const byContains = online.find((d) => d.raw.toLowerCase().includes(serial.toLowerCase()));
  if (byContains) return byContains.serial;
  throw new Error(`Device not found for '${serial}'. Online: ${online.map((d) => d.serial).join(', ')}`);
}

function escapeInputText(text) {
  return String(text || '')
    .replace(/ /g, '%s')
    .replace(/([()<>|;&*\\'\"])/g, '\\$1');
}

function toolResponse(text, isError = false) {
  return {
    content: [{ type: 'text', text: String(text || '') }],
    isError,
  };
}

function runUiAutomation(tool, argv) {
  const output = parseArg('--output', argv, 'text');
  const fromDevice = parseArg('--device-id', argv, null) || parseArg('--simulator-id', argv, null);

  try {
    const serial = ensureDevice(fromDevice);

    if (tool === 'snapshot-ui') {
      const dump = adbRun(serial, ['shell', 'uiautomator', 'dump', '/sdcard/window_dump.xml']);
      if (dump.res.status !== 0) throw new Error(dump.res.stderr || dump.res.stdout || 'uiautomator dump failed');
      const xml = adbRun(serial, ['shell', 'cat', '/sdcard/window_dump.xml']);
      if (xml.res.status !== 0) throw new Error(xml.res.stderr || xml.res.stdout || 'cat dump failed');
      const payload = toolResponse(xml.res.stdout || '');
      if (output === 'json') return jsonOut(payload);
      return process.stdout.write(payload.content[0].text + '\n');
    }

    if (tool === 'tap') {
      const x = parseArg('-x', argv, parseArg('--x', argv, null));
      const y = parseArg('-y', argv, parseArg('--y', argv, null));
      if (x == null || y == null) throw new Error('tap requires -x and -y');
      const tap = adbRun(serial, ['shell', 'input', 'tap', String(Math.round(Number(x))), String(Math.round(Number(y)))]);
      if (tap.res.status !== 0) throw new Error(tap.res.stderr || tap.res.stdout || 'tap failed');
      const payload = toolResponse('ok');
      if (output === 'json') return jsonOut(payload);
      return process.stdout.write('ok\n');
    }

    if (tool === 'type-text') {
      const text = parseArg('--text', argv, '');
      const escaped = escapeInputText(text);
      const typeRes = adbRun(serial, ['shell', 'input', 'text', escaped]);
      if (typeRes.res.status !== 0) throw new Error(typeRes.res.stderr || typeRes.res.stdout || 'type-text failed');
      const payload = toolResponse('ok');
      if (output === 'json') return jsonOut(payload);
      return process.stdout.write('ok\n');
    }

    if (tool === 'screenshot') {
      const shot = adbRun(serial, ['exec-out', 'screencap', '-p'], { encoding: null });
      if (shot.res.status !== 0) throw new Error(String(shot.res.stderr || shot.res.stdout || 'screenshot failed'));
      const raw = Buffer.isBuffer(shot.res.stdout) ? shot.res.stdout : Buffer.from(shot.res.stdout || '', 'binary');
      const png = Buffer.from(raw).toString('base64');
      const payload = toolResponse(png);
      if (output === 'json') return jsonOut(payload);
      return process.stdout.write(png + '\n');
    }

    throw new Error(`Unsupported tool: ${tool}`);
  } catch (e) {
    const payload = toolResponse(e && e.message ? e.message : String(e), true);
    if (output === 'json') return jsonOut(payload);
    process.stderr.write(payload.content[0].text + '\n');
    process.exit(1);
  }
}

function toolSchema() {
  return [
    {
      name: 'snapshot_ui',
      description: 'Get current android UI hierarchy (XML dump).',
      inputSchema: {
        type: 'object',
        properties: {
          deviceId: { type: 'string' },
          simulatorId: { type: 'string' }
        },
      },
    },
    {
      name: 'tap',
      description: 'Tap on screen point.',
      inputSchema: {
        type: 'object',
        required: ['x', 'y'],
        properties: {
          deviceId: { type: 'string' },
          simulatorId: { type: 'string' },
          x: { type: 'number' },
          y: { type: 'number' },
        },
      },
    },
    {
      name: 'type_text',
      description: 'Type text with adb input text.',
      inputSchema: {
        type: 'object',
        required: ['text'],
        properties: {
          deviceId: { type: 'string' },
          simulatorId: { type: 'string' },
          text: { type: 'string' },
        },
      },
    },
    {
      name: 'session_set_defaults',
      description: 'Set default device for session.',
      inputSchema: {
        type: 'object',
        properties: {
          deviceId: { type: 'string' },
          simulatorId: { type: 'string' },
        },
      },
    },
  ];
}

function runMcp() {
  let defaultDevice = normalizeDeviceId('');

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const raw = String(line || '').trim();
    if (!raw) return;

    let msg;
    try {
      msg = JSON.parse(raw);
    } catch (_) {
      return;
    }

    const id = Object.prototype.hasOwnProperty.call(msg, 'id') ? msg.id : null;
    const method = msg.method;
    const params = msg.params || {};

    function respond(result) {
      if (id === null || id === undefined) return;
      jsonOut({ jsonrpc: '2.0', id, result });
    }

    function respondError(message) {
      if (id === null || id === undefined) return;
      jsonOut({ jsonrpc: '2.0', id, error: { code: -32000, message: String(message) } });
    }

    try {
      if (method === 'initialize') {
        return respond({
          protocolVersion: '2024-11-05',
          serverInfo: { name: 'nextmobile-mcp', version: '0.1.0' },
          capabilities: { tools: {} },
        });
      }
      if (method === 'tools/list') {
        return respond({ tools: toolSchema() });
      }
      if (method === 'tools/call') {
        const name = params.name;
        const args = params.arguments || {};
        const device = normalizeDeviceId(args.deviceId || args.simulatorId || defaultDevice);

        if (name === 'session_set_defaults') {
          defaultDevice = normalizeDeviceId(args.deviceId || args.simulatorId || defaultDevice);
          return respond(toolResponse('ok'));
        }

        if (name === 'snapshot_ui') {
          const serial = ensureDevice(device);
          const dump = adbRun(serial, ['shell', 'uiautomator', 'dump', '/sdcard/window_dump.xml']);
          if (dump.res.status !== 0) throw new Error(dump.res.stderr || dump.res.stdout || 'uiautomator dump failed');
          const xml = adbRun(serial, ['shell', 'cat', '/sdcard/window_dump.xml']);
          if (xml.res.status !== 0) throw new Error(xml.res.stderr || xml.res.stdout || 'cat dump failed');
          return respond(toolResponse(xml.res.stdout || ''));
        }

        if (name === 'tap') {
          const serial = ensureDevice(device);
          const x = Math.round(Number(args.x));
          const y = Math.round(Number(args.y));
          const tap = adbRun(serial, ['shell', 'input', 'tap', String(x), String(y)]);
          if (tap.res.status !== 0) throw new Error(tap.res.stderr || tap.res.stdout || 'tap failed');
          return respond(toolResponse('ok'));
        }

        if (name === 'type_text') {
          const serial = ensureDevice(device);
          const escaped = escapeInputText(args.text || '');
          const typeRes = adbRun(serial, ['shell', 'input', 'text', escaped]);
          if (typeRes.res.status !== 0) throw new Error(typeRes.res.stderr || typeRes.res.stdout || 'type_text failed');
          return respond(toolResponse('ok'));
        }

        return respondError(`Unsupported tool: ${name}`);
      }
      if (method === 'initialized') {
        return;
      }
    } catch (e) {
      return respondError(e && e.message ? e.message : String(e));
    }
  });

  process.stdin.resume();
}

function main() {
  const [, , mode, ...rest] = process.argv;

  if (mode === 'mcp') {
    runMcp();
    return;
  }

  if (mode === 'ui-automation') {
    const [tool, ...argv] = rest;
    if (!tool) {
      process.stderr.write('Missing tool for ui-automation mode.\n');
      process.exit(1);
    }
    runUiAutomation(tool, argv);
    return;
  }

  process.stderr.write(
    'Usage:\n' +
      '  node build/cli.js mcp\n' +
      '  node build/cli.js ui-automation <snapshot-ui|tap|type-text|screenshot> [args]\n'
  );
  process.exit(1);
}

main();

