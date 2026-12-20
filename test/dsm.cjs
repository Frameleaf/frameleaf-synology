const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { assertProductRepository } = require('../packaging/release.cjs');

assertProductRepository({ full_name: 'Frameleaf/frameleaf-synology', private: false });
assert.throws(() => assertProductRepository({ full_name: 'Frameleaf/frameleaf-app', private: false }));

const source = fs.readFileSync(path.join(process.env.DSM_SDK_UI || path.join(__dirname, '../dsm/src'), 'FrameleafManager.js'), 'utf8');
const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../dsm/app.config'), 'utf8'));
const name = 'SYNO.SDS.App.FrameleafManager.Instance';
assert.equal(config[name].type, 'app');
assert.equal(config[name].allUsers, false);
assert.equal(config[name].allowMultiInstance, false);
assert.equal(config[name].help, 'helptoc');
if (process.env.DSM_SDK_UI) {
  const generated = JSON.parse(fs.readFileSync(path.join(process.env.DSM_SDK_UI, 'config'), 'utf8'));
  assert.equal(generated['FrameleafManager.js'][name].allUsers, false);
  assert.equal(generated['FrameleafManager.js'][name].allowMultiInstance, false);
}

function findNode(node, predicate) {
  if (!node || typeof node !== 'object') return null;
  if (predicate(node)) return node;
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      const match = findNode(child, predicate);
      if (match) return match;
    }
  }
  return null;
}

async function check(settings, ok = true, options = {}) {
  let fetchCount = 0;
  const listeners = new Map();
  const win = options.window === null ? undefined : {
    ...(options.window || {}),
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      if (listeners.has(type)) listeners.get(type).delete(fn);
    },
  };
  const locationOrigin = options.origin || 'https://nas.example:5001';
  const context = {
    SYNO: { SDS: { App: { FrameleafManager: {} } }, namespace: () => {} },
    Vue: { extend: value => value },
    URL,
    setTimeout,
    clearTimeout,
    location: { hostname: new URL(locationOrigin).hostname, origin: locationOrigin },
    fetch: async (url, fetchOptions) => {
      fetchCount += 1;
      assert.equal(new URL(url, context.location.origin + '/').pathname, '/webman/3rdparty/FrameleafManager/connect.json');
      assert.equal(fetchOptions.credentials, 'same-origin');
      return { ok, json: async () => settings };
    },
  };
  if (win !== undefined) context.window = win;
  vm.runInNewContext(source, context);
  const component = context.SYNO.SDS.App.FrameleafManager.Instance;
  const instance = component.data();
  if (component.methods) {
    for (const [key, fn] of Object.entries(component.methods)) {
      instance[key] = fn.bind(instance);
    }
  }
  if (options.param !== undefined) instance.param = options.param;
  if (options.launchParam !== undefined) instance.launchParam = options.launchParam;
  await component.created.call(instance);
  assert.equal(fetchCount, 1, 'created() must perform only the single connect.json fetch');
  const render = () => {
    const rendered = component.render.call(instance, (type, properties, children) => ({ type, properties, children }));
    assert.equal(rendered.type, 'v-app-instance');
    assert.equal(rendered.children[0].type, 'v-app-window');
    return {
      rendered,
      windowNode: rendered.children[0],
      content: rendered.children[0].children[0],
    };
  };
  const view = render();
  return {
    component,
    instance,
    listeners,
    render,
    windowNode: view.windowNode,
    content: view.content,
    iframe: findNode(view.content, n => n.type === 'iframe'),
  };
}

