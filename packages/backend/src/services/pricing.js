// Pricing tiers + their Stripe price IDs, read from site_settings instead of env.
//
// site_settings.pricing is an array of tiers edited in the admin dashboard:
//   { name, slug, price_monthly, price_yearly, build_cost, description, features,
//     highlighted, stripe: { monthly, yearly, build } }
//
// site_settings.stripe_legacy_prices maps price IDs that are no longer attached to a
// tier (repriced, or the tier was removed) → { tier, interval }, so subscribers who are
// still billed on an old price keep resolving to the right tier.
const Stripe = require('stripe');
const { pool } = require('../db');

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || '');

const SUB_INTERVALS = ['monthly', 'yearly'];
const STRIPE_INTERVAL = { monthly: 'month', yearly: 'year' };

let cache = null;

async function readSetting(key, fallback, client = pool) {
  const { rows } = await client.query('SELECT value FROM site_settings WHERE key = $1', [key]);
  return rows.length > 0 && rows[0].value != null ? rows[0].value : fallback;
}

async function writeSetting(key, value, client = pool) {
  await client.query(
    `INSERT INTO site_settings (key, value, updated_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`,
    [key, JSON.stringify(value)]
  );
}

function tierSlugOf(t) {
  return t.slug || (t.name || '').toLowerCase();
}

async function load() {
  if (cache) return cache;
  const tiers = await readSetting('pricing', []);
  const legacy = await readSetting('stripe_legacy_prices', {});

  const priceMap = {};       // priceId → { tier, interval }
  const subscribable = {};   // priceId → { tier, interval } (current prices only — new checkouts)
  const buildMap = {};       // slug → build priceId

  for (const [id, info] of Object.entries(legacy)) priceMap[id] = info;
  for (const t of tiers) {
    const slug = tierSlugOf(t);
    const s = t.stripe || {};
    for (const interval of SUB_INTERVALS) {
      if (s[interval]) {
        priceMap[s[interval]] = { tier: slug, interval };
        subscribable[s[interval]] = { tier: slug, interval };
      }
    }
    if (s.build) buildMap[slug] = s.build;
  }

  cache = { tiers, priceMap, subscribable, buildMap };
  return cache;
}

function invalidate() {
  cache = null;
}

// Tier/interval for any price we've ever sold (current or legacy). null if unknown.
async function getPriceInfo(priceId) {
  if (!priceId) return null;
  const { priceMap } = await load();
  return priceMap[priceId] || null;
}

// Only current prices can start a new subscription.
async function getSubscribablePrice(priceId) {
  if (!priceId) return null;
  const { subscribable } = await load();
  return subscribable[priceId] || null;
}

async function getBuildPriceId(slug) {
  const { buildMap } = await load();
  return buildMap[slug] || null;
}

// Current monthly + yearly price IDs for a tier (used to restrict the billing portal).
async function getTierSubscriptionPrices(slug) {
  const { tiers } = await load();
  const t = tiers.find(x => tierSlugOf(x) === slug);
  if (!t || !t.stripe) return [];
  return SUB_INTERVALS.map(i => t.stripe[i]).filter(Boolean);
}

// Shape the studio frontend expects: { "<slug>_<interval>": priceId, "build_<slug>": priceId }
async function getPublicPriceIds() {
  const { tiers } = await load();
  const out = {};
  for (const t of tiers) {
    const slug = tierSlugOf(t);
    const s = t.stripe || {};
    for (const interval of SUB_INTERVALS) if (s[interval]) out[`${slug}_${interval}`] = s[interval];
    if (s.build) out[`build_${slug}`] = s.build;
  }
  return out;
}

async function getTierSlugs() {
  const { tiers } = await load();
  return tiers.map(tierSlugOf).filter(Boolean);
}

// Display name for a slug — falls back to a capitalized slug for retired tiers.
async function getTierName(slug) {
  if (!slug) return null;
  try {
    const { tiers } = await load();
    const t = tiers.find(x => tierSlugOf(x) === slug);
    if (t && t.name) return t.name;
  } catch {
    // fall through
  }
  return slug.charAt(0).toUpperCase() + slug.slice(1);
}

// Slugs that have build purchases or subscriptions recorded against them.
async function getSlugsInUse() {
  const { rows } = await pool.query(
    `SELECT DISTINCT tier FROM build_purchases WHERE tier IS NOT NULL
     UNION
     SELECT DISTINCT tier FROM subscriptions WHERE tier IS NOT NULL`
  );
  return rows.map(r => r.tier).filter(t => t && t !== 'unknown');
}

// ── Saving from the admin dashboard ─────────────────────────────────────────

