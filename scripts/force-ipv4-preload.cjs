/**
 * Node preload — force IPv4 resolution for hosts with unreachable AAAA records.
 *
 * eslint note: this file is a CommonJS preload by design (`node --require`),
 * so `require()` here is intentional.
 *
 * Loaded via NODE_OPTIONS="--require <this file>" so it runs before any core
 * module (net/tls/undici) snapshots dns.lookup. In the dev sandbox
 * api.telegram.org publishes an IPv6 address that times out while its IPv4
 * endpoint answers; Node prefers AAAA and every outbound call fails. This
 * preload pins family=4 for the listed hostnames only — everything else keeps
 * normal resolution. Configurable: FORCE_IPV4_HOSTS=hostA,hostB (defaults to
 * api.telegram.org).
 */

/* eslint-disable @typescript-eslint/no-require-imports */

"use strict";

const dns = require("node:dns");

const FORCED = (process.env.FORCE_IPV4_HOSTS || "api.telegram.org")
  .split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

function isForced(hostname) {
  return typeof hostname === "string" && FORCED.includes(hostname.toLowerCase());
}

// ---- callback-style lookup (used by net.connect / tls.connect) ------------
const origLookup = dns.lookup;
dns.lookup = function patchedLookup(hostname, options, callback) {
  const cb = typeof options === "function" ? options : callback;
  if (!isForced(hostname)) {
    return origLookup.call(dns, hostname, options, cb);
  }
  let opts;
  if (typeof options === "number") opts = options; // a forced host stays on 4 either way
  else if (options && typeof options === "object") opts = { ...options, family: 4 };
  else opts = { family: 4 };
  return origLookup.call(dns, hostname, opts, cb);
};

// ---- promise-style lookup (used by some libraries) -------------------------
const origPromisesLookup = dns.promises.lookup;
dns.promises.lookup = async function patchedPromisesLookup(hostname, options) {
  if (!isForced(hostname)) {
    return origPromisesLookup.call(dns.promises, hostname, options);
  }
  const opts =
    options && typeof options === "object"
      ? { ...options, family: 4 }
      : typeof options === "number"
        ? options
        : { family: 4 };
  return origPromisesLookup.call(dns.promises, hostname, opts);
};
