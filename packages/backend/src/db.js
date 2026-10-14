const { Pool } = require('pg');
const bcrypt = require('bcrypt');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/willbarnard',
});

async function initDb() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email VARCHAR(255) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        name VARCHAR(255) NOT NULL,
        role VARCHAR(50) DEFAULT 'client',
        website_url VARCHAR(500),
        admin_url VARCHAR(500),
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS projects (
        id SERIAL PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        description TEXT,
        url VARCHAR(500),
        github_url VARCHAR(500),
        images JSONB DEFAULT '[]',
        is_major BOOLEAN DEFAULT false,
        display_order INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS site_settings (
        key VARCHAR(255) PRIMARY KEY,
        value JSONB NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS contact_messages (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255) NOT NULL,
        message TEXT NOT NULL,
        is_read BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        token VARCHAR(255) UNIQUE NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS subscriptions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        stripe_customer_id VARCHAR(255),
        stripe_subscription_id VARCHAR(255) UNIQUE,
        price_id VARCHAR(255),
        tier VARCHAR(50),
        billing_interval VARCHAR(20),
        status VARCHAR(50) DEFAULT 'inactive',
        current_period_end TIMESTAMP,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      -- Build purchases: one-time payment for site-build work, gates the subscription step.
      -- build_status flow: not_started → in_progress → ready → delivered.
      -- "ready" triggers the email asking the client to start their subscription.
      -- is_manual=true rows are admin-flagged (no Stripe payment behind them).
      CREATE TABLE IF NOT EXISTS build_purchases (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        tier VARCHAR(50) NOT NULL,
        amount_cents INTEGER,
        stripe_checkout_session_id VARCHAR(255) UNIQUE,
        stripe_payment_intent_id VARCHAR(255) UNIQUE,
        is_manual BOOLEAN DEFAULT false,
        status VARCHAR(50) DEFAULT 'paid',
        build_status VARCHAR(50) DEFAULT 'not_started',
        build_ready_email_sent_at TIMESTAMP,
        paid_at TIMESTAMP DEFAULT NOW(),
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_build_purchases_user ON build_purchases(user_id);

      CREATE TABLE IF NOT EXISTS conversations (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        subject VARCHAR(500),
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS conversation_messages (
        id SERIAL PRIMARY KEY,
        conversation_id INTEGER REFERENCES conversations(id) ON DELETE CASCADE,
        sender_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        body TEXT NOT NULL,
        is_read BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT NOW()
      );

      -- Add columns for existing installs
      ALTER TABLE users ADD COLUMN IF NOT EXISTS website_url VARCHAR(500);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_url VARCHAR(500);
      -- site_live is flipped true when the user activates a subscription. Future hook
      -- for actually deploying the site lives in the subscription webhook.
      ALTER TABLE users ADD COLUMN IF NOT EXISTS site_live BOOLEAN DEFAULT false;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS site_live_at TIMESTAMP;

      -- Yearly-subscription renewal reminders: stamped once each reminder is sent
      -- so the daily check never emails a customer twice for the same renewal.
      ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS renewal_reminder_30d_sent_at TIMESTAMP;
      ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS renewal_reminder_7d_sent_at TIMESTAMP;
    `);

    // Seed default pricing if not exists
    const { rows: pricingRows } = await client.query(
      "SELECT key FROM site_settings WHERE key = 'pricing'"
    );
    if (pricingRows.length === 0) {
      await client.query(
        "INSERT INTO site_settings (key, value) VALUES ('pricing', $1)",
        [JSON.stringify([
          {
            name: 'Professional',
            slug: 'professional',
            price_monthly: '10',
            price_yearly: '100',
            build_cost: '300',
            description: 'Full-featured web application with editing suite',
            features: [
              'Mobile responsive design',
              'Contact form integration',
              'SEO basics',
              'Admin dashboard for easy editing',
              '3 rounds of revisions',
            ],
            highlighted: true,
            stripe: { monthly: '', yearly: '', build: '' },
          },
          {
            name: 'Commerce',
            slug: 'commerce',
            price_monthly: '20',
            price_yearly: '200',
            build_cost: '500',
            description: 'Professional website with lightweight payment integration',
            features: [
              'Everything in Professional',
              'Payment integration',
              'Admin dashboard for easy editing',
              '5 rounds of revisions',
            ],
            stripe: { monthly: '', yearly: '', build: '' },
          },
          {
            name: 'Enterprise',
            slug: 'enterprise',
            price_monthly: '30',
            price_yearly: '300',
            build_cost: '1000',
            description: 'Full storefront with content management',
            features: [
              'Everything in Commerce',
              'Storefront & product management',
              'Content management suite',
              '5 rounds of revisions',
            ],
            stripe: { monthly: '', yearly: '', build: '' },
          },
        ])]
      );
    }

    // Seed default hero settings if not exists
    const { rows: heroRows } = await client.query(
      "SELECT key FROM site_settings WHERE key = 'hero'"
    );
    if (heroRows.length === 0) {
      await client.query(
        "INSERT INTO site_settings (key, value) VALUES ('hero', $1)",
        [JSON.stringify({
          headline: 'I Build Digital Experiences',
          subheadline: 'Full-stack developer specializing in modern web applications that are fast, accessible, and built to last.',
          cta_primary: 'View My Work',
          cta_secondary: 'Get in Touch',
        })]
      );
    }

    // Seed admin user if env vars are set and no admin exists
    const adminEmail = process.env.ADMIN_EMAIL;
    const adminPassword = process.env.ADMIN_PASSWORD;
    if (adminEmail && adminPassword) {
      const { rows: adminRows } = await client.query(
        "SELECT id FROM users WHERE role = 'admin' LIMIT 1"
      );
      if (adminRows.length === 0) {
        const hash = await bcrypt.hash(adminPassword, 12);
        await client.query(
          'INSERT INTO users (email, password_hash, name, role) VALUES ($1, $2, $3, $4)',
          [adminEmail, hash, 'Admin', 'admin']
        );
        console.log(`Admin user created: ${adminEmail}`);
      }
    }

    console.log('Database initialized');
  } finally {
    client.release();
  }
}

module.exports = { pool, initDb };
