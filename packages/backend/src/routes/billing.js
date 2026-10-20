const express = require('express');
const Stripe = require('stripe');
const { pool } = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { sendBuildReadyEmail, sendPurchaseNotification } = require('../services/email');
const { runRenewalReminderCheck } = require('../jobs/renewalReminders');
const pricing = require('../services/pricing');

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

const FRONTEND_URL = process.env.STUDIO_URL || 'https://studio.will-barnard.com';

// Stripe price IDs live on the pricing tiers in the admin dashboard (site_settings.pricing),
// not in env — see services/pricing.js.

const STRIPE_INTERVAL_TO_OURS = { month: 'monthly', year: 'yearly' };

const router = express.Router();

// Helpers ────────────────────────────────────────────────────────────────────

async function getLatestBuildPurchase(userId) {
  const { rows } = await pool.query(
    `SELECT id, tier, amount_cents, status, build_status, build_ready_email_sent_at,
            is_manual, paid_at, created_at, updated_at
     FROM build_purchases
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

// Resolve tier/interval for a Stripe subscription and upsert it into our subscriptions
// table. Shared by the webhook and the admin "Sync from Stripe" action so the two can't
// drift apart. Tier: subscription metadata (set at checkout) → current/legacy price map →
// fallbackTier. Interval: straight from Stripe. Either can come out null, in which case
// the upsert keeps whatever the row already had instead of overwriting it.
async function upsertSubscriptionFromStripe(userId, sub, { fallbackTier = null } = {}) {
  const price = sub.items.data[0]?.price;
  const priceId = price?.id;
  const knownPrice = await pricing.getPriceInfo(priceId);
  const tier = sub.metadata?.tier || knownPrice?.tier || fallbackTier || null;
  const interval = STRIPE_INTERVAL_TO_OURS[price?.recurring?.interval] || knownPrice?.interval || null;
  if (!tier) console.warn(`Subscription ${sub.id} is on price ${priceId}, which isn't mapped to a tier`);

  await pool.query(
    `INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, price_id, tier, billing_interval, status, current_period_end, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, to_timestamp($8), NOW())
     ON CONFLICT (stripe_subscription_id) DO UPDATE
     SET price_id = EXCLUDED.price_id,
         tier = COALESCE(EXCLUDED.tier, subscriptions.tier),
         billing_interval = COALESCE(EXCLUDED.billing_interval, subscriptions.billing_interval),
         status = EXCLUDED.status, current_period_end = EXCLUDED.current_period_end, updated_at = NOW(),
         -- A renewal just advanced the billing period — clear the reminder
         -- flags so next year's renewal gets reminded too, not just year one.
         renewal_reminder_30d_sent_at = CASE
           WHEN subscriptions.current_period_end IS DISTINCT FROM EXCLUDED.current_period_end
           THEN NULL ELSE subscriptions.renewal_reminder_30d_sent_at END,
         renewal_reminder_7d_sent_at = CASE
           WHEN subscriptions.current_period_end IS DISTINCT FROM EXCLUDED.current_period_end
           THEN NULL ELSE subscriptions.renewal_reminder_7d_sent_at END`,
    [userId, sub.customer, sub.id, priceId, tier, interval, sub.status, sub.current_period_end]
  );
  return { tier, interval };
}

// Subscription went active → flip site_live and mark the build as delivered.
// FUTURE: this is where the actual deploy/go-live hook will be wired in.
async function activateSite(userId) {
  await pool.query(
    `UPDATE users SET site_live = true,
                      site_live_at = COALESCE(site_live_at, NOW()),
                      updated_at = NOW()
     WHERE id = $1`,
    [userId]
  );
  await pool.query(
    `UPDATE build_purchases SET build_status = 'delivered', updated_at = NOW()
     WHERE user_id = $1 AND build_status = 'ready'`,
    [userId]
  );
}

// ── Create Subscription Checkout Session ──
// Gated: user must have a paid build whose build_status is 'ready' or 'delivered'.
router.post('/create-checkout-session', requireAuth, async (req, res) => {
  try {
    const { priceId } = req.body;

    const priceInfo = await pricing.getSubscribablePrice(priceId);
    if (!priceInfo) {
      return res.status(400).json({ error: 'Invalid price ID' });
    }

    // Gate: must have a ready build before they can subscribe.
    const build = await getLatestBuildPurchase(req.user.id);
    if (!build || build.status !== 'paid') {
      return res.status(400).json({
        error: 'You need to pay your build cost before subscribing.',
        code: 'build_required',
      });
    }
    if (build.build_status !== 'ready' && build.build_status !== 'delivered') {
      return res.status(400).json({
        error: "Your site is still being built. We'll email you when it's ready to launch.",
        code: 'build_not_ready',
      });
    }
    // Tier changes only happen through a new build — the subscription must match the build.
    if (priceInfo.tier !== build.tier) {
      return res.status(400).json({
        error: 'That plan doesn\'t match the tier your site was built on.',
        code: 'tier_mismatch',
      });
    }

    const { rows } = await pool.query('SELECT email FROM users WHERE id = $1', [req.user.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });

    // If user already has a Stripe customer, reuse it
    const { rows: subRows } = await pool.query(
      'SELECT stripe_customer_id FROM subscriptions WHERE user_id = $1 AND stripe_customer_id IS NOT NULL LIMIT 1',
      [req.user.id]
    );

    const sessionParams = {
      mode: 'subscription',
      line_items: [{ price: priceId, quantity: 1 }],
      allow_promotion_codes: true,
      client_reference_id: String(req.user.id),
      // Stamped on the subscription so the webhook knows the tier even after the
      // tier's prices are changed in the admin dashboard.
      subscription_data: {
        metadata: { tier: priceInfo.tier, user_id: String(req.user.id) },
      },
      success_url: `${FRONTEND_URL}/billing/success`,
      cancel_url: `${FRONTEND_URL}/billing/cancel`,
    };

    if (subRows.length > 0 && subRows[0].stripe_customer_id) {
      sessionParams.customer = subRows[0].stripe_customer_id;
    } else {
      sessionParams.customer_email = rows[0].email;
    }

    const session = await stripe.checkout.sessions.create(sessionParams);
    res.json({ url: session.url });
  } catch (err) {
    console.error('Create checkout session error:', err);
    res.status(500).json({ error: 'Failed to create checkout session' });
  }
});

// ── Create Build Checkout Session (one-time payment) ──
router.post('/create-build-checkout-session', requireAuth, async (req, res) => {
  try {
    const { tier } = req.body;
    const priceId = tier ? await pricing.getBuildPriceId(tier) : null;
    if (!tier || !priceId) {
      return res.status(400).json({ error: 'Invalid or unconfigured build tier' });
    }

    // If they already have a paid build (manual or otherwise), block re-purchase.
    const existing = await getLatestBuildPurchase(req.user.id);
    if (existing && existing.status === 'paid') {
      return res.status(400).json({
        error: 'You already have a build in progress.',
        code: 'build_already_paid',
      });
    }

    const { rows } = await pool.query('SELECT email FROM users WHERE id = $1', [req.user.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ price: priceId, quantity: 1 }],
      allow_promotion_codes: true,
      client_reference_id: String(req.user.id),
      customer_email: rows[0].email,
      metadata: { tier, purchase_type: 'build' },
      payment_intent_data: { metadata: { tier, user_id: String(req.user.id), purchase_type: 'build' } },
      success_url: `${FRONTEND_URL}/billing/success?type=build`,
      cancel_url: `${FRONTEND_URL}/billing/cancel`,
    });
    res.json({ url: session.url });
  } catch (err) {
    console.error('Create build checkout session error:', err);
    res.status(500).json({ error: 'Failed to create build checkout session' });
  }
});

