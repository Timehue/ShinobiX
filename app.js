/**
 * Local-run entry point (CommonJS): `npm start` / `npm run dev`.
 *
 * Railway does not use this file; it runs `node dist/server.js` directly.
 * This is plain CommonJS — no ESM import/export.
 *
 * 1. Optionally maps Supabase DNS via env, for networks that cannot resolve it.
 * 2. Forces IPv4 for all outbound fetch/undici connections.
 * 3. Loads .env from the same directory.
 * 4. Requires the compiled Express server from dist/server.js.
 */

// Load .env FIRST so the DNS bypass env (and other vars) are available when
// the DNS map below is built at module load.
require('dotenv').config({ path: require('path').join(__dirname, '.env') });

// Optional DNS bypass. Configure BOTH SUPABASE_DNS_HOST and
// SUPABASE_HARDCODED_IP when the local network cannot resolve the Supabase hostname;
// source code deliberately contains no project hostname or fallback IP because
// those are host-specific and can rotate.
const { buildHardcodedDnsMap, makeCustomLookup } = require('./scripts/supabase-dns.cjs');
const HARDCODED_DNS = buildHardcodedDnsMap(process.env);
const HARDCODED_DNS_ENABLED = Object.keys(HARDCODED_DNS).length > 0;

// Capture the ORIGINAL dns.lookup BEFORE we patch it. The custom lookup's
// fallback path uses this captured reference, so a failed resolve4 terminates in
// Node's real resolver instead of re-entering the patched global — which used to
// recurse infinitely (require('dns').lookup === customLookup after the patch).
const _dns = require('dns');
const _originalDnsLookup = _dns.lookup.bind(_dns);

// Custom lookup function shared by dns.lookup patch and undici Agent.
const customLookup = makeCustomLookup(HARDCODED_DNS, {
    resolve4: _dns.resolve4.bind(_dns),
    setServers: _dns.setServers.bind(_dns),
    originalLookup: _originalDnsLookup,
    log: console.log,
});

// Patch dns.lookup globally so Node's https module uses the env DNS map.
try {
    _dns.lookup = customLookup;
    console.log(HARDCODED_DNS_ENABLED
        ? '[app] dns.lookup patched with env-driven hardcoded DNS.'
        : '[app] dns.lookup patched for IPv4/public-resolver fallback; no hardcoded DNS entries configured.');
} catch (e) {
    console.warn('[app] Could not patch dns.lookup:', e.message);
}

// Set global undici dispatcher so native fetch / Supabase client uses the same
// env DNS map + IPv4 only (CloudLinux has no IPv6 routing).
const undiciAgentOptions = {
    connect: {
        lookup: customLookup,
        family: 4,
    },
};

try {
    const { Agent, setGlobalDispatcher } = require('node:undici');
    setGlobalDispatcher(new Agent(undiciAgentOptions));
    console.log('[app] undici dispatcher set (node:undici) with cPanel DNS lookup.');
} catch (e) {
    try {
        const { Agent, setGlobalDispatcher } = require('undici');
        setGlobalDispatcher(new Agent(undiciAgentOptions));
        console.log('[app] undici dispatcher set (npm undici) with cPanel DNS lookup.');
    } catch (e2) {
        console.warn('[app] Could not set undici dispatcher:', e2.message);
    }
}

// Start the compiled Express server.
require('./dist/server.js');
