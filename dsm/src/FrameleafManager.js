/* Original Frameleaf DSM integration. DSM supplies Vue and native window components. */
(function () {
  'use strict';

  const ALLOWED_PAGES = [
    'overview',
    'setup',
    'services',
    'storage',
    'server-backup',
    'backups',
    'updates',
    'activity',
    'settings',
  ];
  const RETRY_INTERVAL_MS = 4000;
  const ORIGIN_ERROR = 'Open DSM using the HTTPS hostname and port configured during installation.';

  function parseStrictHttpsOrigin(value) {
    if (typeof value !== 'string' || !value) return null;
    let parsed;
    try {
      parsed = new URL(value);
    } catch (e) {
      return null;
    }
    if (
      parsed.protocol !== 'https:' ||
      parsed.origin !== value ||
      parsed.pathname !== '/' ||
      parsed.search !== '' ||
      parsed.hash !== '' ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    return parsed.origin;
  }

  function computeWindowSize() {
    if (
      typeof window !== 'undefined' &&
      Number.isFinite(window.innerWidth) &&
      Number.isFinite(window.innerHeight)
    ) {
      return {
        width: Math.min(1100, Math.max(640, window.innerWidth - 48)),
        height: Math.min(760, Math.max(480, window.innerHeight - 96)),
      };
    }
    return { width: 1100, height: 760 };
  }

  function resolveInitialPage(ctx) {
    let raw = '';
    if (ctx) {
      if (ctx.param && typeof ctx.param === 'object' && typeof ctx.param.page === 'string') {
        raw = ctx.param.page;
      } else if (ctx.launchParam && typeof ctx.launchParam === 'object' && typeof ctx.launchParam.page === 'string') {
        raw = ctx.launchParam.page;
      } else if (typeof ctx.param === 'string') {
        raw = ctx.param;
      } else if (typeof ctx.launchParam === 'string') {
        raw = ctx.launchParam;
      }
    }
    const slug = raw.trim().toLowerCase();
    return ALLOWED_PAGES.indexOf(slug) !== -1 ? slug : '';
  }

  SYNO.namespace('SYNO.SDS.App.FrameleafManager');
  SYNO.SDS.App.FrameleafManager.Instance = Vue.extend({
    props: ['param', 'launchParam'],
    data: function () {
      const size = computeWindowSize();
      return {
        managerOrigin: '',
        alternateOrigin: '',
        error: '',
        initialPage: '',
        reconnecting: false,
        retryCount: 0,
        frameKey: 0,
        retryTimer: null,
        windowWidth: size.width,
        windowHeight: size.height,
      };
    },
    created: async function () {
      this.initialPage = resolveInitialPage(this);
      try {
        const response = await fetch('/webman/3rdparty/FrameleafManager/connect.json', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('Package connection settings are unavailable.');
        const settings = await response.json();
        if (!settings || typeof settings !== 'object') throw new Error(ORIGIN_ERROR);
        const managerOrigin = parseStrictHttpsOrigin(settings.managerOrigin);
        const dsmOrigin = parseStrictHttpsOrigin(settings.dsmOrigin);
        if (!managerOrigin || !dsmOrigin || managerOrigin !== dsmOrigin) {
          throw new Error(ORIGIN_ERROR);
        }
        const allowedOrigins = [];
        if (settings.allowedOrigins !== undefined) {
          if (!Array.isArray(settings.allowedOrigins)) throw new Error(ORIGIN_ERROR);
          for (let i = 0; i < settings.allowedOrigins.length; i += 1) {
            const candidate = parseStrictHttpsOrigin(settings.allowedOrigins[i]);
            if (!candidate) throw new Error(ORIGIN_ERROR);
            if (allowedOrigins.indexOf(candidate) === -1) allowedOrigins.push(candidate);
          }
        }
        if (location.origin === managerOrigin) {
          this.managerOrigin = managerOrigin;
        } else if (allowedOrigins.indexOf(location.origin) !== -1) {
          this.alternateOrigin = managerOrigin;
        } else {
          throw new Error(ORIGIN_ERROR);
        }
      } catch (error) {
        this.error = error && error.message ? error.message : ORIGIN_ERROR;
      }
    },
    mounted: function () {
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        this._boundOnMessage = this.onMessage.bind(this);
        window.addEventListener('message', this._boundOnMessage);
      }
    },
    beforeDestroy: function () {
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function' && this._boundOnMessage) {
        window.removeEventListener('message', this._boundOnMessage);
        this._boundOnMessage = null;
      }
      if (typeof this.clearRetryTimer === 'function') {
        this.clearRetryTimer();
      } else if (this.retryTimer !== null && typeof clearTimeout === 'function') {
        clearTimeout(this.retryTimer);
        this.retryTimer = null;
      }
    },
    methods: {
      clearRetryTimer: function () {
        if (this.retryTimer !== null) {
          if (typeof clearTimeout === 'function') clearTimeout(this.retryTimer);
          this.retryTimer = null;
        }
      },
      scheduleRetry: function () {
        if (this.retryTimer !== null || typeof setTimeout !== 'function') return;
        const self = this;
        this.retryTimer = setTimeout(function () {
          self.retryTimer = null;
          if (!self.reconnecting) return;
          self.retryCount += 1;
          self.frameKey += 1;
          self.scheduleRetry();
        }, RETRY_INTERVAL_MS);
        if (this.retryTimer && typeof this.retryTimer.unref === 'function') {
          this.retryTimer.unref();
        }
      },
      retryNow: function () {
        this.clearRetryTimer();
        this.retryCount += 1;
        this.frameKey += 1;
        if (this.reconnecting) this.scheduleRetry();
      },
      onFrameError: function () {
        this.reconnecting = true;
        this.scheduleRetry();
      },
      onMessage: function (event) {
        if (!event || event.origin !== location.origin || !event.data || typeof event.data !== 'object') {
          return;
        }
        if (event.data.type === 'frameleaf:manager-reconnecting') {
          this.reconnecting = true;
          this.scheduleRetry();
        } else if (event.data.type === 'frameleaf:manager-ready') {
          this.clearRetryTimer();
          this.reconnecting = false;
          this.retryCount = 0;
        }
      },
    },
    render: function (h) {
      let content;
      if (this.error) {
        content = h('p', { class: 'frameleaf-manager-error', attrs: { role: 'alert' } }, this.error);
      } else if (this.alternateOrigin) {
        content = h('div', { class: 'frameleaf-manager-notice', attrs: { role: 'status' } }, [
          h('div', { class: 'frameleaf-manager-notice-card' }, [
            h('h2', { class: 'frameleaf-manager-notice-title' }, 'Open DSM at the Primary Address'),
            h(
              'p',
              { class: 'frameleaf-manager-notice-body' },
              'Frameleaf Manager is bound to its primary DSM HTTPS origin (' +
                this.alternateOrigin +
                ') for frame security and cannot load inside this alternate address.'
            ),
            h(
              'a',
              {
                class: 'frameleaf-manager-notice-link',
                attrs: {
                  href: this.alternateOrigin,
                  target: '_top',
                  rel: 'noopener noreferrer',
                },
              },
              'Open DSM at ' + this.alternateOrigin
            ),
            h(
              'p',
              { class: 'frameleaf-manager-notice-tip' },
              'Tip: You can change the primary DSM origin during a Package Center upgrade.'
            ),
          ]),
        ]);
      } else if (this.managerOrigin) {
        const frameSrc =
          this.managerOrigin +
          '/frameleaf-manager/' +
          (this.initialPage ? '#page=' + this.initialPage : '');
        const stageChildren = [
          h('iframe', {
            key: this.frameKey,
            attrs: {
              src: frameSrc,
              title: 'Frameleaf Manager',
              referrerpolicy: 'no-referrer',
              sandbox:
                'allow-scripts allow-same-origin allow-forms allow-downloads allow-popups allow-popups-to-escape-sandbox',
            },
            class: 'frameleaf-manager-frame',
            on: { error: this.onFrameError },
          }),
        ];
        if (this.reconnecting) {
          stageChildren.push(
            h(
              'div',
              { class: 'frameleaf-manager-overlay', attrs: { role: 'status', 'aria-live': 'polite' } },
              [
                h('div', { class: 'frameleaf-manager-overlay-card' }, [
                  h('p', { class: 'frameleaf-manager-overlay-title' }, 'Reconnecting to Frameleaf Manager…'),
                  h(
                    'p',
                    { class: 'frameleaf-manager-overlay-body' },
                    this.retryCount > 0
                      ? 'Waiting for Frameleaf Manager to come back online (attempt ' + this.retryCount + ').'
                      : 'Waiting for Frameleaf Manager to come back online. Retrying automatically every few seconds.'
                  ),
                  h(
                    'button',
                    {
                      class: 'frameleaf-manager-retry-button',
                      attrs: { type: 'button' },
                      on: { click: this.retryNow },
                    },
                    'Retry now'
                  ),
                ]),
              ]
            )
          );
        }
        content = h('div', { class: 'frameleaf-manager-stage' }, stageChildren);
      } else {
        content = h('p', { class: 'frameleaf-manager-loading' }, 'Connecting to Manager…');
      }

      return h('v-app-instance', { props: { className: 'SYNO.SDS.App.FrameleafManager.Instance' } }, [
        h(
          'v-app-window',
          {
            props: {
              width: this.windowWidth,
              height: this.windowHeight,
              minWidth: 640,
              minHeight: 480,
              resizable: true,
            },
            attrs: { 'syno-id': 'SYNO.SDS.App.FrameleafManager.Window' },
            class: 'frameleaf-manager-window',
          },
          [content]
        ),
      ]);
    },
  });
})();