// ── Get current subscription ──
router.get('/subscription', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT stripe_subscription_id, price_id, tier, billing_interval, status, current_period_end
       FROM subscriptions WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1`,
      [req.user.id]
    );
    if (rows.length === 0) return res.json(null);
    res.json(rows[0]);
  } catch (err) {
    console.error('Get subscription error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Get current build purchase ──
router.get('/build-purchase', requireAuth, async (req, res) => {
  try {
    const build = await getLatestBuildPurchase(req.user.id);
    res.json(build);
  } catch (err) {
    console.error('Get build purchase error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// In-memory cache of tier → { id, prices } for the restricted Billing Portal
// Configuration, backed by site_settings so it survives restarts. A config is
// reused until the tier's prices change in the admin dashboard, then rebuilt.
const PORTAL_CONFIG_CACHE = {};

function samePrices(a, b) {
  return [...(a || [])].sort().join(',') === [...(b || [])].sort().join(',');
}

// Tier changes only happen through a new build purchase (different tiers are
// different builds), so the self-serve portal should never offer them. This
// builds (once per tier, then caches) a restricted Billing Portal Configuration
// that only allows: canceling, or switching between that tier's monthly/yearly price.
async function getOrCreateRestrictedPortalConfig(tier) {
  const allowedPrices = await pricing.getTierSubscriptionPrices(tier);
  if (allowedPrices.length === 0) {
    throw new Error(`No configured subscription prices for tier "${tier}"`);
  }

  const cached = PORTAL_CONFIG_CACHE[tier];
  if (cached && samePrices(cached.prices, allowedPrices)) return cached.id;

  const settingKey = `stripe_portal_config_${tier}`;
  const { rows } = await pool.query('SELECT value FROM site_settings WHERE key = $1', [settingKey]);
  const stored = rows[0]?.value;
  // Configs saved before prices moved to the admin have no `prices` — treat as stale.
  if (stored?.id && samePrices(stored.prices, allowedPrices)) {
    PORTAL_CONFIG_CACHE[tier] = { id: stored.id, prices: stored.prices };
    return stored.id;
  }

  // Monthly/yearly prices for a tier share one underlying Stripe Product.
  const anchorPrice = await stripe.prices.retrieve(allowedPrices[0]);
  const productId = typeof anchorPrice.product === 'string' ? anchorPrice.product : anchorPrice.product.id;

  const config = await stripe.billingPortal.configurations.create({
    features: {
      subscription_cancel: {
        enabled: true,
        mode: 'at_period_end', // keep access through what they already paid for
      },
      subscription_update: {
        enabled: true,
        default_allowed_updates: ['price'], // price only — no quantity/promo changes
        proration_behavior: 'create_prorations',
        products: [{ product: productId, prices: allowedPrices }], // same tier's prices only
      },
      payment_method_update: { enabled: true },
      invoice_history: { enabled: true },
    },
  });

  await pool.query(
    `INSERT INTO site_settings (key, value, updated_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`,
    [settingKey, JSON.stringify({ id: config.id, prices: allowedPrices })]
  );

  PORTAL_CONFIG_CACHE[tier] = { id: config.id, prices: allowedPrices };
  return config.id;
}

// ── Create Customer Portal session ──
router.post('/portal-session', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT stripe_customer_id, tier FROM subscriptions
       WHERE user_id = $1 AND stripe_customer_id IS NOT NULL
       ORDER BY updated_at DESC LIMIT 1`,
      [req.user.id]
    );
    if (rows.length === 0 || !rows[0].stripe_customer_id) {
      return res.status(400).json({ error: 'No billing account found' });
    }

    const sessionParams = {
      customer: rows[0].stripe_customer_id,
      return_url: `${FRONTEND_URL}/`,
    };

    if (rows[0].tier) {
      try {
        sessionParams.configuration = await getOrCreateRestrictedPortalConfig(rows[0].tier);
      } catch (err) {
        // Fall back to the account's default portal config rather than blocking the user.
        console.error('Restricted portal configuration unavailable, using default:', err);
      }
    }

    const session = await stripe.billingPortal.sessions.create(sessionParams);
    res.json({ url: session.url });
  } catch (err) {
    console.error('Portal session error:', err);
    res.status(500).json({ error: 'Failed to create portal session' });
  }
});

