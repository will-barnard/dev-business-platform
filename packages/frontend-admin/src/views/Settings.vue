<template>
  <div class="p-8">
    <div class="mb-8">
      <p class="text-sm font-mono text-emerald-400 mb-1">// settings</p>
      <h1 class="text-3xl font-bold text-white">Site Settings</h1>
    </div>

    <div class="max-w-2xl space-y-8">
      <!-- Hero Settings -->
      <div class="rounded-xl border border-slate-800 bg-slate-900/30 p-6">
        <h3 class="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-6">Hero Section</h3>
        <form @submit.prevent="saveHero" class="space-y-4">
          <div>
            <label class="block text-sm font-medium text-slate-300 mb-2">Headline</label>
            <input v-model="hero.headline" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors" />
          </div>
          <div>
            <label class="block text-sm font-medium text-slate-300 mb-2">Subheadline</label>
            <textarea v-model="hero.subheadline" rows="3" class="w-full bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors resize-none" />
          </div>
          <div class="grid grid-cols-2 gap-4">
            <div>
              <label class="block text-sm font-medium text-slate-300 mb-2">Primary CTA</label>
              <input v-model="hero.cta_primary" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors" />
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-300 mb-2">Secondary CTA</label>
              <input v-model="hero.cta_secondary" type="text" class="w-full bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors" />
            </div>
          </div>
          <div class="flex items-center gap-3">
            <button type="submit" :disabled="heroSaving" class="bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-medium px-5 py-2 rounded-lg transition-colors">
              {{ heroSaving ? 'Saving...' : 'Save Hero' }}
            </button>
            <span v-if="heroMsg" class="text-sm text-emerald-400">{{ heroMsg }}</span>
          </div>
        </form>
      </div>

      <!-- Pricing Settings -->
      <div class="rounded-xl border border-slate-800 bg-slate-900/30 p-6">
        <h3 class="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-6">Pricing Tiers</h3>
        <div class="space-y-6">
          <div v-for="(tier, idx) in pricing" :key="idx" class="p-4 rounded-lg border border-slate-800 bg-slate-950/50">
            <div class="flex items-center justify-between mb-4">
              <span class="text-sm font-medium text-white">Tier {{ idx + 1 }}</span>
              <div class="flex items-center gap-3">
              <button type="button" @click="moveTier(idx, -1)" :disabled="idx === 0" title="Move left" class="text-slate-400 hover:text-white disabled:opacity-30 transition-colors">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7" /></svg>
              </button>
              <button type="button" @click="moveTier(idx, 1)" :disabled="idx === pricing.length - 1" title="Move right" class="text-slate-400 hover:text-white disabled:opacity-30 transition-colors">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" /></svg>
              </button>
              <button type="button" @click="pricing.splice(idx, 1)" title="Remove tier" class="text-slate-400 hover:text-red-400 transition-colors">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
              </div>
            </div>
            <div class="space-y-3">
              <div class="grid grid-cols-2 gap-3">
                <input v-model="tier.name" type="text" placeholder="Tier name" class="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-colors" />
                <div>
                  <input
                    v-model="tier.slug"
                    type="text"
                    placeholder="Slug (e.g. professional)"
                    :readonly="isSlugLocked(tier)"
                    :title="isSlugLocked(tier) ? 'Clients have purchased this tier, so its slug can\'t change. Rename the tier instead.' : ''"
                    :class="['w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-colors', isSlugLocked(tier) ? 'opacity-60 cursor-not-allowed' : '']"
                  />
                  <p v-if="isSlugLocked(tier)" class="text-[11px] text-slate-500 mt-1">Locked: clients are on this tier</p>
                </div>
              </div>
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label class="block text-xs text-slate-500 mb-1">Monthly price ($)</label>
                  <input v-model="tier.price_monthly" @input="onMonthlyInput(tier)" type="text" placeholder="e.g. 10" class="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-colors" />
                </div>
                <div>
                  <label class="block text-xs text-slate-500 mb-1">Yearly price ($) <span class="text-emerald-500">auto 10× monthly</span></label>
                  <input v-model="tier.price_yearly" type="text" placeholder="e.g. 100" class="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-colors" />
                </div>
              </div>
              <div>
                <label class="block text-xs text-slate-500 mb-1">One-time build cost ($) <span class="text-emerald-500">lump sum to build the site, leave blank for Custom</span></label>
                <input v-model="tier.build_cost" type="text" placeholder="e.g. 300" class="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-colors" />
              </div>
              <input v-model="tier.description" type="text" placeholder="Description" class="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-colors" />
              <div>
                <label class="block text-xs text-slate-500 mb-1">Features (one per line)</label>
                <textarea v-model="tier._featuresText" rows="4" class="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-colors resize-none font-mono" placeholder="Feature 1&#10;Feature 2" />
              </div>
              <div class="pt-3 border-t border-slate-800">
                <p class="text-xs text-slate-400 mb-2">
                  Stripe price IDs <span class="text-slate-500">(price_…, from the product's page in Stripe — leave blank to show "Contact Us")</span>
                </p>
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label class="block text-xs text-slate-500 mb-1">Monthly</label>
                    <input v-model="tier.stripe.monthly" type="text" placeholder="price_…" class="w-full font-mono bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-colors" />
                  </div>
                  <div>
                    <label class="block text-xs text-slate-500 mb-1">Yearly</label>
                    <input v-model="tier.stripe.yearly" type="text" placeholder="price_…" class="w-full font-mono bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-colors" />
                  </div>
                  <div>
                    <label class="block text-xs text-slate-500 mb-1">Build fee (one-time)</label>
                    <input v-model="tier.stripe.build" type="text" placeholder="price_…" class="w-full font-mono bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 transition-colors" />
                  </div>
                </div>
              </div>
              <label class="flex items-center gap-2 cursor-pointer">
                <input v-model="tier.highlighted" type="checkbox" class="w-4 h-4 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-emerald-500 focus:ring-offset-0 cursor-pointer" />
                <span class="text-xs text-slate-400">Highlighted (most popular)</span>
              </label>
            </div>
          </div>
          <button type="button" @click="addTier" class="text-sm text-emerald-400 hover:text-emerald-300 transition-colors">
            + Add pricing tier
          </button>
        </div>
        <div class="flex items-center gap-3 mt-6">
          <button @click="savePricing" :disabled="pricingSaving" class="bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-medium px-5 py-2 rounded-lg transition-colors">
            {{ pricingSaving ? 'Saving...' : 'Save Pricing' }}
          </button>
          <span v-if="pricingMsg" :class="['text-sm', pricingErrors.length ? 'text-red-400' : 'text-emerald-400']">{{ pricingMsg }}</span>
        </div>
        <p class="text-xs text-slate-500 mt-3">
          Saving checks each Stripe ID against the prices above — amount, monthly/yearly/one-time, and test vs live mode.
        </p>
        <ul v-if="pricingErrors.length" class="mt-4 space-y-1.5 rounded-lg border border-red-500/30 bg-red-500/5 p-4">
          <li v-for="e in pricingErrors" :key="e" class="text-sm text-red-300">{{ e }}</li>
        </ul>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue';

const hero = reactive({ headline: '', subheadline: '', cta_primary: '', cta_secondary: '' });
const heroSaving = ref(false);
const heroMsg = ref('');

const pricing = ref([]);
const pricingSaving = ref(false);
const pricingMsg = ref('');
const pricingErrors = ref([]);
const slugsInUse = ref([]);
// Slugs as they were when loaded — a tier keeps its slug locked even if the field is edited.
const savedSlugs = new WeakMap();

function isSlugLocked(tier) {
  const original = savedSlugs.get(tier);
  return !!original && slugsInUse.value.includes(original);
}

// Yearly is 10× monthly unless it's been set to something else by hand.
function onMonthlyInput(tier) {
  const prev = tier._lastMonthly;
  const prevAuto = prev !== undefined && prev !== '' ? String(Number(prev) * 10) : '';
  if (!tier.price_yearly || tier.price_yearly === prevAuto) {
    const n = Number(tier.price_monthly);
    tier.price_yearly = tier.price_monthly && Number.isFinite(n) ? String(n * 10) : '';
  }
  tier._lastMonthly = tier.price_monthly;
}

function prepTier(t) {
  return {
    ...t,
    stripe: { monthly: '', yearly: '', build: '', ...(t.stripe || {}) },
    _featuresText: (t.features || []).join('\n'),
    _lastMonthly: t.price_monthly || '',
  };
}

// Pricing page shows tiers in this order (left → right).
function moveTier(idx, dir) {
  const to = idx + dir;
  if (to < 0 || to >= pricing.value.length) return;
  const [t] = pricing.value.splice(idx, 1);
  pricing.value.splice(to, 0, t);
}

function addTier() {
  pricing.value.push(prepTier({
    name: '',
    slug: '',
    price_monthly: '',
    price_yearly: '',
    build_cost: '',
    description: '',
    features: [],
    highlighted: false,
  }));
}

async function saveHero() {
  heroSaving.value = true;
  heroMsg.value = '';
  try {
    const res = await fetch('/api/settings/hero', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ value: { ...hero } }),
    });
    if (!res.ok) throw new Error('Failed to save');
    heroMsg.value = 'Saved!';
    setTimeout(() => heroMsg.value = '', 3000);
  } catch {
    heroMsg.value = 'Error saving';
  } finally {
    heroSaving.value = false;
  }
}