class PricingValidationError extends Error {
  constructor(details) {
    super('Pricing has problems');
    this.details = details;
  }
}

function toCents(raw) {
  if (raw === undefined || raw === null) return null;
  const cleaned = String(raw).replace(/[^0-9.]/g, '');
  if (cleaned === '') return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

function fmt(cents) {
  return `$${(cents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

function slugify(s) {
  return String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function normalizeTier(t) {
  const stripeIds = t.stripe || {};
  const clean = v => (typeof v === 'string' ? v.trim() : '');
  return {
    name: String(t.name || '').trim(),
    slug: slugify(t.slug || t.name),
    price_monthly: String(t.price_monthly ?? '').trim(),
    price_yearly: String(t.price_yearly ?? '').trim(),
    build_cost: String(t.build_cost ?? '').trim(),
    description: String(t.description || '').trim(),
    features: Array.isArray(t.features) ? t.features.map(f => String(f).trim()).filter(Boolean) : [],
    highlighted: !!t.highlighted,
    stripe: {
      monthly: clean(stripeIds.monthly),
      yearly: clean(stripeIds.yearly),
      build: clean(stripeIds.build),
    },
  };
}

// Checks one Stripe price against what the pricing page shows. Returns an error string or null.
async function checkStripePrice(tierName, kind, priceId, displayRaw) {
  const label = `${tierName} — ${kind === 'build' ? 'build fee' : kind} price`;
  if (!priceId.startsWith('price_')) {
    return `${label}: "${priceId}" isn't a Stripe price ID (they start with price_ — not prod_).`;
  }
  const expected = toCents(displayRaw);
  if (expected === null) {
    return `${label}: a Stripe ID is set but the displayed price is blank/Custom. Set the price or clear the ID.`;
  }

  let price;
  try {
    price = await stripe.prices.retrieve(priceId, { expand: ['product'] });
  } catch (err) {
    return `${label}: Stripe couldn't find ${priceId} (${err.message}). Check it's from the same mode (test/live) as this server's secret key.`;
  }

  if (!price.active) return `${label}: ${priceId} is archived in Stripe.`;
  if (price.product && typeof price.product === 'object' && price.product.active === false) {
    return `${label}: the Stripe product for ${priceId} is archived.`;
  }
  if (price.currency !== 'usd') return `${label}: ${priceId} is in ${price.currency.toUpperCase()}, not USD.`;

  if (kind === 'build') {
    if (price.type !== 'one_time') return `${label}: ${priceId} is a recurring price — the build fee needs a one-time price.`;
  } else {
    const want = STRIPE_INTERVAL[kind];
    if (price.type !== 'recurring') return `${label}: ${priceId} is a one-time price — this needs a recurring price.`;
    if (price.recurring.interval !== want || price.recurring.interval_count !== 1) {
      return `${label}: ${priceId} bills every ${price.recurring.interval_count} ${price.recurring.interval}(s), expected every ${want}.`;
    }
  }

  if (price.unit_amount !== expected) {
    return `${label}: Stripe charges ${fmt(price.unit_amount)} but the pricing page shows ${fmt(expected)}.`;
  }
  return null;
}

async function getProductId(priceId) {
  try {
    const price = await stripe.prices.retrieve(priceId);
    return typeof price.product === 'string' ? price.product : price.product?.id;
  } catch {
    return null;
  }
}

