<template>
  <div class="pt-28 pb-20">
    <div class="mx-auto max-w-3xl px-6">
      <div class="mb-10">
        <p class="text-sm font-mono text-emerald-400 mb-2">// stripe setup</p>
        <h1 class="text-4xl font-bold text-white">Setting Up Payments with Stripe</h1>
        <p class="mt-4 text-slate-400 leading-relaxed">
          Your website takes payments through Stripe. The account is yours: customers pay you, and the money goes straight
          to your bank. I just need developer access to connect it to your site. Creating the account takes about
          20 minutes, and Stripe may take a day or two to verify your details, so it's worth starting early.
        </p>
      </div>

      <!-- Path picker -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-10" role="tablist">
        <button
          v-for="opt in paths"
          :key="opt.id"
          role="tab"
          :aria-selected="path === opt.id"
          @click="path = opt.id"
          :class="[
            'rounded-xl border p-4 text-left transition-colors',
            path === opt.id
              ? 'border-emerald-500/50 bg-emerald-500/5 ring-1 ring-emerald-500/20'
              : 'border-slate-800 bg-slate-900/30 hover:border-slate-700'
          ]"
        >
          <p class="text-sm font-semibold text-white">{{ opt.title }}</p>
          <p class="text-xs text-slate-400 mt-1">{{ opt.subtitle }}</p>
        </button>
      </div>

      <ol class="space-y-6">
        <!-- New: create the account -->
        <li v-if="path === 'new'" class="rounded-xl border border-slate-800 bg-slate-900/30 p-6">
          <StepHeader :n="1" title="Create a Stripe account" />
          <p class="text-sm text-slate-400 leading-relaxed">
            Sign up at
            <a href="https://dashboard.stripe.com/register" target="_blank" rel="noopener" class="text-emerald-400 hover:text-emerald-300 underline underline-offset-2">dashboard.stripe.com/register</a>
            using your own email address, then verify your email.
          </p>
          <p class="text-sm text-slate-400 leading-relaxed mt-3">
            Use an email you'll always have access to. Whoever creates the account owns it and is who Stripe pays.
            Turn on two-step authentication when Stripe offers it. This account handles your money.
          </p>
        </li>

        <!-- New: activate -->
        <li v-if="path === 'new'" class="rounded-xl border border-slate-800 bg-slate-900/30 p-6">
          <StepHeader :n="2" title="Activate payments" />
          <p class="text-sm text-slate-400 leading-relaxed mb-3">
            Until this step is done Stripe only allows test payments. Click <Menu>Activate payments</Menu> (or
            <Menu>Complete your profile</Menu>) on the dashboard home and fill in:
          </p>
          <ol class="space-y-2 text-sm text-slate-400 list-decimal list-inside marker:text-emerald-400 marker:font-mono">
            <li>Your <strong class="text-slate-200">business type</strong> and legal name, plus your EIN (or your SSN if you're a sole proprietor).</li>
            <li>A short description of what you sell and your website address.</li>
            <li>The <strong class="text-slate-200">bank account</strong> you want payouts sent to.</li>
            <li>Identity verification for the account owner. Stripe may ask for a photo ID.</li>
          </ol>
          <Note>
            Not sure whose name the account should be in (you personally, a partner, or an LLC)? Ask your accountant
            before you start. It decides whose tax forms Stripe sends at the end of the year.
          </Note>
        </li>

        <!-- New: public details -->
        <li v-if="path === 'new'" class="rounded-xl border border-slate-800 bg-slate-900/30 p-6">
          <StepHeader :n="3" title="Set what customers see on their statement" />
          <ol class="space-y-2 text-sm text-slate-400 list-decimal list-inside marker:text-emerald-400 marker:font-mono">
            <li>
              Go to <Menu>Settings → Business → Public details</Menu>
              (<a href="https://dashboard.stripe.com/settings/public" target="_blank" rel="noopener" class="text-emerald-400 hover:text-emerald-300 underline underline-offset-2">direct link</a>).
            </li>
            <li>Set the <strong class="text-slate-200">statement descriptor</strong> to a name customers will recognize, like <span class="font-mono text-slate-300">YOURBUSINESS.COM</span>.</li>
            <li>Add a support email (and phone, if you like) so customers can reach you about a charge.</li>
          </ol>
          <Note>
            A name customers don't recognize on their card statement is the most common reason for disputed charges,
            and every dispute costs you a fee.
          </Note>
        </li>

        <!-- Existing: check it's ready -->
        <li v-if="path === 'existing'" class="rounded-xl border border-slate-800 bg-slate-900/30 p-6">
          <StepHeader :n="1" title="Check your account is ready" />
          <ol class="space-y-2 text-sm text-slate-400 list-decimal list-inside marker:text-emerald-400 marker:font-mono">
            <li>On the dashboard home, make sure there's no <Menu>Activate payments</Menu> or <Menu>Complete your profile</Menu> prompt left.</li>
            <li>Under <Menu>Settings → Business → Public details</Menu>, check the <strong class="text-slate-200">statement descriptor</strong> is a name your customers will recognize.</li>
            <li>Check payouts are going to the right bank account.</li>
          </ol>
          <Note tone="warn">
            <strong class="text-slate-200">Already using this Stripe account elsewhere</strong> (another website, a shop, invoices)? That's fine,
            but tell me. Everything will share one account and one statement name, and I'll make sure the new site doesn't
            interfere with what's already set up.
          </Note>
        </li>

        <!-- Final step: give access (both paths) -->
        <li class="rounded-xl border border-slate-800 bg-slate-900/30 p-6">
          <StepHeader :n="path === 'new' ? 4 : 2" title="Add me as a developer" />
          <ol class="space-y-2 text-sm text-slate-400 list-decimal list-inside marker:text-emerald-400 marker:font-mono">
            <li>
              Go to <Menu>Settings → Team</Menu>
              (<a href="https://dashboard.stripe.com/settings/team" target="_blank" rel="noopener" class="text-emerald-400 hover:text-emerald-300 underline underline-offset-2">direct link</a>)
              and click <Menu>Add member</Menu>.
            </li>
            <li>Enter my email address:</li>
          </ol>
          <div class="my-3 flex items-center gap-2">
            <code class="flex-1 min-w-0 truncate rounded-lg border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-white font-mono">{{ inviteEmail }}</code>
            <button
              @click="copyEmail"
              class="shrink-0 rounded-lg border border-slate-700 px-4 py-2.5 text-sm text-slate-300 hover:border-emerald-500 hover:text-white transition-colors"
            >
              {{ copied ? 'Copied' : 'Copy' }}
            </button>
          </div>
          <ol start="3" class="space-y-2 text-sm text-slate-400 list-decimal list-inside marker:text-emerald-400 marker:font-mono">
            <li>For <strong class="text-slate-200">role</strong>, choose <strong class="text-slate-200">Developer</strong>.</li>
            <li>Click <Menu>Send invites</Menu>. The invite expires after 10 days, so send it when you're ready.</li>
          </ol>
          <Note>
            The Developer role lets me connect your website and test it. It <strong class="text-slate-200">can't</strong> see or change
            your bank details or payouts, or add other people to your account.
            Please don't email me API keys. With this access I can create them myself, so they never sit in anyone's inbox.
          </Note>
        </li>
      </ol>

      <!-- Good to know -->
      <div class="mt-10 rounded-xl border border-slate-800 bg-slate-900/30 p-6">
        <h2 class="text-lg font-semibold text-white">Good to know</h2>
        <ul class="mt-3 space-y-2 text-sm text-slate-400 leading-relaxed list-disc list-inside marker:text-emerald-400">
          <li>
            Stripe takes its processing fee from each payment before it reaches you
            (<a href="https://stripe.com/pricing" target="_blank" rel="noopener" class="text-emerald-400 hover:text-emerald-300 underline underline-offset-2">current rates</a>).
            The rest is paid out to your bank automatically every few days.
          </li>
          <li>
            <strong class="text-slate-200">Sales tax:</strong> if your business needs to collect it, we'll turn on Stripe Tax together
            before launch. Have your state sales tax registration handy.
          </li>
          <li>Refunds and disputes are handled from your Stripe dashboard. I'll show you where.</li>
        </ul>
      </div>

      <!-- After -->
      <div class="mt-6 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-6">
        <h2 class="text-lg font-semibold text-white">That's it</h2>
        <p class="mt-2 text-sm text-slate-400 leading-relaxed">
          Once I accept the invite, I'll connect Stripe to your website and test the whole checkout with Stripe's test
          cards before any real payment goes through. Then I'll let you know when you're ready to take orders.
          You keep full ownership of the account and every payment goes straight to you.
        </p>
        <p class="mt-3 text-sm text-slate-400 leading-relaxed">
          You can remove my access at any time from the same Team page. If you do, also delete any API keys with my name on
          them under <Menu>Developers → API keys</Menu>. Removing a person doesn't switch off keys they created.
        </p>
        <p class="mt-4 text-sm text-slate-400">
          Stuck on a step?
          <RouterLink to="/contact" class="text-emerald-400 hover:text-emerald-300 underline underline-offset-2">Send me a message</RouterLink>
          and I'll walk you through it.
        </p>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, h, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';

const inviteEmail = 'barnardwill@gmail.com';

const paths = [
  { id: 'new', title: "I'm new to Stripe", subtitle: 'Create an account for your business' },
  { id: 'existing', title: 'I already have Stripe', subtitle: 'Use the account you already take payments with' },
];

// ?type=existing lets you link straight to the right instructions.
const route = useRoute();
const router = useRouter();
const path = ref(route.query.type === 'existing' ? 'existing' : 'new');
watch(path, (v) => router.replace({ query: v === 'existing' ? { type: 'existing' } : {} }));

const copied = ref(false);
async function copyEmail() {
  try {
    await navigator.clipboard.writeText(inviteEmail);
    copied.value = true;
    setTimeout(() => (copied.value = false), 2000);
  } catch {
    // clipboard blocked — the address is visible to copy by hand
  }
}

// Small presentational helpers (same as DomainSetup.vue)
const StepHeader = (props) =>
  h('div', { class: 'flex items-center gap-3 mb-4' }, [
    h('span', { class: 'w-7 h-7 shrink-0 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-mono flex items-center justify-center' }, String(props.n)),
    h('h2', { class: 'text-lg font-semibold text-white' }, props.title),
  ]);
StepHeader.props = ['n', 'title'];

const Menu = (_, { slots }) =>
  h('span', { class: 'font-medium text-slate-200' }, slots.default?.());

const Note = (props, { slots, attrs }) =>
  h('p', {
    class: [
      props.flush ? '' : 'mt-4',
      'text-sm leading-relaxed rounded-lg border px-4 py-3',
      props.tone === 'warn'
        ? 'border-amber-500/30 bg-amber-500/5 text-amber-100/80'
        : 'border-slate-700 bg-slate-950/50 text-slate-400',
      attrs.class,
    ],
  }, slots.default?.());
Note.props = ['tone', 'flush'];
Note.inheritAttrs = false;
</script>
