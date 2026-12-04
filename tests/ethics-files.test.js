import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { isEthicsStorageEnabled, ethicsFileUrl } from '../src/lib/ethics-files.js';

describe('isEthicsStorageEnabled', () => {
  const orig = { ...process.env };

  beforeEach(() => {
    delete process.env.STORAGE_CUTOVER_ETHICS;
    delete process.env.STORAGE_DRIVER;
  });

  afterEach(() => {
    process.env = { ...orig };
  });

  it('defaults to legacy local disk', () => {
    assert.equal(isEthicsStorageEnabled(), false);
  });

  it('enables when cutover flag set', () => {
    process.env.STORAGE_CUTOVER_ETHICS = 'true';
    assert.equal(isEthicsStorageEnabled(), true);
  });

  it('enables when R2 driver set', () => {
    process.env.STORAGE_DRIVER = 'r2';
    assert.equal(isEthicsStorageEnabled(), true);
  });
});

describe('ethicsFileUrl', () => {
  it('uses file API when fileId present', () => {
    assert.equal(ethicsFileUrl('app-1', 'doc.pdf', 'file-abc'), '/api/files/file-abc');
  });

  it('uses legacy ethics route without fileId', () => {
    assert.ok(ethicsFileUrl('app-1', 'doc.pdf').includes('/api/ethics/applications/app-1/file'));
  });
});