// ── Available price IDs (for frontend plan selection) ──
// Subscription price IDs keyed `<tier>_<interval>`, plus build_<tier> for one-time builds.
router.get('/prices', async (req, res) => {
  try {
    res.json(await pricing.getPublicPriceIds());
  } catch (err) {
    console.error('Get prices error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Admin: manually trigger the renewal reminder check (for testing) ──
router.post('/admin/renewal-reminders/run', requireAdmin, async (req, res) => {
  try {
    await runRenewalReminderCheck();
    res.json({ ok: true });
  } catch (err) {
    console.error('Manual renewal reminder run failed:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Admin: list build purchases ──
router.get('/admin/build-purchases', requireAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT bp.id, bp.user_id, bp.tier, bp.amount_cents, bp.status, bp.build_status,
              bp.build_ready_email_sent_at, bp.is_manual, bp.paid_at, bp.created_at, bp.updated_at,
              u.email AS user_email, u.name AS user_name
       FROM build_purchases bp
       JOIN users u ON u.id = bp.user_id
       ORDER BY bp.created_at DESC`
    );
    res.json(rows);
  } catch (err) {
    console.error('List build purchases error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Admin: re-sync a user's subscriptions from Stripe ──
// Repair tool for when a webhook was missed or processed out of order. Finds the user's
// Stripe customer(s) (ones we already know about, plus any with the user's email), pulls
// every subscription, and upserts them exactly like the webhook would.
router.post('/admin/users/:id/sync-stripe', requireAdmin, async (req, res) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (isNaN(userId)) return res.status(400).json({ error: 'Invalid user ID' });

    const { rows: userRows } = await pool.query('SELECT id, email FROM users WHERE id = $1', [userId]);
    if (userRows.length === 0) return res.status(404).json({ error: 'User not found' });

    const customerIds = new Set();
    const { rows: known } = await pool.query(
      'SELECT DISTINCT stripe_customer_id FROM subscriptions WHERE user_id = $1 AND stripe_customer_id IS NOT NULL',
      [userId]
    );
    known.forEach((r) => customerIds.add(r.stripe_customer_id));
    const byEmail = await stripe.customers.list({ email: userRows[0].email, limit: 10 });
    byEmail.data.forEach((c) => customerIds.add(c.id));

    const build = await getLatestBuildPurchase(userId);
    const subs = [];
    for (const customerId of customerIds) {
      const list = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 20 });
      for (const sub of list.data) {
        // Skip anything stamped as belonging to a different user.
        const owner = sub.metadata?.user_id;
        if (owner && owner !== String(userId)) continue;
        subs.push(sub);
      }
    }

    // Oldest first, so the newest subscription ends up with the latest updated_at
    // (the Users list shows whichever subscription row was updated most recently).
    subs.sort((a, b) => a.created - b.created);

    const synced = [];
    for (const sub of subs) {
      const { tier, interval } = await upsertSubscriptionFromStripe(userId, sub, { fallbackTier: build?.tier });
      if (sub.status === 'active') await activateSite(userId);
      synced.push({ id: sub.id, status: sub.status, tier, interval });
    }

    res.json({ ok: true, synced });
  } catch (err) {
    console.error('Sync from Stripe error:', err);
    res.status(502).json({ error: err.message || 'Failed to sync from Stripe' });
  }
});

// ── Admin: manually flag a user as having paid for a build ──
router.post('/admin/build-purchases', requireAdmin, async (req, res) => {
  try {
    const { tier, build_status } = req.body;
    const userId = parseInt(req.body.user_id, 10);
    if (!userId || !tier) {
      return res.status(400).json({ error: 'user_id and tier are required' });
    }
    const validTiers = new Set(await pricing.getTierSlugs());
    if (!validTiers.has(tier)) {
      return res.status(400).json({ error: 'Invalid tier' });
    }
    const validBuildStatuses = new Set(['not_started', 'in_progress', 'ready', 'delivered']);
    const initialStatus = validBuildStatuses.has(build_status) ? build_status : 'not_started';

    // Verify user exists
    const userRow = await pool.query('SELECT id FROM users WHERE id = $1', [userId]);
    if (userRow.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Block if they already have a paid build
    const existing = await pool.query(
      `SELECT id FROM build_purchases WHERE user_id = $1 AND status = 'paid' LIMIT 1`,
      [userId]
    );
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: 'User already has a paid build' });
    }

    const { rows } = await pool.query(
      `INSERT INTO build_purchases (user_id, tier, is_manual, status, build_status, paid_at)
       VALUES ($1, $2, true, 'paid', $3, NOW())
       RETURNING *`,
      [userId, tier, initialStatus]
    );

    // If admin chose to skip straight to 'ready', fire the email so the user knows to subscribe.
    if (initialStatus === 'ready') {
      await maybeSendBuildReadyEmail(rows[0]);
    }

    res.json(rows[0]);
  } catch (err) {
    console.error('Manual build flag error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Admin: update a build purchase's build_status ──
router.patch('/admin/build-purchases/:id', requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) return res.status(400).json({ error: 'Invalid id' });

    const { build_status } = req.body;
    const valid = new Set(['not_started', 'in_progress', 'ready', 'delivered']);
    if (!valid.has(build_status)) {
      return res.status(400).json({ error: 'Invalid build_status' });
    }

    // Look up prior status so we can decide whether to fire the email on transition.
    const { rows: priorRows } = await pool.query(
      'SELECT * FROM build_purchases WHERE id = $1',
      [id]
    );
    if (priorRows.length === 0) return res.status(404).json({ error: 'Not found' });
    const prior = priorRows[0];

    const { rows } = await pool.query(
      `UPDATE build_purchases SET build_status = $1, updated_at = NOW()
       WHERE id = $2 RETURNING *`,
      [build_status, id]
    );

    // Fire email only on the transition INTO 'ready' (and not if we've already sent it).
    if (build_status === 'ready' && prior.build_status !== 'ready') {
      await maybeSendBuildReadyEmail(rows[0]);
    }

    res.json(rows[0]);
  } catch (err) {
    console.error('Update build purchase error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Send the build-ready email and stamp the timestamp on the build_purchases row.
async function maybeSendBuildReadyEmail(build) {
  if (!build || !build.user_id) return;
  if (build.build_ready_email_sent_at) return; // already sent
  try {
    const { rows } = await pool.query(
      'SELECT email, name FROM users WHERE id = $1',
      [build.user_id]
    );
    if (rows.length === 0) return;
    const billingUrl = `${FRONTEND_URL}/billing`;
    const tierName = await pricing.getTierName(build.tier);
    await sendBuildReadyEmail(rows[0].email, rows[0].name, tierName, billingUrl);
    await pool.query(
      'UPDATE build_purchases SET build_ready_email_sent_at = NOW() WHERE id = $1',
      [build.id]
    );
  } catch (err) {
    console.error('Send build-ready email failed:', err);
  }
}

// ── Webhook ──
// NOTE: This route uses express.raw() — it must NOT go through express.json().
// It's mounted separately in index.js as /api/billing/webhook.
router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;

        if (session.mode === 'payment') {
          // One-time build payment.
          const userId = parseInt(session.client_reference_id, 10);
          const tier = session.metadata?.tier;
          if (!userId || !tier) {
            console.warn('Build checkout session missing client_reference_id or tier metadata', session.id);
            break;
          }
          await pool.query(
            `INSERT INTO build_purchases
               (user_id, tier, amount_cents, stripe_checkout_session_id, stripe_payment_intent_id,
                status, build_status, paid_at)
             VALUES ($1, $2, $3, $4, $5, 'paid', 'not_started', NOW())
             ON CONFLICT (stripe_checkout_session_id) DO NOTHING`,
            [userId, tier, session.amount_total, session.id, session.payment_intent]
          );

          sendPurchaseNotification({
            type: 'build',
            customerEmail: session.customer_details?.email || session.customer_email,
            customerName: session.customer_details?.name,
            tier: await pricing.getTierName(tier),
            amountCents: session.amount_total,
            currency: session.currency,
          }).catch((err) => console.error('Purchase notification email failed:', err));
        } else if (session.mode === 'subscription') {
          // Existing flow: link Stripe customer to user.
          const { customer, subscription, customer_email, client_reference_id } = session;
          let userId = parseInt(client_reference_id, 10) || null;
          if (!userId && customer_email) {
            const { rows } = await pool.query('SELECT id FROM users WHERE email = $1', [customer_email]);
            if (rows.length > 0) userId = rows[0].id;
          }
          if (userId) {
            await pool.query(
              `INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status, updated_at)
               VALUES ($1, $2, $3, 'active', NOW())
               ON CONFLICT (stripe_subscription_id) DO UPDATE
               SET stripe_customer_id = EXCLUDED.stripe_customer_id, user_id = EXCLUDED.user_id, updated_at = NOW()`,
              [userId, customer, subscription]
            );
          }
        }
        break;
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const sub = event.data.object;

        // Find user by stripe customer ID
        let { rows: userRows } = await pool.query(
          'SELECT user_id, email, name FROM subscriptions JOIN users ON users.id = subscriptions.user_id WHERE stripe_customer_id = $1 LIMIT 1',
          [sub.customer]
        );

        // Stripe doesn't guarantee event order — this event can arrive before
        // checkout.session.completed, in which case no subscriptions row exists
        // yet to join against. Fall back to matching the Stripe customer's email
        // to a user directly.
        if (userRows.length === 0) {
          try {
            const customer = await stripe.customers.retrieve(sub.customer);
            if (customer && !customer.deleted && customer.email) {
              ({ rows: userRows } = await pool.query(
                'SELECT id AS user_id, email, name FROM users WHERE email = $1',
                [customer.email]
              ));
            }
          } catch (err) {
            console.error('Fallback Stripe customer lookup failed:', err);
          }
        }

        const userId = userRows[0]?.user_id;
        if (!userId) {
          console.error(`Subscription ${sub.id} (customer ${sub.customer}) didn't match any user — use "Sync from Stripe" on the Users page to repair it.`);
        }

        if (userId) {
          const isNewSubscription = event.type === 'customer.subscription.created';

          const { tier, interval } = await upsertSubscriptionFromStripe(userId, sub);

          if (isNewSubscription) {
            sendPurchaseNotification({
              type: 'subscription',
              customerEmail: userRows[0].email,
              customerName: userRows[0].name,
              tier: await pricing.getTierName(tier),
              interval,
              amountCents: sub.items.data[0]?.price?.unit_amount,
              currency: sub.currency,
            }).catch((err) => console.error('Purchase notification email failed:', err));
          }

          if (sub.status === 'active') await activateSite(userId);
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const sub = event.data.object;
        await pool.query(
          `UPDATE subscriptions SET status = 'canceled', updated_at = NOW()
           WHERE stripe_subscription_id = $1`,
          [sub.id]
        );
        break;
      }
    }

    res.json({ received: true });
  } catch (err) {
    console.error('Webhook handler error:', err);
    res.status(500).json({ error: 'Webhook handler failed' });
  }
});

module.exports = router;
