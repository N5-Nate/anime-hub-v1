#!/usr/bin/env node
'use strict';

// Run after the approved MUGENATE brand pack is uploaded to assets/brand.
// This intentionally is not part of pre-upload CI: the artwork is supplied separately.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', 'assets', 'brand');
const expected = [
  ['mugenate-emblem-transparent.png', 'png', 170, 155, true],
  ['mugenate-wordmark-transparent.png', 'png', 340, 80, true],
  ['mugenate-app-icon-1024.png', 'png', 1024, 1024, true],
  ['pwa-icon-512.png', 'png', 512, 512, true],
  ['pwa-icon-192.png', 'png', 192, 192, true],
  ['apple-touch-icon-180.png', 'png', 180, 180, true],
  ['favicon-64.png', 'png', 64, 64, true],
  ['favicon-32.png', 'png', 32, 32, true],
  ['mugenate-brand-preview.jpg', 'jpg', 1200, 430, false],
  ['approved-design-reference.png', 'png', 1254, 1254, false],
];

function pngInfo(file) {
  const b = fs.readFileSync(file);
  if (b.length < 26 || b.toString('hex', 0, 8) !== '89504e470d0a1a0a' || b.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('not a valid PNG');
  }
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), alpha: b[25] === 4 || b[25] === 6 };
}

function jpegInfo(file) {
  const b = fs.readFileSync(file);
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error('not a valid JPEG');
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    while (b[i] === 0xff) i++;
    const marker = b[i++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const length = b.readUInt16BE(i);
    if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)) {
      return { height: b.readUInt16BE(i + 3), width: b.readUInt16BE(i + 5), alpha: false };
    }
    i += length;
  }
  throw new Error('could not locate JPEG dimensions');
}

if (!fs.existsSync(root)) {
  console.error('Brand asset folder is missing: ' + root);
  process.exit(1);
}

let failures = 0;
for (const [name, format, width, height, alpha] of expected) {
  const file = path.join(root, name);
  if (!fs.existsSync(file)) {
    console.error('MISSING  ' + name);
    failures++;
    continue;
  }
  try {
    const info = format === 'png' ? pngInfo(file) : jpegInfo(file);
    const ok = info.width === width && info.height === height && (!alpha || info.alpha);
    console.log((ok ? 'PASS    ' : 'FAIL    ') + name + ' — ' +
      info.width + '×' + info.height + (format === 'png' ? ', ' + (info.alpha ? 'alpha' : 'no alpha') : ''));
    if (!ok) failures++;
  } catch (error) {
    console.error('FAIL    ' + name + ' — ' + error.message);
    failures++;
  }
}
const readme = path.join(root, 'README.txt');
if (!fs.existsSync(readme)) { console.error('MISSING  README.txt'); failures++; }
else console.log('PASS    README.txt');

if (failures) {
  console.error('\nBrand asset validation failed: ' + failures + ' issue(s).');
  process.exit(1);
}
console.log('\nAll approved MUGENATE brand assets passed validation.');