async function savePricing() {
  pricingSaving.value = true;
  pricingMsg.value = '';
  pricingErrors.value = [];
  try {
    const tiers = pricing.value.map(t => ({
      name: t.name,
      slug: t.slug,
      price_monthly: t.price_monthly,
      price_yearly: t.price_yearly,
      build_cost: t.build_cost,
      description: t.description,
      features: t._featuresText.split('\n').map(f => f.trim()).filter(Boolean),
      highlighted: t.highlighted,
      stripe: { ...t.stripe },
    }));
    const res = await fetch('/api/settings/pricing', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ value: tiers }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      pricingErrors.value = data.details || [];
      throw new Error(data.details ? 'Not saved — fix the issues below' : (data.error || 'Error saving'));
    }
    // Reload from what the server stored (slugs normalized, etc.)
    pricing.value = data.value.map(prepTier);
    pricing.value.forEach(t => savedSlugs.set(t, t.slug));
    pricingMsg.value = 'Saved!';
    setTimeout(() => pricingMsg.value = '', 3000);
  } catch (err) {
    pricingMsg.value = err.message || 'Error saving';
  } finally {
    pricingSaving.value = false;
  }
}

onMounted(async () => {
  try {
    const [res, usageRes] = await Promise.all([
      fetch('/api/settings/all', { credentials: 'include' }),
      fetch('/api/settings/pricing/usage', { credentials: 'include' }),
    ]);
    if (usageRes.ok) slugsInUse.value = (await usageRes.json()).slugsInUse || [];
    if (res.ok) {
      const data = await res.json();
      if (data.hero) {
        Object.assign(hero, data.hero.value);
      }
      if (data.pricing) {
        pricing.value = data.pricing.value.map(prepTier);
        pricing.value.forEach(t => savedSlugs.set(t, t.slug));
      }
    }
  } catch {
    // ignore
  }
});
</script>
