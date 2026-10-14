<template>
  <div class="pt-28 pb-20">
    <div class="mx-auto max-w-3xl px-6">
      <div class="mb-10">
        <p class="text-sm font-mono text-emerald-400 mb-2">// domain setup</p>
        <h1 class="text-4xl font-bold text-white">Setting Up Your Domain</h1>
        <p class="mt-4 text-slate-400 leading-relaxed">
          Your website needs a domain name (like <span class="font-mono text-slate-300">yourbusiness.com</span>) managed
          through Cloudflare. You'll own the domain and the account. I just need access to connect it to your new site.
          This takes about 15 minutes.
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
        <!-- Step 1: account (both paths) -->
        <li class="rounded-xl border border-slate-800 bg-slate-900/30 p-6">
          <StepHeader :n="1" title="Create a Cloudflare account" />
          <p class="text-sm text-slate-400 leading-relaxed">
            Sign up at
            <a href="https://dash.cloudflare.com/sign-up" target="_blank" rel="noopener" class="text-emerald-400 hover:text-emerald-300 underline underline-offset-2">dash.cloudflare.com/sign-up</a>
            using your own email address, then verify your email.
          </p>
          <p class="text-sm text-slate-400 leading-relaxed mt-3">
            Use an email you'll always have access to. This account will own your domain.
            I also recommend turning on two-factor authentication under <Menu>My Profile → Authentication</Menu>.
          </p>
        </li>

        <!-- Step 2: new domain -->
        <li v-if="path === 'new'" class="rounded-xl border border-slate-800 bg-slate-900/30 p-6">
          <StepHeader :n="2" title="Purchase your domain name" />
          <ol class="space-y-2 text-sm text-slate-400 list-decimal list-inside marker:text-emerald-400 marker:font-mono">
            <li>In the Cloudflare dashboard, go to <Menu>Domain Registration → Register Domains</Menu>.</li>
            <li>Search for the name you want, e.g. <span class="font-mono text-slate-300">yourbusiness.com</span>.</li>
            <li>Purchase it. Cloudflare sells domains at cost, usually about $10–15 a year for a .com.</li>
          </ol>
          <Note>
            Make sure your contact details are accurate and leave <strong class="text-slate-200">auto-renew</strong> on.
            If the domain expires, your website and any email on it stop working.
          </Note>
        </li>

        <!-- Step 2: existing domain -->
        <li v-else class="rounded-xl border border-slate-800 bg-slate-900/30 p-6">
          <StepHeader :n="2" title="Add your existing domain to Cloudflare" />
          <Note tone="warn" flush class="mb-4">
            <strong class="text-slate-200">Use email at this domain?</strong> If you send or receive email at
            an address like <span class="font-mono">you@yourbusiness.com</span>, let me know <em>before</em> you do step 3,
            so we can make sure your email keeps working through the switch.
          </Note>
          <ol class="space-y-2 text-sm text-slate-400 list-decimal list-inside marker:text-emerald-400 marker:font-mono">
            <li>In the Cloudflare dashboard, click <Menu>Add a domain</Menu> and enter your domain name.</li>
            <li>Choose the <strong class="text-slate-200">Free</strong> plan. That's all your site needs.</li>
            <li>Cloudflare will scan your current settings. Leave them as they are and continue.</li>
            <li>Cloudflare will show you <strong class="text-slate-200">two nameservers</strong> (they look like <span class="font-mono text-slate-300">name.ns.cloudflare.com</span>). Keep that page open.</li>
          </ol>
        </li>

        <!-- Step 3: existing domain → nameservers -->
        <li v-if="path === 'existing'" class="rounded-xl border border-slate-800 bg-slate-900/30 p-6">
          <StepHeader :n="3" title="Point your domain at Cloudflare" />
          <ol class="space-y-2 text-sm text-slate-400 list-decimal list-inside marker:text-emerald-400 marker:font-mono">
            <li>Log in to wherever you bought the domain (Squarespace, GoDaddy, Namecheap, etc.).</li>
            <li>Find the domain's <strong class="text-slate-200">Nameservers</strong> setting and choose the option to use custom nameservers.</li>
            <li>Replace the existing nameservers with the two from Cloudflare and save.</li>
          </ol>
          <Note>
            On Squarespace, this is under <Menu>Domains → your domain → DNS → Domain Nameservers</Menu>.
            The change can take anywhere from a few minutes to 24 hours. Cloudflare will email you when your domain is active.
            Your current website stays up until then.
          </Note>
        </li>

        <!-- Final step: give access (both paths) -->
        <li class="rounded-xl border border-slate-800 bg-slate-900/30 p-6">
          <StepHeader :n="path === 'new' ? 3 : 4" title="Give me access to connect your website" />
          <ol class="space-y-2 text-sm text-slate-400 list-decimal list-inside marker:text-emerald-400 marker:font-mono">
            <li>Go to <Menu>Manage Account → Members</Menu> and click <Menu>Invite</Menu>.</li>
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
            <li>For <strong class="text-slate-200">scope</strong>, select your domain.</li>
            <li>For <strong class="text-slate-200">role</strong>, choose <strong class="text-slate-200">Domain DNS</strong>. That lets me manage the website connection and nothing else.</li>
            <li>Click <Menu>Continue to summary</Menu>, then <Menu>Invite</Menu>.</li>
          </ol>
        </li>
      </ol>

      <!-- After -->
      <div class="mt-10 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-6">
        <h2 class="text-lg font-semibold text-white">That's it</h2>
        <p class="mt-2 text-sm text-slate-400 leading-relaxed">
          Once I accept the invite, I'll connect your domain to your new website and let you know when it's live.
          You keep full ownership of the domain and your Cloudflare account. I'll only manage the technical
          settings the website needs, and you can remove my access at any time from the same Members page.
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
  { id: 'new', title: "I need a domain", subtitle: "Buy a new domain name through Cloudflare" },
  { id: 'existing', title: "I already have a domain", subtitle: "Bought elsewhere, e.g. Squarespace or GoDaddy" },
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

// Small presentational helpers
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
