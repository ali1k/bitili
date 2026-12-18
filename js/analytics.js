(function () {
  'use strict';

  // GA4 measurement ID. Google Analytics loads only after the visitor allows analytics.
  var MEASUREMENT_ID = 'G-N6FXHVNC9M';
  var STORAGE_KEY = 'bitili-analytics-consent';

  var settingsLink = document.getElementById('cookie-settings');

  if (!/^G-[A-Z0-9]+$/.test(MEASUREMENT_ID)) return;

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
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(MEASUREMENT_ID);
    document.head.appendChild(script);
    gtag('js', new Date());
    gtag('config', MEASUREMENT_ID);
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

  function track(name, params) {
    if (granted) gtag('event', name, params || {});
  }

  if (settingsLink) {
    settingsLink.hidden = false;
    settingsLink.addEventListener('click', openBanner);
  }

  var stored = readChoice();
  if (stored === 'granted' || stored === 'denied') apply(stored);
  else openBanner();

  // Key interactions, sent only after consent. Page views, scrolls, and outbound clicks
  // come from GA4 enhanced measurement.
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
