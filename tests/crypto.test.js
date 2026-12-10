const C = require('../crypto.js'); const assert = require('assert');
(async () => {
  const box = await C.encryptText('hunter22', '{"version":1,"bills":[]}');
  assert.ok(C.isBox(box)); assert.ok(!JSON.stringify(box).includes('bills'));
  assert.strictEqual(await C.decryptText('hunter22', box), '{"version":1,"bills":[]}');
  await assert.rejects(C.decryptText('wrong', box), /wrong-password/);
  const salt = C.newSalt(), k = await C.deriveKey('1234', salt);
  const b2 = await C.encryptWithKey(k, salt, 'hello'); assert.strictEqual(await C.decryptWithKey(await C.deriveKey('1234', C.unb64(b2.salt)), b2), 'hello');
  console.log('crypto tests pass');
})();
