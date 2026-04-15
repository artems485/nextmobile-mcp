#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const buildDir = path.join(root, 'build');
const required = ['cli.js', 'doctor-cli.js'];

if (!fs.existsSync(buildDir)) {
  throw new Error(`Missing build directory: ${buildDir}`);
}

for (const file of required) {
  const full = path.join(buildDir, file);
  if (!fs.existsSync(full)) {
    throw new Error(`Missing required build artifact: ${full}`);
  }
}

console.log('[nextmobile-mcp] build check OK');

