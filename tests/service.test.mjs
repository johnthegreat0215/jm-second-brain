import test from 'node:test';
import assert from 'node:assert/strict';
import { b64, cleanTimes, dueNow, pushAddress, unb64 } from '../service/rules.js';

test('only real push services can be called', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/abc', 'https://web.push.apple.com/Q', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-am3p.notify.windows.com/w/?token=x']) assert.equal(pushAddress(ok), ok);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://evilpush.apple.com.co/', 'https://notpush.apple.com/x', 'https://a@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8080/x', 'https://localhost/x', 'nope', null, 5]) assert.equal(pushAddress(bad), null, String(bad));
});
test('times are tidied', () => {
  const now = 1_000_000_000_000;
  assert.deepEqual(cleanTimes([now + 125_000, now + 125_000, now - 5, 'x', NaN, now + 600 * 864e5, now + 61_000], now).length, 2);
  assert.equal(cleanTimes('no', now), null);
});
test('what rings now', () => {
  const now = 1e12, h = 3600_000;
  assert.deepEqual(dueNow([now - 1, now + h], now), { ring: true, rest: [now + h] });
  assert.deepEqual(dueNow([now - 3 * h, now + h], now), { ring: false, rest: [now + h] });
});
test('encoding', () => { const b = crypto.getRandomValues(new Uint8Array(65)); assert.deepEqual(unb64(b64(b)), b); });
