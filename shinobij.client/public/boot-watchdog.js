// ── Phone UI scale, before the first layout ─────────────────────────────────
// Mirrors src/lib/mobile-ui-scale.ts, which owns the rule once the app runs and
// re-applies it (combat and the card game then hold 1.0). index.html ships the
// PHONE viewport, and this resets everything that is not a portrait phone to
// the full-size one before the first layout. A phone therefore never loads
// through a 1.0 viewport: with one, Chrome sometimes restored 1.0 just after a
// reload and left the 85% layout cut off, which a static 0.85 page never did.
// src/lib/mobile-ui-scale.test.ts runs this file and requires the same meta.
(function applyEarlyPhoneScale(window, document) {
    'use strict';
    try {
        var nav = window.navigator;
        var ua = nav.userAgent || '';
        var screen = window.screen;
        var shortSide = Math.min(screen.width, screen.height);
        var type = screen.orientation && screen.orientation.type;
        // Settings > Display > Menu size "full": this phone asked for 1.0 menus.
        var fullMenus = false;
        try { fullMenus = window.localStorage.getItem('menuSize.v1') === 'full'; } catch (storageError) { /* blocked storage: the default */ }
        var phone = !fullMenus && !(/iPad|iPhone|iPod/.test(ua)
                || (nav.platform === 'MacIntel' && (nav.maxTouchPoints || 0) > 1)
                || (/AppleWebKit/.test(ua) && !/(Chrome|Chromium|Edg|OPR|SamsungBrowser)\//.test(ua)))
            && window.matchMedia('(pointer: coarse)').matches
            && shortSide > 0 && shortSide <= 470
            && (type ? type.indexOf('portrait') === 0 : screen.height >= screen.width);
        var meta = document.querySelector('meta[name="viewport"]');
        if (meta && !phone) meta.setAttribute('content', 'width=device-width, initial-scale=1.0, viewport-fit=cover');
    } catch (error) {
        // A missing API keeps the shipped viewport; the app module re-applies
        // the rule as soon as it runs.
    }
})(window, document);

(function installBootWatchdog(window, document) {
    'use strict';

    var STARTUP_TIMEOUT_MS = 30000;
    var finished = false;
    var pendingReason = '';
    var reloadBound = false;
    var failedStyles = [];
    var timerId;

    // ── Landing hero preload (see the note in index.html) ────────────────────
    // Mirrors PLAYER_ACCOUNTS_STORAGE in src/constants/game.ts. Duplicated as a
    // literal because this file is a pre-module classic script and cannot import
    // from the bundle; if that constant is ever renamed, rename it here too.
    var PLAYER_ACCOUNTS_STORAGE = 'ninjav-player-accounts-v1';
    // Prefix of the session keys in src/authFetch.ts (ACTIVE_PLAYER_KEY etc.); the
    // suffixes are spelled where they are read below. Same literal-copy rule.
    var SESSION_KEY = 'shinobix:active';
    var LANDING_HERO_DESKTOP = '/landing/hero-ink.webp?v=20261211-ink';
    var LANDING_HERO_WIDE = '/landing/hero-panorama-v1.webp';
    var LANDING_HERO_MOBILE = '/landing/hero-ink-mobile.webp?v=20261211-ink';

    /**
     * True only when this browser clearly holds a saved account, i.e. the player
     * will restore straight into the game and never paint the landing hero.
     *
     * Biased toward "false" on purpose. Guessing false costs what shipped before
     * this change (the preload fires for someone who may not need it); guessing
     * true costs a first-time visitor their LCP preload. So private mode, a parse
     * failure, and an empty store all fall through to preloading.
     *
     * A saved account alone is not enough: a logged-out player, or one whose
     * session token has expired, lands on the start screen and needs the hero.
     * So it also needs what a restore needs, the same test main.tsx uses
     * (hasPlayerIdentity() && !isActiveTokenExpired() in src/authFetch.ts): an
     * active player and a token whose own expiry (field 3) has not passed.
     */
    function hasSavedAccount() {
        try {
            var raw = window.localStorage.getItem(PLAYER_ACCOUNTS_STORAGE);
            if (!raw) return false;
            var accounts = JSON.parse(raw);
            if (!accounts || typeof accounts !== 'object' || Object.keys(accounts).length === 0) return false;
            var s = window.sessionStorage, l = window.localStorage;
            var token = s.getItem(SESSION_KEY + 'Token') || l.getItem(SESSION_KEY + 'TokenPersist');
            if (!token || !(s.getItem(SESSION_KEY + 'Player') || l.getItem(SESSION_KEY + 'PlayerPersist'))) return false;
            var parts = token.split('.');
            // A non-numeric field 3 compares false, so it counts as live, as in authFetch.
            return !(/^v[123]$/.test(parts[0]) && parts[2] <= Date.now());
        } catch (_error) {
            return false;
        }
    }

    function preloadLandingHero() {
        if (hasSavedAccount()) return;
        var landingHero = LANDING_HERO_DESKTOP;
        try {
            if (window.matchMedia && window.matchMedia('(max-width: 560px)').matches) {
                landingHero = LANDING_HERO_MOBILE;
            } else if (window.matchMedia && window.matchMedia('(min-width: 1600px), (min-width: 1100px) and (min-aspect-ratio: 2/1)').matches) {
                landingHero = LANDING_HERO_WIDE;
            }
        } catch (_error) {
            // A failed viewport query keeps the known-good desktop preload.
        }
        try {
            document.documentElement.classList.add('landing-guest');
        } catch (_error) {
            // The preload remains useful if the document root cannot be tagged.
        }
        try {
            var link = document.createElement('link');
            link.rel = 'preload';
            link.as = 'image';
            link.type = 'image/webp';
            link.href = landingHero;
            link.setAttribute('fetchpriority', 'high');
            (document.head || document.documentElement).appendChild(link);
        } catch (_error) {
            // No preload is a slower first paint, never a broken one — the hero
            // still loads from landing-skin.css when that screen renders.
        }
    }

    function byId(id) {
        return document.getElementById(id);
    }

    function sameOriginUrl(rawUrl) {
        if (!rawUrl) return null;
        try {
            var url = new URL(rawUrl, window.location.href);
            return url.origin === window.location.origin ? url : null;
        } catch (_error) {
            return null;
        }
    }

    function isCriticalAssetFailure(event) {
        var target = event && event.target;
        var tagName = target && String(target.tagName || '').toLowerCase();

        if (tagName === 'script') {
            return Boolean(sameOriginUrl(target.src)) && (
                String(target.type || '').toLowerCase() === 'module' ||
                /\/assets\/[^/?]+\.m?js(?:[?#]|$)/i.test(String(target.src || '')) ||
                /\/src\/main\.tsx(?:[?#]|$)/i.test(String(target.src || ''))
            );
        }

        if (tagName === 'link') {
            return String(target.rel || '').toLowerCase() === 'modulepreload' && Boolean(sameOriginUrl(target.href));
        }

        return Boolean(event && sameOriginUrl(event.filename)) &&
            /\/assets\/[^/?]+\.m?js(?:[?#]|$)/i.test(String(event.filename || ''));
    }

    function updateNetworkStatus() {
        var status = byId('boot-network-status');
        if (!status) return;
        status.textContent = window.navigator && window.navigator.onLine === false
            ? 'Your device appears offline. Reconnect, then reload.'
            : 'Check your connection, then try again.';
    }

    function bindReload(reload) {
        if (!reload || reloadBound) return;
        reload.addEventListener('click', reloadLatestGame, { once: true });
        reloadBound = true;
    }

    function showRecovery(reason) {
        if (finished) return;
        var splash = byId('boot-splash');
        var loading = byId('boot-loading-state');
        var recovery = byId('boot-recovery');
        var message = byId('boot-recovery-message');
        var reload = byId('boot-reload');
        if (!splash || !recovery || !reload) {
            pendingReason = reason;
            return;
        }

        pendingReason = '';
        bindReload(reload);
        window.clearTimeout(timerId);
        splash.setAttribute('role', 'alertdialog');
        splash.setAttribute('aria-busy', 'false');
        splash.setAttribute('aria-modal', 'true');
        splash.setAttribute('aria-labelledby', 'boot-recovery-title');
        splash.setAttribute('aria-describedby', 'boot-recovery-message boot-network-status');
        splash.removeAttribute('aria-label');
        splash.setAttribute('data-boot-failure', reason);
        if (loading) loading.hidden = true;
        if (message) {
            message.textContent = reason === 'timeout'
                ? 'The game is taking longer than expected to start. Any progress already saved is safe.'
                : 'A game file was interrupted. Any progress already saved is safe.';
        }
        recovery.hidden = false;
        updateNetworkStatus();
        try {
            reload.focus({ preventScroll: true });
        } catch (_error) {
            reload.focus();
        }
    }

    function onResourceError(event) {
        var target = event && event.target;
        if (target && String(target.tagName).toLowerCase() === 'link' && target.rel === 'stylesheet' &&
            sameOriginUrl(target.href)) {
            // A stylesheet can fail before the deferred entry module runs.
            failedStyles.push(target);
        }
        if (isCriticalAssetFailure(event)) showRecovery('asset');
    }

    // Keep the accessible, inline splash until the release shell can be drawn.
    // Development injects its styles from JS. Lazy screens own their own recovery.
    function mountWhenStyled(mount) {
        var style = document.querySelector('link[rel="stylesheet"][href^="/assets/index-"][href$=".css"]');
        if (!style || style.disabled || !sameOriginUrl(style.href)) {
            mount();
            return;
        }

        // A failed request can leave a sheet object with no rules. The release
        // stylesheet always contains the shell and is served from this origin.
        function ready(link) {
            try {
                return Boolean(link.sheet && link.sheet.cssRules.length);
            } catch (_error) {
                return false;
            }
        }

        var settled = false;
        function finish(failed) {
            if (settled) return;
            settled = true;
            window.removeEventListener('load', check);
            if (!failed && ready(style)) {
                mount();
                return;
            }
            // Preserve the cascade position, origin and integrity settings.
            var retry = style.cloneNode(false);
            // Avoid reusing an empty response or a failed resource from the document cache.
            retry.setAttribute('href', sameOriginUrl(style.href).pathname + '?retry=1');
            retry.addEventListener('load', function () {
                if (ready(retry)) mount();
                else showRecovery('asset');
            }, { once: true });
            retry.addEventListener('error', function () { showRecovery('asset'); }, { once: true });
            // Keep the failed URL discoverable by the lazy module loader.
            // Removing it makes the loader request the original CSS a third time.
            style.disabled = true;
            style.before(retry);
        }
        function check() {
            finish(failedStyles.indexOf(style) !== -1);
        }

        if (failedStyles.indexOf(style) !== -1 || ready(style) || document.readyState === 'complete') {
            check();
        } else {
            style.addEventListener('load', check, { once: true });
            style.addEventListener('error', function () { finish(true); }, { once: true });
            // A cached empty sheet can finish before the module attaches.
            window.addEventListener('load', check, { once: true });
        }
    }

    function reloadLatestGame() {
        var reload = byId('boot-reload');
        var status = byId('boot-network-status');
        if (reload) reload.disabled = true;
        if (status) status.textContent = 'Reloading the latest game files...';
        window.location.reload();
    }

    function bindMarkup() {
        var reload = byId('boot-reload');
        bindReload(reload);
        if (pendingReason) showRecovery(pendingReason);
    }

    function finishBoot() {
        if (finished) return;
        finished = true;
        window.clearTimeout(timerId);
        window.removeEventListener('error', onResourceError, true);
        window.removeEventListener('online', updateNetworkStatus);
        window.removeEventListener('offline', updateNetworkStatus);
        document.removeEventListener('DOMContentLoaded', bindMarkup);
        try {
            delete window.__shinobiMountWhenStyled;
            delete window.__shinobiBootReady;
        } catch (_error) {
            window.__shinobiMountWhenStyled = undefined;
            window.__shinobiBootReady = undefined;
        }
    }

    preloadLandingHero();
    window.__shinobiMountWhenStyled = mountWhenStyled;
    window.__shinobiBootReady = finishBoot;
    window.addEventListener('error', onResourceError, true);
    window.addEventListener('online', updateNetworkStatus);
    window.addEventListener('offline', updateNetworkStatus);
    document.addEventListener('DOMContentLoaded', bindMarkup);
    timerId = window.setTimeout(function onStartupTimeout() {
        showRecovery('timeout');
    }, STARTUP_TIMEOUT_MS);
})(window, document);
