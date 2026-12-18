(function () {
  'use strict';

  // Google Tag Manager container; Google Analytics is configured inside it.
  // The container loads only after the visitor allows analytics.
  var CONTAINER_ID = 'GTM-M3BBN8PQ';
  var STORAGE_KEY = 'bitili-analytics-consent';

  var settingsLink = document.getElementById('cookie-settings');

  if (!/^GTM-[A-Z0-9]+$/.test(CONTAINER_ID)) return;

  window.dataLayer = window.dataLayer || [];
  function gtag() {
    window.dataLayer.push(arguments);
  }
  window.gtag = gtag;

  // Consent Mode v2: nothing is stored until the visitor allows analytics. Ads stay off.
  gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied'
  });

  var loaded = false;
  var granted = false;
  var banner = null;
  var returnFocus = null;

  function readChoice() {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      return null;
    }
  }

  function saveChoice(value) {
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch (error) {
      // Storage can be unavailable (e.g. private browsing); the choice then lasts for this page view.
    }
  }

  function load() {
    if (loaded) return;
    loaded = true;
    window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(CONTAINER_ID);
    document.head.appendChild(script);
  }

  function clearAnalyticsCookies() {
    var host = window.location.hostname;
    var domains = ['', host, '.' + host, '.' + host.split('.').slice(-2).join('.')];
    document.cookie.split(';').forEach(function (cookie) {
      var name = cookie.split('=')[0].trim();
      if (!/^_ga/.test(name)) return;
      domains.forEach(function (domain) {
        document.cookie = name + '=; Max-Age=0; path=/' + (domain ? '; domain=' + domain : '');
      });
    });
  }

  function apply(choice) {
    granted = choice === 'granted';
    if (granted) {
      gtag('consent', 'update', { analytics_storage: 'granted' });
      load();
    } else {
      gtag('consent', 'update', { analytics_storage: 'denied' });
      clearAnalyticsCookies();
    }
  }

  function closeBanner() {
    if (!banner) return;
    banner.remove();
    banner = null;
  }

  function choose(choice) {
    saveChoice(choice);
    apply(choice);
    closeBanner();
    if (returnFocus && returnFocus !== document.body && returnFocus.focus) {
      returnFocus.focus({ preventScroll: true });
    }
    returnFocus = null;
  }

  function openBanner() {
    if (banner) return;
    returnFocus = document.activeElement;
    banner = document.createElement('section');
    banner.className = 'consent';
    banner.setAttribute('aria-label', 'Analytics cookies');

    var text = document.createElement('p');
    text.textContent = 'Can we use Google Analytics cookies to see how this site is used? You can change this any time under Cookie settings.';
    banner.appendChild(text);

    var actions = document.createElement('div');
    actions.className = 'consent-actions';
    [['denied', 'Decline'], ['granted', 'Allow']].forEach(function (option) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'consent-btn';
      button.textContent = option[1];
      button.addEventListener('click', function () {
        choose(option[0]);
      });
      actions.appendChild(button);
    });
    banner.appendChild(actions);

    document.body.appendChild(banner);
    // Move focus into the banner only when the visitor asked for it via Cookie settings.
    if (returnFocus === settingsLink) actions.lastChild.focus();
  }

  // Custom events for Tag Manager triggers (Trigger type: Custom Event).
  function track(name, params) {
    if (!granted) return;
    var payload = { event: name };
    Object.keys(params || {}).forEach(function (key) {
      payload[key] = params[key];
    });
    window.dataLayer.push(payload);
  }

  if (settingsLink) {
    settingsLink.hidden = false;
    settingsLink.addEventListener('click', openBanner);
  }

  var stored = readChoice();
  if (stored === 'granted' || stored === 'denied') apply(stored);
  else openBanner();

  // Key interactions, sent only after consent. Page views, scrolls, and outbound clicks
  // come from GA4 enhanced measurement once the GA4 tag fires in the container.
  document.addEventListener('click', function (event) {
    var target = event.target.closest ? event.target : null;
    if (!target) return;

    var chip = target.closest('.chip');
    if (chip) {
      track('select_question', { question: chip.textContent.trim() });
      return;
    }

    var platform = target.closest('a[href^="https://platform.bitili.com"]');
    if (platform && !platform.closest('.signals')) {
      var section = platform.closest('header, section');
      track('open_platform', { link_location: section ? section.className.split(' ')[0] : 'page' });
    }
  });

  var form = document.querySelector('.contact-form');
  if (form) {
    form.addEventListener('submit', function () {
      track('generate_lead', { method: 'contact_form' });
    });
  }
})();
