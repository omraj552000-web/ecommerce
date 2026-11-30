// Shared helpers used by every page.
const API = '/api';

const Auth = {
  get token() { return localStorage.getItem('token'); },
  get user() { try { return JSON.parse(localStorage.getItem('user')); } catch { return null; } },
  save(data) { localStorage.setItem('token', data.token); localStorage.setItem('user', JSON.stringify(data.user)); },
  logout() { localStorage.removeItem('token'); localStorage.removeItem('user'); location.href = '/index.html'; }
};

const Cart = {
  get() { try { return JSON.parse(localStorage.getItem('cart')) || []; } catch { return []; } },
  set(items) { localStorage.setItem('cart', JSON.stringify(items)); renderHeader(); },
  add(product, qty = 1) {
    const items = this.get();
    const found = items.find(i => i.id === product.id);
    if (found) found.quantity += qty;
    else items.push({ id: product.id, name: product.name, price: product.price, image: product.image, quantity: qty });
    this.set(items);
  },
  update(id, qty) {
    let items = this.get();
    if (qty <= 0) items = items.filter(i => i.id !== id);
    else items.forEach(i => { if (i.id === id) i.quantity = qty; });
    this.set(items);
  },
  clear() { this.set([]); },
  count() { return this.get().reduce((n, i) => n + i.quantity, 0); },
  total() { return this.get().reduce((s, i) => s + i.price * i.quantity, 0); }
};

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (Auth.token) headers.Authorization = 'Bearer ' + Auth.token;
  const res = await fetch(API + path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

const money = n => '₹' + Number(n).toLocaleString('en-IN');

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderHeader() {
  const el = document.getElementById('header');
  if (!el) return;
  const user = Auth.user;
  el.innerHTML = `
    <a class="logo" href="/index.html">🛒 ShopEasy</a>
    <nav>
      <a href="/index.html">Products</a>
      <a href="/cart.html">Cart<span class="badge">${Cart.count()}</span></a>
      ${user
        ? `<a href="/orders.html">My Orders</a><span>Hi, ${escapeHtml(user.name)}</span><a href="#" id="logout">Logout</a>`
        : `<a href="/login.html">Login</a><a href="/register.html">Register</a>`}
    </nav>`;
  const lo = document.getElementById('logout');
  if (lo) lo.onclick = e => { e.preventDefault(); Auth.logout(); };
}

document.addEventListener('DOMContentLoaded', renderHeader);