(async () => {
  const settings = { managerOrigin: 'https://nas.example:5001', dsmOrigin: 'https://nas.example:5001' };

  // Valid primary origin renders iframe with exact src and default window size.
  const valid = await check(settings, true, { window: null });
  assert.equal(valid.instance.error, '');
  assert.equal(valid.content.type, 'div');
  assert.equal(valid.content.properties.class, 'frameleaf-manager-stage');
  assert(valid.iframe, 'Expected iframe inside stage container');
  assert.equal(valid.iframe.type, 'iframe');
  assert.equal(valid.iframe.properties.attrs.src, settings.managerOrigin + '/frameleaf-manager/');
  assert.equal(valid.windowNode.properties.props.width, 1100);
  assert.equal(valid.windowNode.properties.props.height, 760);
  assert.equal(valid.windowNode.properties.props.minWidth, 640);
  assert.equal(valid.windowNode.properties.props.minHeight, 480);
  assert.equal(valid.windowNode.properties.props.resizable, true);

  // Refusal checks for invalid/mismatched managerOrigin, dsmOrigin, and HTTP failure.
  for (const managerOrigin of [
    'http://nas.example:9443',
    'https://other.example:9443',
    'https://user@nas.example:9443',
    'https://nas.example:9443/path',
    'https://nas.example:9443?query=1',
    'https://nas.example:9443#fragment',
    'https://nas.example:9443',
  ]) {
    const refused = await check({ ...settings, managerOrigin });
    assert(refused.instance.error);
    assert.equal(refused.content.type, 'p');
    assert.equal(refused.content.properties.attrs.role, 'alert');
    assert.equal(refused.iframe, null);
  }
  assert((await check({ ...settings, dsmOrigin: 'https://nas.example:5002' })).instance.error);
  assert((await check(settings, false)).instance.error);

  // Multi-origin alias UX: alternate allowed origin shows notice card instead of iframe or alert.
  const multiOriginSettings = {
    managerOrigin: 'https://nas.example:5001',
    dsmOrigin: 'https://nas.example:5001',
    allowedOrigins: ['https://nas.example:5001', 'https://nas.tailnet.ts.net:5001'],
  };
  const alias = await check(multiOriginSettings, true, { origin: 'https://nas.tailnet.ts.net:5001' });
  assert.equal(alias.instance.error, '');
  assert.equal(alias.instance.managerOrigin, '');
  assert.equal(alias.instance.alternateOrigin, 'https://nas.example:5001');
  assert.equal(alias.iframe, null, 'Must never load iframe cross-origin on alternate alias');
  assert.equal(alias.content.type, 'div');
  assert.equal(alias.content.properties.class, 'frameleaf-manager-notice');
  assert.equal(alias.content.properties.attrs.role, 'status');
  assert.equal(findNode(alias.content, n => n.properties && n.properties.attrs && n.properties.attrs.role === 'alert'), null);
  const directLink = findNode(alias.content, n => n.type === 'a');
  assert(directLink, 'Expected direct link to primary DSM origin');
  assert.equal(directLink.properties.attrs.href, 'https://nas.example:5001');
  assert.equal(directLink.properties.attrs.target, '_top');
  assert.equal(directLink.properties.attrs.rel, 'noopener noreferrer');
  assert.equal(directLink.children, 'Open DSM at https://nas.example:5001');

  // Unlisted origin still renders <p role="alert"> error even when allowedOrigins is set.
  const unlisted = await check(multiOriginSettings, true, { origin: 'https://unlisted.example:5001' });
  assert(unlisted.instance.error);
  assert.equal(unlisted.content.type, 'p');
  assert.equal(unlisted.content.properties.attrs.role, 'alert');
  assert.equal(unlisted.iframe, null);

  // Invalid entry in allowedOrigins is rejected.
  for (const badAllowed of [
    ['http://nas.tailnet.ts.net:5001'],
    ['https://nas.tailnet.ts.net:5001/path'],
    ['https://user@nas.tailnet.ts.net:5001'],
    'https://nas.tailnet.ts.net:5001',
  ]) {
    const bad = await check({ ...settings, allowedOrigins: badAllowed });
    assert(bad.instance.error);
    assert.equal(bad.content.type, 'p');
    assert.equal(bad.content.properties.attrs.role, 'alert');
  }

  // Deep-linking via DSM launchParam / param allowlist.
  const deepLinked = await check(settings, true, { param: { page: 'backups' } });
  assert.equal(deepLinked.iframe.properties.attrs.src, 'https://nas.example:5001/frameleaf-manager/#page=backups');

  const deepLinkedLaunchParam = await check(settings, true, { launchParam: { page: '  Server-Backup ' } });
  assert.equal(deepLinkedLaunchParam.iframe.properties.attrs.src, 'https://nas.example:5001/frameleaf-manager/#page=server-backup');

  const deepLinkedString = await check(settings, true, { param: 'storage' });
  assert.equal(deepLinkedString.iframe.properties.attrs.src, 'https://nas.example:5001/frameleaf-manager/#page=storage');

  const invalidSlug = await check(settings, true, { param: { page: '../evil' } });
  assert.equal(invalidSlug.instance.initialPage, '');
  assert.equal(invalidSlug.iframe.properties.attrs.src, 'https://nas.example:5001/frameleaf-manager/');

  // Viewport-clamped window dimensions.
  const midViewport = await check(settings, true, { window: { innerWidth: 800, innerHeight: 600 } });
  assert.equal(midViewport.windowNode.properties.props.width, 752);
  assert.equal(midViewport.windowNode.properties.props.height, 504);

  const smallViewport = await check(settings, true, { window: { innerWidth: 500, innerHeight: 400 } });
  assert.equal(smallViewport.windowNode.properties.props.width, 640);
  assert.equal(smallViewport.windowNode.properties.props.height, 480);

  const largeViewport = await check(settings, true, { window: { innerWidth: 1920, innerHeight: 1080 } });
  assert.equal(largeViewport.windowNode.properties.props.width, 1100);
  assert.equal(largeViewport.windowNode.properties.props.height, 760);

  // Reconnecting state, overlay rendering, manual retry, and same-origin postMessage lifecycle.
  const live = await check(settings, true, { window: { innerWidth: 1200, innerHeight: 900 } });
  live.component.mounted.call(live.instance);
  assert.equal(live.listeners.get('message').size, 1);
  assert.equal(live.instance.reconnecting, false);
  assert.equal(findNode(live.content, n => n.properties && n.properties.class === 'frameleaf-manager-overlay'), null);

  live.instance.onFrameError();
  assert.equal(live.instance.reconnecting, true);
  const reconnectingView = live.render();
  const overlay = findNode(reconnectingView.content, n => n.properties && n.properties.class === 'frameleaf-manager-overlay');
  assert(overlay, 'Expected reconnecting overlay after onFrameError()');
  const retryButton = findNode(overlay, n => n.type === 'button');
  assert(retryButton, 'Expected Retry now button inside overlay');
  assert.equal(retryButton.children, 'Retry now');

  const keyBeforeRetry = live.instance.frameKey;
  retryButton.properties.on.click();
  assert.equal(live.instance.frameKey, keyBeforeRetry + 1);
  assert.equal(live.instance.retryCount, 1);

  // Cross-origin postMessage must be ignored; same-origin manager-ready clears overlay.
  const [onMessageHandler] = [...live.listeners.get('message')];
  onMessageHandler({ origin: 'https://evil.example:5001', data: { type: 'frameleaf:manager-ready' } });
  assert.equal(live.instance.reconnecting, true);

  onMessageHandler({ origin: 'https://nas.example:5001', data: { type: 'frameleaf:manager-ready' } });
  assert.equal(live.instance.reconnecting, false);
  assert.equal(live.instance.retryCount, 0);
  const recoveredView = live.render();
  assert.equal(findNode(recoveredView.content, n => n.properties && n.properties.class === 'frameleaf-manager-overlay'), null);

  onMessageHandler({ origin: 'https://nas.example:5001', data: { type: 'frameleaf:manager-reconnecting' } });
  assert.equal(live.instance.reconnecting, true);

  live.component.beforeDestroy.call(live.instance);
  assert.equal(live.listeners.get('message').size, 0);
  assert.equal(live.instance.retryTimer, null);

  console.log('PASS: native DSM window component, multi-origin alias card, deep-linking, viewport clamping, reconnecting overlay, administrator-only launch and exact HTTPS connection boundary. Vendor SDK and physical DSM qualification remain separate.');
})().catch(error => { console.error(error); process.exitCode = 1; });
