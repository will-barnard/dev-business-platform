const express = require('express');
const { pool } = require('../db');
const { requireAdmin } = require('../middleware/auth');
const pricing = require('../services/pricing');

const router = express.Router();

// Get all settings (public - only returns safe keys)
router.get('/', async (req, res) => {
  try {
    const publicKeys = ['pricing', 'hero', 'about', 'services'];
    const { rows } = await pool.query(
      'SELECT key, value FROM site_settings WHERE key = ANY($1)',
      [publicKeys]
    );
    const settings = {};
    for (const row of rows) {
      settings[row.key] = row.value;
    }
    res.json(settings);
  } catch (err) {
    console.error('Get settings error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get all settings (admin - returns all)
router.get('/all', requireAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT key, value, updated_at FROM site_settings');
    const settings = {};
    for (const row of rows) {
      settings[row.key] = { value: row.value, updated_at: row.updated_at };
    }
    res.json(settings);
  } catch (err) {
    console.error('Get all settings error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Tier slugs that have purchases/subscriptions against them (admin locks those slugs).
router.get('/pricing/usage', requireAdmin, async (req, res) => {
  try {
    res.json({ slugsInUse: await pricing.getSlugsInUse() });
  } catch (err) {
    console.error('Get pricing usage error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Save pricing tiers — validates Stripe price IDs against the displayed prices.
router.put('/pricing', requireAdmin, async (req, res) => {
  try {
    const tiers = await pricing.savePricing(req.body.value);
    res.json({ key: 'pricing', value: tiers });
  } catch (err) {
    if (err instanceof pricing.PricingValidationError) {
      return res.status(400).json({ error: err.message, details: err.details });
    }
    console.error('Save pricing error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Internal keys are managed by the server, not the generic settings editor.
const PROTECTED_KEYS = /^(stripe_legacy_prices|stripe_env_import_done|stripe_portal_config_.*)$/;

// Update a setting (admin only)
router.put('/:key', requireAdmin, async (req, res) => {
  try {
    const { key } = req.params;
    const { value } = req.body;

    if (!key || key.length > 255) {
      return res.status(400).json({ error: 'Invalid key' });
    }
    if (PROTECTED_KEYS.test(key)) {
      return res.status(400).json({ error: 'That setting is managed by the server' });
    }
    if (value === undefined) {
      return res.status(400).json({ error: 'Value is required' });
    }

    const { rows } = await pool.query(
      `INSERT INTO site_settings (key, value, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()
       RETURNING *`,
      [key, JSON.stringify(value)]
    );

    res.json(rows[0]);
  } catch (err) {
    console.error('Update setting error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
