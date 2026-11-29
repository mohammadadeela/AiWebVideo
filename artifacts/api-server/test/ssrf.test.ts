import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SsrfError, isPublicAddress, validateUrl } from '../src/lib/ssrf.js';

test('only public unicast addresses count as public', () => {
  for (const ip of ['8.8.8.8', '1.1.1.1', '151.101.1.69', '2606:4700:4700::1111', '::ffff:8.8.8.8']) {
    assert.equal(isPublicAddress(ip), true, ip);
  }
  for (const ip of [
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0',
    '255.255.255.255', '224.0.0.1', '192.0.2.10', '198.18.0.1', '240.0.0.1',
    '::1', '::', 'fe80::1', 'fc00::1', 'fd00:ec2::254', '::ffff:127.0.0.1', '::ffff:169.254.169.254',
    '64:ff9b::7f00:1', '2002:7f00:1::', 'not an ip',
  ]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
});

test('literal private addresses, odd schemes and non-web ports are refused before any request', async () => {
  for (const url of [
    'http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data/', 'http://2130706433/',
    'http://0x7f.0.0.1/', 'http://[::ffff:127.0.0.1]/', 'file:///etc/passwd', 'gopher://example.com/',
    'ftp://example.com/', 'http://8.8.8.8:22/', 'https://8.8.8.8:6379/', 'not a url',
  ]) {
    await assert.rejects(validateUrl(url), SsrfError, url);
  }
});

test('public literal addresses on web ports pass without a DNS lookup', async () => {
  assert.equal(await validateUrl('https://8.8.8.8/'), 'https://8.8.8.8/');
  assert.equal(await validateUrl('http://8.8.8.8:8080/x'), 'http://8.8.8.8:8080/x');
});
