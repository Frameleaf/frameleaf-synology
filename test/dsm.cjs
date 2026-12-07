const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { assertPrivateRepository } = require('../packaging/release.cjs');
assertPrivateRepository({ full_name: 'frameleaf-internal/frameleaf-synology', private: true });
assert.throws(() => assertPrivateRepository({ full_name: 'frameleaf-internal/frameleaf-synology', private: false }));
assert.throws(() => assertPrivateRepository({ full_name: 'Frameleaf/frameleaf-app', private: true }));
const source = fs.readFileSync(path.join(process.env.DSM_SDK_UI || path.join(__dirname, '../dsm/src'), 'FrameleafManager.js'), 'utf8');
const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../dsm/app.config'), 'utf8'));
const name = 'SYNO.SDS.App.FrameleafManager.Instance';
assert.equal(config[name].type, 'app');
assert.equal(config[name].allUsers, false);
assert.equal(config[name].allowMultiInstance, false);
if (process.env.DSM_SDK_UI) {
  const generated = JSON.parse(fs.readFileSync(path.join(process.env.DSM_SDK_UI, 'config'), 'utf8'));
  assert.equal(generated['FrameleafManager.js'][name].allUsers, false);
  assert.equal(generated['FrameleafManager.js'][name].allowMultiInstance, false);
}
async function check(settings, ok = true) {
  const context = { SYNO: { SDS: { App: { FrameleafManager: {} } }, namespace: () => {} },
    Vue: { extend: value => value }, URL, location: { hostname: 'nas.example', origin: 'https://nas.example:5001' },
    fetch: async (url, options) => {
      assert.equal(new URL(url, context.location.origin + '/').pathname, '/webman/3rdparty/FrameleafManager/connect.json');
      assert.equal(options.credentials, 'same-origin');
      return { ok, json: async () => settings };
    } };
  vm.runInNewContext(source, context);
  const component = context.SYNO.SDS.App.FrameleafManager.Instance;
  const instance = component.data();
  await component.created.call(instance);
  const rendered = component.render.call(instance, (type, properties, children) => ({ type, properties, children }));
  assert.equal(rendered.type, 'v-app-instance');
  assert.equal(rendered.children[0].type, 'v-app-window');
  return { instance, content: rendered.children[0].children[0] };
}
(async () => {
  const settings = { managerOrigin: 'https://nas.example:5001', dsmOrigin: 'https://nas.example:5001' };
  const valid = await check(settings);
  assert.equal(valid.instance.error, '');
  assert.equal(valid.content.type, 'iframe');
  assert.equal(valid.content.properties.attrs.src, settings.managerOrigin + '/frameleaf-manager/');
  for (const managerOrigin of ['http://nas.example:9443', 'https://other.example:9443',
    'https://user@nas.example:9443', 'https://nas.example:9443/path',
    'https://nas.example:9443?query=1', 'https://nas.example:9443#fragment', 'https://nas.example:9443']) {
    const refused = await check({ ...settings, managerOrigin });
    assert(refused.instance.error);
    assert.equal(refused.content.type, 'p');
  }
  assert((await check({ ...settings, dsmOrigin: 'https://nas.example:5002' })).instance.error);
  assert((await check(settings, false)).instance.error);
  console.log('PASS: native DSM window component, administrator-only launch and exact HTTPS connection boundary. Vendor SDK and physical DSM qualification remain separate.');
})().catch(error => { console.error(error); process.exitCode = 1; });
