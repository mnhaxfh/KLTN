import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import type { DisplayProfile, ProfileDriver } from '../src/sessionCache.ts';

registerHooks({ resolve(specifier, context, next) {
  return next(specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) ? `${specifier}.ts` : specifier, context);
} });
const { DisplayProfileCache } = await import('../src/sessionCache.ts');
const { mergeDisplayProfile, profileText, profileVersion } = await import('../src/displayProfile.ts');

const version = (microseconds: number) => `2030-01-01T00:00:00.${String(microseconds).padStart(6, '0')}+00:00`;
const a = JSON.stringify(['sid-a', 'user-a', 'doctor']);
const b = JSON.stringify(['sid-b', 'user-b', 'doctor']);
function fixture() {
  let record: unknown;
  const driver: ProfileDriver = {
    transact: async change => change(record, value => { record = structuredClone(value); }),
  };
  const cache = new DisplayProfileCache(driver);
  const publish = (profile: Partial<DisplayProfile>, owns = true) => cache.publish({
    identity: a, version: version(1), name: 'Original', email: 'old@example.test', ...profile,
  }, () => owns);
  return { cache, publish, replace: (value: unknown) => { record = value; } };
}

test('display fallback is scoped to user and role and hides internal email', () => {
  const user = { id: 'a', role: 'doctor', email: 'a@dentai.local', full_name: 'Tên A', display_email: 'a@example.test' };
  const partial = { ...user, full_name: null, display_email: 'a@dentai.local' };
  assert.equal(mergeDisplayProfile(partial, user).display_email, 'a@example.test');
  assert.equal(mergeDisplayProfile({ ...partial, id: 'b' }, user).full_name, undefined);
  assert.equal(mergeDisplayProfile({ ...partial, role: 'admin' }, user).display_email, undefined);
  assert.equal(profileText('a@DENTAI.LOCAL'), undefined);
});

test('profile timestamps distinguish updates within the same millisecond', () => {
  assert.equal(profileVersion(version(2)), version(2));
  assert.ok(version(2) > version(1));
  assert.equal(profileVersion('2030-01-01T00:00:00Z'), undefined);
  assert.equal(profileVersion(null), undefined);
});

test('a response read earlier loses even if it finishes after a newer writer', async () => {
  const { cache, publish } = fixture();
  await publish({ name: 'New', version: version(3) });
  const stale = await publish({ name: 'Old', version: version(2) });
  assert.equal(stale.changed, false);
  assert.equal(stale.profile?.name, 'New');
  assert.equal((await cache.read(a))?.name, 'New');
});

test('partial newer profile keeps display fields for that identity only', async () => {
  const { cache, publish } = fixture();
  await publish({});
  await publish({ email: undefined, name: 'New', version: version(2) });
  assert.equal((await cache.read(a))?.email, 'old@example.test');
  await publish({ identity: b, email: undefined, name: 'Other', version: version(3) });
  assert.equal((await cache.read(b))?.email, undefined);
  assert.equal(await cache.read(a), null);
});

test('an older identity cannot replace or delete the current profile', async () => {
  const { cache, publish } = fixture();
  await publish({ identity: b, version: version(3), name: 'Current' });
  assert.deepEqual(await publish({ version: version(2) }), { changed: false, profile: null });
  await cache.forget(a);
  assert.equal((await cache.read(b))?.name, 'Current');
});

test('ownership must still hold at the transactional write', async () => {
  const { cache, publish } = fixture();
  await publish({});
  assert.deepEqual(await publish({ version: version(2), name: 'Late' }, false), { changed: false, profile: null });
  assert.equal((await cache.read(a))?.name, 'Original');
});

test('a corrupt record never supplies data and the next verified writer can replace it', async () => {
  const { cache, publish, replace } = fixture();
  replace({ identity: a, version: 'invalid', name: 'Corrupt', token: 'not-a-credential' });
  assert.equal(await cache.read(a), null);
  await publish({});
  assert.equal((await cache.read(a))?.name, 'Original');
});
