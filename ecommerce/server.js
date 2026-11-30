const express = require('express');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');

const app = express();
const db = new Database(path.join(__dirname, 'store.db'));
const JWT_SECRET = process.env.JWT_SECRET || 'change-this-secret';
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  price REAL NOT NULL,
  image TEXT,
  stock INTEGER DEFAULT 100
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  total REAL NOT NULL,
  address TEXT NOT NULL,
  status TEXT DEFAULT 'Placed',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  quantity INTEGER NOT NULL,
  price REAL NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
);
`);

if (db.prepare('SELECT COUNT(*) c FROM products').get().c === 0) {
  const ins = db.prepare('INSERT INTO products (name, description, price, image, stock) VALUES (?,?,?,?,?)');
  [
    ['Wireless Headphones', 'Over-ear Bluetooth headphones with 30 hour battery.', 2499, 'https://picsum.photos/seed/headphones/400/300', 50],
    ['Smart Watch', 'Fitness tracking, heart rate and notifications.', 3999, 'https://picsum.photos/seed/watch/400/300', 30],
    ['Backpack', 'Water resistant 25L laptop backpack.', 1299, 'https://picsum.photos/seed/backpack/400/300', 80],
    ['Running Shoes', 'Lightweight breathable shoes for daily runs.', 2899, 'https://picsum.photos/seed/shoes/400/300', 60],
    ['Mechanical Keyboard', 'RGB hot-swappable mechanical keyboard.', 3499, 'https://picsum.photos/seed/keyboard/400/300', 40],
    ['Water Bottle', 'Insulated steel bottle, keeps cold for 24 hours.', 599, 'https://picsum.photos/seed/bottle/400/300', 120]
  ].forEach(p => ins.run(...p));
}

function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Login required' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function makeToken(user) {
  return jwt.sign({ id: user.id, name: user.name, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
}

app.post('/api/register', (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: 'All fields are required' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email))
    return res.status(409).json({ error: 'Email already registered' });
  const hash = bcrypt.hashSync(password, 10);
  const info = db.prepare('INSERT INTO users (name, email, password) VALUES (?,?,?)').run(name, email, hash);
  const user = { id: info.lastInsertRowid, name, email };
  res.json({ token: makeToken(user), user });
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email || '');
  if (!user || !bcrypt.compareSync(password || '', user.password))
    return res.status(401).json({ error: 'Invalid email or password' });
  res.json({ token: makeToken(user), user: { id: user.id, name: user.name, email: user.email } });
});

app.get('/api/products', (req, res) => {
  const q = (req.query.q || '').trim();
  const rows = q
    ? db.prepare('SELECT * FROM products WHERE name LIKE ? OR description LIKE ?').all(`%${q}%`, `%${q}%`)
    : db.prepare('SELECT * FROM products').all();
  res.json(rows);
});

app.get('/api/products/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Product not found' });
  res.json(p);
});

app.post('/api/orders', auth, (req, res) => {
  const { address, items } = req.body || {};
  if (!address || !Array.isArray(items) || items.length === 0)
    return res.status(400).json({ error: 'Address and at least one item are required' });

  const getProduct = db.prepare('SELECT * FROM products WHERE id = ?');
  const place = db.transaction(() => {
    let total = 0;
    const lines = [];
    for (const it of items) {
      const qty = parseInt(it.quantity, 10);
      const p = getProduct.get(it.product_id);
      if (!p || !(qty > 0)) throw new Error('Invalid item in cart');
      if (p.stock < qty) throw new Error(`Not enough stock for ${p.name}`);
      total += p.price * qty;
      lines.push({ p, qty });
    }
    const order = db.prepare('INSERT INTO orders (user_id, total, address) VALUES (?,?,?)')
      .run(req.user.id, total, address);
    const insItem = db.prepare('INSERT INTO order_items (order_id, product_id, quantity, price) VALUES (?,?,?,?)');
    const dec = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
    for (const { p, qty } of lines) {
      insItem.run(order.lastInsertRowid, p.id, qty, p.price);
      dec.run(qty, p.id);
    }
    return { orderId: order.lastInsertRowid, total };
  });

  try {
    res.json(place());
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/orders', auth, (req, res) => {
  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  const itemsStmt = db.prepare(`
    SELECT oi.quantity, oi.price, p.name FROM order_items oi
    JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?`);
  res.json(orders.map(o => ({ ...o, items: itemsStmt.all(o.id) })));
});

app.listen(PORT, () => console.log(`E-commerce store running at http://localhost:${PORT}`));
