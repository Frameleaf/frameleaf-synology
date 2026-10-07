/* Original Frameleaf DSM integration. DSM supplies Vue and native window components. */
SYNO.namespace('SYNO.SDS.App.FrameleafManager');
SYNO.SDS.App.FrameleafManager.Instance = Vue.extend({
  data: function () { return { managerOrigin: '', error: '' }; },
  created: async function () {
    try {
      const response = await fetch('/webman/3rdparty/FrameleafManager/connect.json', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error('Package connection settings are unavailable.');
      const settings = await response.json();
      const origin = new URL(settings.managerOrigin);
      if (origin.protocol !== 'https:' || origin.origin !== settings.managerOrigin || origin.pathname !== '/' ||
          origin.username || origin.password || origin.origin !== location.origin || settings.dsmOrigin !== location.origin)
        throw new Error('Open DSM using the HTTPS hostname and port configured during installation.');
      this.managerOrigin = origin.origin;
    } catch (error) { this.error = error.message; }
  },
  render: function (h) {
    const content = this.error ? h('p', { attrs: { role: 'alert' } }, this.error) :
      this.managerOrigin ? h('iframe', {
        attrs: { src: this.managerOrigin + '/frameleaf-manager/', title: 'Frameleaf Manager', referrerpolicy: 'no-referrer',
          sandbox: 'allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-popups-to-escape-sandbox' },
        class: 'frameleaf-manager-frame',
      }) : h('p', 'Connecting to Manager…');
    return h('v-app-instance', { props: { className: 'SYNO.SDS.App.FrameleafManager.Instance' } }, [
      h('v-app-window', { props: { width: 1100, height: 760, resizable: true },
        attrs: { 'syno-id': 'SYNO.SDS.App.FrameleafManager.Window' }, class: 'frameleaf-manager-window' }, [content]),
    ]);
  },
});
