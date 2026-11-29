import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const fe = (file: string) => readFile(path.resolve(process.cwd(), '../aiwebvideo/src', file), 'utf8');
const be = (file: string) => readFile(path.resolve(process.cwd(), 'src', file), 'utf8');

test('Google/GitHub sign-in links to the account that already uses the email instead of crashing on it', async () => {
  const queries = await be('lib/queries-base.ts');
  assert.match(queries, /decideFirebaseAccount\(/);
  assert.match(queries, /lower\(email\)=lower\(\$1\)/);                 // old mixed-case accounts are found
  assert.doesNotMatch(queries, /ON CONFLICT \(firebase_uid\) DO UPDATE/); // the statement that hit the unique email
  const user = await be('routes/user.ts');
  for (const code of ['NO_PASSWORD_SET', 'ACCOUNT_SUSPENDED', 'INVALID_TOKEN']) assert.ok(user.includes(code), code);
  assert.match(user, /allowCreate: operations\.registrationsEnabled/);
});

test('admin roles are a labelled pill with a confirmation, not an unlabeled switch', async () => {
  const page = await fe('pages/AdminPage.tsx');
  assert.match(page, /<RoleControl /);
  assert.doesNotMatch(page, /<Switch checked=\{isAdmin\}/);
  assert.match(page, /is now an administrator\./);
  assert.match(page, /Administrator access removed\./);
  const role = await fe('components/admin/RoleControl.tsx');
  assert.match(role, /You can't remove your own administrator access\./);
  assert.match(role, /This is the last administrator\./);
  assert.match(role, /Make administrator/);
});

