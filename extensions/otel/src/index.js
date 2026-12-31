(function() {
  'use strict';

  var DEFAULT_CONFIG = {
    extensionName: 'otel-extension',
    requestTimeoutMs: 8000
  };

  function toPositiveInt(value, fallback) {
    var n = Number(value);
    // Require a positive *integer*: a fractional value like 0.5 would make
    // setTimeout(fn, 0.5) fire almost immediately -- the same near-instant-abort
    // failure mode we reject NaN/invalid config for. Round down so a benign
    // "8000.0" still works, then re-check it stayed positive (floor of a negative
    // or NaN can't be > 0, so it falls back).
    n = Math.floor(n);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  }

  // Only allow links to navigate to http(s) URLs or absolute same-origin paths
  // (a single leading "/", e.g. "/foo"); bare relative paths and every other
  // scheme are rejected. Backend-supplied URLs are untrusted; a `javascript:`/
  // `data:` href would execute in the Argo CD origin (XSS) when clicked.
  function safeHref(url) {
    if (typeof url !== 'string') {
      return null;
    }
    // Strip tab/newline/CR anywhere in the string BEFORE the scheme/path checks:
    // the URL parser removes U+0009/U+000A/U+000D during parsing, so "/\t/evil.com"
    // would pass the "single leading slash" test here yet resolve to the
    // protocol-relative "//evil.com" (cross-origin) once the browser parses it.
    var trimmed = url.replace(/[\t\n\r]/g, '').trim();
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed;
    }
    // Same-origin absolute path only. Reject a second "/" OR "\" after the
    // leading slash: browsers normalize "\" to "/" for special schemes, so
    // "/\evil.com" (and "//host") resolve cross-origin -- an open redirect.
    if (/^\/(?![/\\])/.test(trimmed)) {
      return trimmed;
    }
    return null;
  }

  function readConfig() {
    var runtime = window.__OTEL_EXTENSION_CONFIG__ || {};
    return {
      extensionName: runtime.extensionName || DEFAULT_CONFIG.extensionName,
      // Guard against non-numeric config: Number('fast') -> NaN, and
      // setTimeout(fn, NaN) fires immediately, aborting every request.
      requestTimeoutMs: toPositiveInt(runtime.requestTimeoutMs, DEFAULT_CONFIG.requestTimeoutMs)
    };
  }

  function getApplication(props) {
    return props && (props.application || props.item || props);
  }

  function getApplicationName(application) {
    return (application && application.metadata && application.metadata.name) || (application && application.name) || '';
  }

  function getApplicationNamespace(application) {
    return (application && application.metadata && application.metadata.namespace) || (application && application.namespace) || 'argocd';
  }

  function getProjectName(application) {
    return (application && application.spec && application.spec.project) || 'default';
  }

  // Logo shown in place of the old "OTEL" header. Overridable via runtime config
  // (window.__OTEL_EXTENSION_CONFIG__.logoUrl); defaults to the GlueOps GitHub avatar.
  // Run the override through safeHref as scheme hardening only: it rejects
  // javascript:/data:/other non-http(s) schemes and scheme-relative ("//host")
  // tricks, falling back to the default when unusable. NOTE: safeHref allows ANY
  // http(s) host -- this is NOT a host allowlist, so a configured logoUrl can
  // still load cross-origin, as the default github.com avatar already does.
  var DEFAULT_LOGO_URL = 'https://github.com/GlueOps.png';
  var GLUEOPS_LOGO_URL = safeHref(window.__OTEL_EXTENSION_CONFIG__ && window.__OTEL_EXTENSION_CONFIG__.logoUrl) || DEFAULT_LOGO_URL;

  // Detect the active Argo CD theme. Argo CD wraps its UI in a `.theme-dark` / `.theme-light`
  // element; fall back to the OS preference when neither is present.
  function detectTheme() {
    try {
      if (document.querySelector('.theme-dark')) {
        return 'dark';
      }
      if (document.querySelector('.theme-light')) {
        return 'light';
      }
    } catch (err) {
      // Ignore DOM access failures.
    }
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  }

  // Track the theme reactively so the panel re-colors when the user toggles dark/light.
  function useArgoTheme() {
    var _React$useState = React.useState(detectTheme());
    var theme = _React$useState[0];
    var setTheme = _React$useState[1];

    React.useEffect(function() {
      var update = function() { setTheme(detectTheme()); };
      var observer = new MutationObserver(update);
      try {
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        if (document.body) {
          // Argo CD toggles the `theme-*` class on the root/body element. Observe
          // only those two nodes' class attribute -- NOT the whole subtree, which
          // would fire the callback on every unrelated DOM class change.
          observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        }
      } catch (err) {
        // Ignore observe failures.
      }
      update();
      return function() { observer.disconnect(); };
    }, []);

    return theme;
  }

  // Black parts of the logo disappear on a dark background.
  var LOGO_OUTLINE = ['1px 0', '-1px 0', '0 1px', '0 -1px'].map(function(offset) {
    return 'drop-shadow(' + offset + ' 0 #ffffff)';
  }).join(' ');

  // The colors of the cluster-info page (GlueOps/cluster-information-help-page-html). Its yellow is
  // hard to read on white, so the light theme has its filled green buttons.
  function getPalette(theme) {
    if (theme === 'dark') {
      return {
        panelBg: '#1e293b',
        panelBorder: '1px solid #334155',
        nameText: '#e2e8f0',
        logoFilter: LOGO_OUTLINE,
        chipBg: 'transparent',
        chipBorder: '1px solid #f4c624',
        chipText: '#f4c624',
        chipArrow: '#f4c624',
        menuBg: '#1e293b',
        menuBorder: '1px solid #334155',
        menuItemText: '#e2e8f0',
        menuDivider: '1px solid #334155'
      };
    }
    return {
      panelBg: 'transparent',
      panelBorder: '1px solid #cbd5e1',
      nameText: '#0f172a',
      logoFilter: 'none',
      chipBg: '#084218',
      chipBorder: '1px solid #084218',
      chipText: '#ffffff',
      chipArrow: '#f4c624',
      menuBg: '#ffffff',
      menuBorder: '1px solid #cbd5e1',
      menuItemText: '#0f172a',
      menuDivider: '1px solid #e2e8f0'
    };
  }

  // The name stays when the image can't load (e.g. CSP/offline).
  function GlueOpsLogo(props) {
    var _React$useState = React.useState(false);
    var failed = _React$useState[0];
    var setFailed = _React$useState[1];

    return React.createElement('div', {
      title: 'GlueOps panel v' + __EXTENSION_VERSION__,
      style: { display: 'flex', alignItems: 'center', gap: '8px', width: 'fit-content', height: '26px', marginBottom: '10px' }
    },
      failed ? null : React.createElement('img', {
        src: GLUEOPS_LOGO_URL,
        alt: '',
        style: { height: '26px', width: 'auto', display: 'block', filter: props.palette.logoFilter },
        onError: function() { setFailed(true); }
      }),
      React.createElement('span', { style: { fontWeight: 700, fontSize: '13px', color: props.palette.nameText } }, 'GlueOps')
    );
  }

  function buildExtensionUrl(extensionName, path) {
    return '/extensions/' + extensionName + path;
  }

  function buildHeaders(application) {
    var headers = new Headers();
    headers.set('Accept', 'application/json');
    headers.set('Argocd-Application-Name', getApplicationNamespace(application) + ':' + getApplicationName(application));
    headers.set('Argocd-Project-Name', getProjectName(application));

    try {
      var token = window.localStorage.getItem('argocd.token');
      if (token) {
        headers.set('Authorization', 'Bearer ' + token);
      }
    } catch (err) {
      // Ignore localStorage failures.
    }

    return headers;
  }

  function fetchJson(url, headers, timeoutMs) {
    var controller = new AbortController();
    var timeoutId = window.setTimeout(function() { controller.abort(); }, timeoutMs);

    return fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: headers,
      signal: controller.signal
    }).then(function(response) {
      if (!response.ok) {
        var error = new Error('Request failed (' + response.status + ')');
        error.status = response.status;
        throw error;
      }
      return response.json();
    }).then(function(body) {
      window.clearTimeout(timeoutId);
      return body;
    }, function(err) {
      window.clearTimeout(timeoutId);
      throw err;
    });
  }

  function fetchLinks(config, application, headers) {
    // Fetch context-aware links from backend
    var url = buildExtensionUrl(config.extensionName, '/api/links');
    return fetchJson(url, headers, config.requestTimeoutMs)
      .then(function(payload) {
        var safe = payload && typeof payload === 'object' ? payload : {};
        return { failed: false, categories: Array.isArray(safe.categories) ? safe.categories : [] };
      })
      .catch(function(err) {
        // No status: the network, a timeout or an answer that isn't JSON.
        return { failed: true, status: err && err.status, categories: [] };
      });
  }

  // Keeps the links when the user leaves an application and comes back. Keyed per
  // application so switching apps never shows another app's links.
  var linksCache = {};
  var CACHE_TTL_MS = 5 * 60 * 1000;

  // The wait after each failed call in a row; the last one repeats. A cluster can run the
  // extension without its backend, so an open page must not keep asking often.
  var RETRY_DELAYS_MS = [3 * 1000, 60 * 1000, 5 * 60 * 1000];

  function cacheKey(namespace, name) {
    return namespace + '/' + name;
  }

  function useCategories(application) {
    var appName = getApplicationName(application);
    var appNamespace = getApplicationNamespace(application);
    var projectName = getProjectName(application);
    var key = cacheKey(appNamespace, appName);

    var _React$useState = React.useState({ key: '', categories: [] });
    var loaded = _React$useState[0];
    var setLoaded = _React$useState[1];

    // Argo CD passes a new application object on every update, so depend on its names only.
    React.useEffect(function() {
      var cached = linksCache[key];
      if (!appName || (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS)) {
        return;
      }

      var active = true;
      var failures = 0;
      var timer = null;
      var retryWhenVisible = false;
      var config = readConfig();

      function load() {
        fetchLinks(config, application, buildHeaders(application)).then(function(result) {
          if (!active) {
            return;
          }
          if (result.failed) {
            // A 4xx is an answer about this application, such as a missing permission.
            if (!(result.status >= 400 && result.status < 500)) {
              timer = window.setTimeout(retry, RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)]);
              failures += 1;
            }
            return;
          }
          // An empty answer must not replace links already on screen.
          if (cached && cached.categories.length > 0 && result.categories.length === 0) {
            return;
          }
          linksCache[key] = { categories: result.categories, fetchedAt: Date.now() };
          setLoaded({ key: key, categories: result.categories });
        });
      }

      function retry() {
        if (document.hidden) {
          retryWhenVisible = true;
          return;
        }
        load();
      }

      function onVisibilityChange() {
        if (retryWhenVisible && !document.hidden) {
          retryWhenVisible = false;
          load();
        }
      }

      document.addEventListener('visibilitychange', onVisibilityChange);
      load();

      return function() {
        active = false;
        window.clearTimeout(timer);
        document.removeEventListener('visibilitychange', onVisibilityChange);
      };
    }, [appName, appNamespace, projectName]);

    if (loaded.key === key) {
      return loaded.categories;
    }
    return appName && linksCache[key] ? linksCache[key].categories : [];
  }

  // Backend-supplied URLs are untrusted, so only links that survive safeHref count.
  function usableCategories(categories) {
    return categories.map(function(category) {
      var links = category && Array.isArray(category.links) ? category.links : [];
      return Object.assign({}, category, {
        links: links.filter(function(link) { return link && safeHref(link.url); })
      });
    }).filter(function(category) { return category.links.length > 0; });
  }

  function StatusPanel(props) {
    var application = getApplication(props);
    var palette = getPalette(useArgoTheme());
    var categories = usableCategories(useCategories(application));

    // Render nothing without links, so the extension can run on clusters without its backend.
    if (categories.length === 0) {
      return null;
    }

    return React.createElement(
      'div',
      { style: { padding: '8px', border: palette.panelBorder, borderRadius: '12px', backgroundColor: palette.panelBg, color: 'inherit' } },
      React.createElement(GlueOpsLogo, { palette: palette }),
      React.createElement(LinkButtons, {
        key: cacheKey(getApplicationNamespace(application), getApplicationName(application)),
        categories: categories,
        palette: palette
      })
    );
  }

  function buttonStyle(palette) {
    return {
      display: 'inline-flex',
      alignItems: 'center',
      padding: '6px 10px',
      backgroundColor: palette.chipBg,
      border: palette.chipBorder,
      borderRadius: '8px',
      color: palette.chipText,
      textDecoration: 'none',
      fontFamily: 'inherit',
      fontSize: '11px',
      fontWeight: 600,
      lineHeight: 'inherit',
      cursor: 'pointer'
    };
  }

  // Argo CD's own styles hide the focus outline. It is inside the button, or it would merge with the border.
  var FOCUS_CSS = '.glueops-links :focus-visible { outline: 2px solid currentColor !important; outline-offset: -4px; }';

  // Always a menu, also with one link, so that it is clear what the link opens.
  var MENU_IDS = ['vault-secrets', 'deployment-config', 'more'];

  function LinkButtons(props) {
    var _React$useState = React.useState(null);
    var openKey = _React$useState[0];
    var setOpenKey = _React$useState[1];

    return React.createElement('div', { className: 'glueops-links', style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
      React.createElement('style', null, FOCUS_CSS),
      props.categories.map(function(category, idx) {
        // The index keeps two categories with the same or no id apart.
        var key = category.id + '-' + idx;
        var hint = category.status === 'degraded'
          ? 'Best-effort: the exact workload could not be determined, so these links filter on the application name.'
          : undefined;

        if (category.links.length === 1 && MENU_IDS.indexOf(category.id) === -1) {
          return React.createElement('a', {
            key: key,
            href: safeHref(category.links[0].url),
            target: '_blank',
            rel: 'noopener noreferrer',
            title: hint,
            style: buttonStyle(props.palette)
          }, category.label);
        }

        return React.createElement(LinkMenu, {
          key: key,
          label: category.label,
          hint: hint,
          links: category.links,
          palette: props.palette,
          open: openKey === key,
          onToggle: function() { setOpenKey(openKey === key ? null : key); },
          onClose: function() { setOpenKey(null); }
        });
      })
    );
  }

  var MENU_MARGIN_PX = 8;

  // Argo CD's status bar cuts off anything that sticks out of it, except position: fixed.
  function placeMenu(button, menu) {
    // The browser narrows a box near the right edge, so measure it at the left one.
    menu.style.left = '0';
    var rect = button.getBoundingClientRect();
    var below = window.innerHeight - rect.bottom - 2 * MENU_MARGIN_PX;
    var above = rect.top - 2 * MENU_MARGIN_PX;
    var openUp = menu.scrollHeight > below && above > below;
    var left = Math.min(rect.left, window.innerWidth - menu.offsetWidth - MENU_MARGIN_PX);

    menu.style.left = Math.max(MENU_MARGIN_PX, left) + 'px';
    menu.style.maxHeight = (openUp ? above : below) + 'px';
    menu.style.top = openUp ? 'auto' : rect.bottom + 4 + 'px';
    menu.style.bottom = openUp ? window.innerHeight - rect.top + 4 + 'px' : 'auto';
  }

  function LinkMenu(props) {
    var palette = props.palette;
    var rootRef = React.useRef(null);
    var buttonRef = React.useRef(null);
    var menuRef = React.useRef(null);

    function closeToButton() {
      props.onClose();
      buttonRef.current.focus();
    }

    // Argo CD re-renders the panel often, so place the menu again each time.
    React.useLayoutEffect(function() {
      if (props.open) {
        placeMenu(buttonRef.current, menuRef.current);
      }
    });

    // A layout effect, so that Escape already works right after the click.
    React.useLayoutEffect(function() {
      if (!props.open) {
        return;
      }

      function onMouseDown(event) {
        if (!rootRef.current.contains(event.target)) {
          props.onClose();
        }
      }
      function onKeyDown(event) {
        if (event.key === 'Escape') {
          // Argo CD reacts to Escape too.
          event.stopPropagation();
          closeToButton();
        }
      }
      function onScroll(event) {
        if (!menuRef.current.contains(event.target)) {
          props.onClose();
        }
      }

      // Scroll events don't bubble, so listen in the capture phase.
      document.addEventListener('mousedown', onMouseDown, true);
      document.addEventListener('keydown', onKeyDown, true);
      document.addEventListener('scroll', onScroll, true);
      window.addEventListener('resize', props.onClose);
      return function() {
        document.removeEventListener('mousedown', onMouseDown, true);
        document.removeEventListener('keydown', onKeyDown, true);
        document.removeEventListener('scroll', onScroll, true);
        window.removeEventListener('resize', props.onClose);
      };
    }, [props.open]);

    return React.createElement('div', {
      ref: rootRef,
      onBlur: function(event) {
        // Without a new target, focus went nowhere: Safari does that on every mouse click.
        if (props.open && event.relatedTarget && !rootRef.current.contains(event.relatedTarget)) {
          props.onClose();
        }
      }
    },
      React.createElement('button', {
        ref: buttonRef,
        type: 'button',
        title: props.hint,
        'aria-expanded': props.open,
        onClick: props.onToggle,
        style: buttonStyle(palette)
      },
        props.label,
        React.createElement('span', { 'aria-hidden': true, style: { marginLeft: '6px', fontSize: '9px', color: palette.chipArrow } }, '▼')
      ),
      props.open ? React.createElement('div', {
        ref: menuRef,
        style: {
          position: 'fixed',
          // Above the page, below Argo CD's sliding panels (20).
          zIndex: 15,
          boxSizing: 'border-box',
          minWidth: '220px',
          maxWidth: 'min(480px, calc(100vw - ' + 2 * MENU_MARGIN_PX + 'px))',
          overflowY: 'auto',
          backgroundColor: palette.menuBg,
          border: palette.menuBorder,
          borderRadius: '10px',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.25)'
        }
      },
        props.links.map(function(link, linkIdx) {
          return React.createElement('a', {
            key: linkIdx,
            href: safeHref(link.url),
            target: '_blank',
            rel: 'noopener noreferrer',
            onClick: closeToButton,
            style: {
              display: 'block',
              padding: '8px 10px',
              textDecoration: 'none',
              color: palette.menuItemText,
              fontSize: '11px',
              overflowWrap: 'anywhere',
              borderBottom: linkIdx < props.links.length - 1 ? palette.menuDivider : 'none'
            }
          }, link.label || link.url);
        })
      ) : null
    );
  }

  function initExtension() {
    if (typeof window.extensionsAPI === 'undefined') {
      setTimeout(initExtension, 500);
      return;
    }

    var extensionsAPI = window.extensionsAPI;

    if (typeof extensionsAPI.registerStatusPanelExtension === 'function') {
      extensionsAPI.registerStatusPanelExtension(StatusPanel, 'GlueOps', 'otel');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initExtension);
  } else {
    initExtension();
  }
})();
