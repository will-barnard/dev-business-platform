import { createRouter, createWebHistory } from 'vue-router';
import Home from '../views/Home.vue';

const routes = [
  { path: '/', name: 'home', component: Home },
  { path: '/portfolio', name: 'portfolio', component: () => import('../views/Portfolio.vue') },
  { path: '/pricing', name: 'pricing', component: () => import('../views/Pricing.vue') },
  { path: '/contact', name: 'contact', component: () => import('../views/Contact.vue') },
  { path: '/domain-setup', name: 'domain-setup', component: () => import('../views/DomainSetup.vue') },
  { path: '/stripe-setup', name: 'stripe-setup', component: () => import('../views/StripeSetup.vue') },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior() {
    return { top: 0 };
  },
});

export default router;