// Validates the tiers (including against Stripe), retires replaced price IDs into the
// legacy map, and saves. Throws PricingValidationError with a list of problems.
async function savePricing(rawTiers) {
  if (!Array.isArray(rawTiers)) throw new PricingValidationError(['Pricing must be a list of tiers.']);

  const tiers = rawTiers.map(normalizeTier);
  const errors = [];

  const seen = new Set();
  tiers.forEach((t, i) => {
    if (!t.name) errors.push(`Tier ${i + 1}: needs a name.`);
    if (!t.slug) errors.push(`Tier ${i + 1}: needs a slug.`);
    else if (seen.has(t.slug)) errors.push(`Two tiers use the slug "${t.slug}" — slugs must be unique.`);
    seen.add(t.slug);
  });

  const anyStripeIds = tiers.some(t => t.stripe.monthly || t.stripe.yearly || t.stripe.build);
  if (anyStripeIds && !process.env.STRIPE_SECRET_KEY) {
    errors.push('STRIPE_SECRET_KEY is not set on the server, so Stripe price IDs can\'t be checked.');
  }

  if (errors.length === 0) {
    const checks = [];
    for (const t of tiers) {
      const name = t.name || t.slug;
      if (t.stripe.monthly) checks.push(checkStripePrice(name, 'monthly', t.stripe.monthly, t.price_monthly));
      if (t.stripe.yearly) checks.push(checkStripePrice(name, 'yearly', t.stripe.yearly, t.price_yearly));
      if (t.stripe.build) checks.push(checkStripePrice(name, 'build', t.stripe.build, t.build_cost));
    }
    for (const e of await Promise.all(checks)) if (e) errors.push(e);

    // The billing portal lets subscribers switch monthly ↔ yearly within one Stripe
    // product, so a tier's two subscription prices need to live on the same product.
    if (errors.length === 0) {
      for (const t of tiers) {
        if (!t.stripe.monthly || !t.stripe.yearly) continue;
        const [a, b] = await Promise.all([getProductId(t.stripe.monthly), getProductId(t.stripe.yearly)]);
        if (a && b && a !== b) {
          errors.push(`${t.name}: the monthly and yearly prices are on different Stripe products. Add both prices to one product so clients can switch between them.`);
        }
      }
    }

    // Same price ID used in two places is always a paste mistake.
    const used = new Map();
    for (const t of tiers) {
      for (const [kind, id] of Object.entries(t.stripe)) {
        if (!id) continue;
        if (used.has(id)) errors.push(`${id} is used for both ${used.get(id)} and ${t.name} ${kind}.`);
        else used.set(id, `${t.name} ${kind}`);
      }
    }
  }

  if (errors.length > 0) throw new PricingValidationError(errors);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const oldTiers = await readSetting('pricing', [], client);
    const legacy = await readSetting('stripe_legacy_prices', {}, client);

    // Any subscription price that was attached to a tier and now isn't → legacy,
    // so existing subscribers on it still resolve to their tier.
    const stillCurrent = new Set(tiers.flatMap(t => SUB_INTERVALS.map(i => t.stripe[i]).filter(Boolean)));
    for (const t of oldTiers) {
      const slug = tierSlugOf(t);
      for (const interval of SUB_INTERVALS) {
        const id = t.stripe?.[interval];
        if (id && !stillCurrent.has(id) && !legacy[id]) legacy[id] = { tier: slug, interval };
      }
    }

    await writeSetting('pricing', tiers, client);
    await writeSetting('stripe_legacy_prices', legacy, client);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  invalidate();
  return tiers;
}

// ── One-time import of the old PRICE_* env vars ─────────────────────────────
// Copies env price IDs onto the matching tiers (only where the tier has none yet) and
// records every one of them in the legacy map. Runs once, then never again.
const ENV_TIERS = ['basic', 'professional', 'enterprise'];

async function importEnvPrices() {
  const done = await readSetting('stripe_env_import_done', null);
  if (done) return;

  const envPrices = {};
  for (const slug of ENV_TIERS) {
    const up = slug.toUpperCase();
    envPrices[slug] = {
      monthly: process.env[`PRICE_${up}_MONTHLY`] || '',
      yearly: process.env[`PRICE_${up}_YEARLY`] || '',
      build: process.env[`PRICE_BUILD_${up}`] || '',
    };
  }
  const anySet = ENV_TIERS.some(s => Object.values(envPrices[s]).some(Boolean));
  if (!anySet) return; // nothing to import (yet) — check again next boot

  const tiers = await readSetting('pricing', []);
  const legacy = await readSetting('stripe_legacy_prices', {});
  const imported = [];

  for (const t of tiers) {
    const slug = tierSlugOf(t);
    const env = envPrices[slug];
    if (!env) continue;
    t.stripe = t.stripe || {};
    for (const kind of ['monthly', 'yearly', 'build']) {
      if (!t.stripe[kind] && env[kind]) {
        t.stripe[kind] = env[kind];
        imported.push(`${slug}.${kind}`);
      }
    }
  }
  for (const slug of ENV_TIERS) {
    for (const interval of SUB_INTERVALS) {
      const id = envPrices[slug][interval];
      if (id && !legacy[id]) legacy[id] = { tier: slug, interval };
    }
  }

  await writeSetting('pricing', tiers);
  await writeSetting('stripe_legacy_prices', legacy);
  await writeSetting('stripe_env_import_done', { at: new Date().toISOString(), imported });
  invalidate();
  console.log(`Imported Stripe price IDs from env into admin pricing: ${imported.join(', ') || 'none matched a tier'}. The PRICE_* env vars are no longer read and can be removed.`);
}

module.exports = {
  load,
  invalidate,
  getPriceInfo,
  getSubscribablePrice,
  getBuildPriceId,
  getTierSubscriptionPrices,
  getPublicPriceIds,
  getTierSlugs,
  getTierName,
  getSlugsInUse,
  savePricing,
  importEnvPrices,
  PricingValidationError,
};
