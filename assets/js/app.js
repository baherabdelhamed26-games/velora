/* BEBO SHOES storefront engine — catalogue, cart, checkout, admin.
   Runs against Supabase when window.VELORA_CONFIG is filled in, otherwise
   falls back to the bundled catalogue + this device's storage. */
(function () {
  'use strict';

  var CFG = window.VELORA_CONFIG || {};
  var REMOTE = !!(CFG.supabaseUrl && CFG.supabaseAnonKey);

  var CART_KEY = 'velora.cart.v1';
  var ORDERS_KEY = 'velora.orders.v1';
  var PROD_KEY = 'velora.products.v1';
  var ADMIN_KEY = 'velora.pass.v1';
  var LAST_ORDER = 'velora.lastorder.v1';
  var FREE_SHIPPING = 3000;
  var SHIPPING = 60;
  var WHATSAPP = '201030823989';

  var GOVERNORATES = ['Cairo','Giza','Alexandria','Qalyubia','Port Said','Suez','Dakahlia','Sharqia','Gharbia','Monufia','Beheira','Kafr El Sheikh','Damietta','Ismailia','Faiyum','Beni Suef','Minya','Asyut','Sohag','Qena','Luxor','Aswan','Red Sea','New Valley','Matrouh','North Sinai','South Sinai'];

  /* ---------- utils ---------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function egp(n) { return Number(n).toLocaleString('en-EG') + ' EGP'; }
  function read(key, fallback) { try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; } }
  function write(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
  function sess(key, val) { try { if (val === undefined) return sessionStorage.getItem(key); sessionStorage.setItem(key, val); } catch (e) { return null; } }
  function sessObj(key, val) { try { if (val === undefined) return JSON.parse(sessionStorage.getItem(key) || 'null'); sessionStorage.setItem(key, JSON.stringify(val)); } catch (e) { return null; } }

  /* ---------- supabase REST ---------- */
  function api(path, opts) {
    opts = opts || {};
    var headers = {
      'apikey': CFG.supabaseAnonKey,
      'Authorization': 'Bearer ' + CFG.supabaseAnonKey,
      'Content-Type': 'application/json'
    };
    if (opts.prefer) headers['Prefer'] = opts.prefer;
    return fetch(CFG.supabaseUrl + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) {
      return r.text().then(function (t) {
        var data = null;
        try { data = t ? JSON.parse(t) : null; } catch (e) { data = t; }
        if (!r.ok) throw new Error('API ' + r.status + ': ' + (typeof data === 'string' ? data : JSON.stringify(data)));
        return data;
      });
    });
  }
  function rpc(fn, args) { return api('/rest/v1/rpc/' + fn, { method: 'POST', body: args }); }

  function mapRow(r) {
    return {
      id: r.id, name: r.name, gender: r.gender, collection: r.collection,
      price: r.price, compareAt: r.compare_at, badge: r.badge, isNew: r.is_new,
      popularity: r.popularity, stock: r.stock, active: r.active, limited: r.limited,
      images: r.images || [], colors: r.colors || [], sizes: r.sizes || [],
      desc: r.description, features: r.features || []
    };
  }

  function loadCatalogue() {
    if (!REMOTE) return Promise.resolve();
    return api('/rest/v1/velora_products?select=*&order=sort_order.asc').then(function (rows) {
      if (Array.isArray(rows) && rows.length) window.VELORA_PRODUCTS = rows.map(mapRow);
    }).catch(function (e) {
      console.warn('catalogue offline, using bundled data', e);
      var t = $('.toast');
      if (t) { t.textContent = 'Catalogue could not load — showing the default collection.'; t.classList.add('is-on'); }
    });
  }

  /* ---------- catalogue ---------- */
  function products() {
    if (REMOTE) return window.VELORA_PRODUCTS.map(function (p) { return Object.assign({}, p); });
    var over = read(PROD_KEY, {});
    return window.VELORA_PRODUCTS.map(function (p) {
      var o = over[p.id] || {};
      return Object.assign({}, p, {
        price: o.price != null ? Number(o.price) : p.price,
        stock: o.stock != null ? Number(o.stock) : p.stock,
        active: o.active != null ? !!o.active : p.active
      });
    });
  }
  function liveProducts() { return products().filter(function (p) { return p.active && p.stock > 0; }); }
  function product(id) { return products().filter(function (p) { return p.id === id; })[0]; }

  /* ---------- cart ---------- */
  function cart() { return read(CART_KEY, []); }
  function saveCart(c) { write(CART_KEY, c); paintCartCount(); }
  function cartCount() { return cart().reduce(function (n, l) { return n + l.qty; }, 0); }
  function cartLines() {
    return cart().map(function (l) {
      var p = product(l.id);
      if (!p) return null;
      return { id: l.id, size: l.size, color: l.color, qty: l.qty, product: p, line: p.price * l.qty };
    }).filter(Boolean);
  }
  function totals() {
    var lines = cartLines();
    var subtotal = lines.reduce(function (n, l) { return n + l.line; }, 0);
    var shipping = subtotal === 0 || subtotal >= FREE_SHIPPING ? 0 : SHIPPING;
    return { lines: lines, subtotal: subtotal, shipping: shipping, total: subtotal + shipping, count: cartCount() };
  }
  function addToCart(id, size, color, qty) {
    var p = product(id);
    if (!p) return false;
    qty = Math.max(1, parseInt(qty || 1, 10));
    size = size || p.sizes[0];
    color = color || p.colors[0].name;
    var c = cart();
    var found = c.filter(function (l) { return l.id === id && l.size === size && l.color === color; })[0];
    if (found) found.qty = Math.min(99, found.qty + qty); else c.push({ id: id, size: size, color: color, qty: qty });
    saveCart(c);
    return true;
  }
  function setQty(id, size, color, qty) {
    var c = cart();
    for (var i = 0; i < c.length; i++) {
      if (c[i].id === id && c[i].size === size && c[i].color === color) c[i].qty = Math.max(1, Math.min(99, parseInt(qty, 10) || 1));
    }
    saveCart(c);
  }
  function removeLine(id, size, color) { saveCart(cart().filter(function (l) { return !(l.id === id && l.size === size && l.color === color); })); }
  function clearCart() { saveCart([]); }

  /* ---------- orders ---------- */
  function localOrders() { return read(ORDERS_KEY, []); }
  function newOrderId() { return 'VLR-' + Math.floor(100000 + Math.random() * 899999); }

  function placeOrder(customer) {
    var t = totals();
    if (!t.lines.length) return Promise.resolve(null);
    var order = {
      id: newOrderId(), createdAt: new Date().toISOString(), status: 'new', payment: 'Cash on Delivery',
      customer: customer,
      items: t.lines.map(function (l) {
        return { id: l.id, name: l.product.name, size: l.size, color: l.color, qty: l.qty, price: l.product.price, image: l.product.images[0] };
      }),
      subtotal: t.subtotal, shipping: t.shipping, total: t.total
    };
    var save = function () { sessObj(LAST_ORDER, order); clearCart(); return order; };
    if (!REMOTE) {
      var list = localOrders(); list.unshift(order); write(ORDERS_KEY, list);
      return Promise.resolve(save());
    }
    return api('/rest/v1/velora_orders', {
      method: 'POST', prefer: 'return=minimal',
      body: {
        id: order.id, status: order.status, payment: order.payment,
        customer: order.customer, items: order.items,
        subtotal: order.subtotal, shipping: order.shipping, total: order.total
      }
    }).then(save).catch(function (e) {
      // never lose a real order: keep it locally and still confirm
      console.warn('order post failed', e);
      var l = localOrders(); l.unshift(order); write(ORDERS_KEY, l);
      return save();
    });
  }

  /* ---------- toast ---------- */
  var toastTimer;
  function toast(msg, linkHref, linkLabel) {
    var el = $('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
    el.innerHTML = '<span>' + esc(msg) + '</span>' + (linkHref ? '<a href="' + linkHref + '">' + esc(linkLabel || 'View') + '</a>' : '');
    requestAnimationFrame(function () { el.classList.add('is-on'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-on'); }, 4200);
  }

  /* ---------- header ---------- */
  function paintCartCount() {
    var n = cartCount();
    $$('[data-cart-count]').forEach(function (el) { el.textContent = n; el.style.display = n ? '' : 'none'; });
  }
  function initHeader() {
    var head = $('.site-head');
    var onScroll = function () { if (head) head.classList.toggle('is-stuck', window.scrollY > 8); };
    onScroll(); window.addEventListener('scroll', onScroll, { passive: true });
    var burger = $('.burger'), mnav = $('.mobile-nav');
    if (burger && mnav) burger.addEventListener('click', function () { mnav.classList.toggle('is-open'); });
    paintCartCount();
    $$('[data-year]').forEach(function (el) { el.textContent = new Date().getFullYear(); });
  }

  /* ---------- product card ---------- */
  function cardHTML(p) {
    var badge = p.badge ? '<span class="card__badge' + (p.gender === 'limited' ? ' card__badge--dark' : '') + '">' + esc(p.badge) + '</span>' : '';
    var price = '<span class="card__price">' + egp(p.price) + (p.compareAt ? ' <s style="color:var(--grey-2);font-weight:400;font-size:.78rem">' + egp(p.compareAt) + '</s>' : '') + '</span>';
    var swatches = p.colors.map(function (c) { return '<span class="swatch" style="background:' + c.hex + '" title="' + esc(c.name) + '"></span>'; }).join('');
    var stockLabel = p.stock <= 10 ? 'Only ' + p.stock + ' left' : '';
    return '<article class="card reveal">' +
      '<div class="card__media">' + badge +
        '<a href="product.html?id=' + encodeURIComponent(p.id) + '" aria-label="' + esc(p.name) + '">' +
          '<img src="' + p.images[0] + '" alt="' + esc(p.name) + ' — BEBO SHOES" loading="lazy" width="700" height="700">' +
          '<img src="' + (p.images[1] || p.images[0]) + '" alt="" aria-hidden="true" loading="lazy" width="700" height="700">' +
        '</a>' +
        '<div class="card__quick"><button type="button" data-quick-add="' + p.id + '">Quick add — ' + esc(p.sizes[0]) + '</button></div>' +
      '</div>' +
      '<div class="card__body">' +
        '<div class="card__name"><a href="product.html?id=' + encodeURIComponent(p.id) + '">' + esc(p.name) + '</a>' + price + '</div>' +
        '<div class="card__sub"><span>' + esc(p.collection) + '</span><span class="card__stock">' + esc(stockLabel) + '</span></div>' +
        '<div class="swatches">' + swatches + '</div>' +
      '</div></article>';
  }
  function renderGrid(el, list) {
    if (!el) return;
    el.innerHTML = list.map(cardHTML).join('');
    observeReveals(el);
  }

  /* ---------- reveal ---------- */
  var io = null;
  function observeReveals(root) {
    if (!('IntersectionObserver' in window)) { $$('.reveal', root || document).forEach(function (el) { el.classList.add('is-in'); }); return; }
    if (!io) io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });
    $$('.reveal', root || document).forEach(function (el) { if (!el.classList.contains('is-in')) io.observe(el); });
  }

  /* ---------- quick add ---------- */
  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest('[data-quick-add]');
    if (!btn) return;
    var p = product(btn.getAttribute('data-quick-add'));
    if (!p) return;
    addToCart(p.id, p.sizes[0], p.colors[0].name, 1);
    toast(p.name + ' added to bag', 'cart.html', 'View bag');
  });

  /* ---------- home ---------- */
  function initHome() {
    var live = liveProducts();
    renderGrid($('[data-grid="best"]'), live.slice().sort(function (a, b) { return b.popularity - a.popularity; }).slice(0, 4));
    renderGrid($('[data-grid="new"]'), live.filter(function (p) { return p.isNew; }).slice(0, 4));
    renderGrid($('[data-grid="limited"]'), live.filter(function (p) { return p.gender === 'limited'; }));
  }

  /* ---------- shop ---------- */
  var shopState = { gender: 'all', collection: 'all', sizes: [], colors: [], maxPrice: 8000, sort: 'featured' };
  function readShopParams() {
    var q = new URLSearchParams(location.search);
    if (q.get('gender')) shopState.gender = q.get('gender');
    if (q.get('collection')) shopState.collection = q.get('collection');
    if (q.get('sort')) shopState.sort = q.get('sort');
  }
  function applyFilters() {
    var list = liveProducts();
    if (shopState.gender !== 'all') list = list.filter(function (p) { return p.gender === shopState.gender; });
    if (shopState.collection !== 'all') list = list.filter(function (p) { return p.collection === shopState.collection; });
    if (shopState.sizes.length) list = list.filter(function (p) { return shopState.sizes.some(function (s) { return p.sizes.indexOf(s) > -1; }); });
    if (shopState.colors.length) list = list.filter(function (p) { return p.colors.some(function (c) { return shopState.colors.indexOf(c.family) > -1; }); });
    list = list.filter(function (p) { return p.price <= shopState.maxPrice; });
    var sorters = {
      featured: function (a, b) { return b.popularity - a.popularity; },
      'price-asc': function (a, b) { return a.price - b.price; },
      'price-desc': function (a, b) { return b.price - a.price; },
      newest: function (a, b) { return (b.isNew ? 1 : 0) - (a.isNew ? 1 : 0) || b.popularity - a.popularity; }
    };
    return list.sort(sorters[shopState.sort] || sorters.featured);
  }
  function paintShop() {
    var list = applyFilters();
    var grid = $('[data-grid="shop"]');
    var count = $('[data-count]');
    if (count) count.textContent = list.length + (list.length === 1 ? ' style' : ' styles');
    var empty = $('[data-empty]');
    if (grid) {
      if (!list.length) { grid.innerHTML = ''; if (empty) empty.style.display = 'block'; }
      else { if (empty) empty.style.display = 'none'; renderGrid(grid, list); }
    }
    $$('[data-fopt]').forEach(function (input) {
      var kind = input.getAttribute('data-fopt'), val = input.value;
      if (kind === 'gender') input.checked = shopState.gender === val;
      if (kind === 'collection') input.checked = shopState.collection === val;
    });
    $$('[data-size]').forEach(function (b) { b.classList.toggle('is-on', shopState.sizes.indexOf(Number(b.getAttribute('data-size'))) > -1); });
    $$('[data-color]').forEach(function (b) { b.classList.toggle('is-on', shopState.colors.indexOf(b.getAttribute('data-color')) > -1); });
    var range = $('[data-price-range]');
    if (range) { range.value = shopState.maxPrice; var pv = $('[data-price-val]'); if (pv) pv.textContent = 'Up to ' + egp(shopState.maxPrice); }
    var sortSel = $('[data-sort]'); if (sortSel) sortSel.value = shopState.sort;
  }
  function initShop() {
    readShopParams();
    paintShop();
    document.addEventListener('change', function (ev) {
      var t = ev.target;
      if (t.matches('[data-fopt]')) {
        var kind = t.getAttribute('data-fopt');
        if (kind === 'gender') shopState.gender = t.value;
        if (kind === 'collection') shopState.collection = t.value;
        paintShop();
      }
      if (t.matches('[data-sort]')) { shopState.sort = t.value; paintShop(); }
      if (t.matches('[data-price-range]')) { shopState.maxPrice = Number(t.value); paintShop(); }
    });
    document.addEventListener('click', function (ev) {
      var s = ev.target.closest('[data-size]');
      if (s) {
        var v = Number(s.getAttribute('data-size'));
        var i = shopState.sizes.indexOf(v);
        if (i > -1) shopState.sizes.splice(i, 1); else shopState.sizes.push(v);
        paintShop(); return;
      }
      var c = ev.target.closest('[data-color]');
      if (c) {
        var fam = c.getAttribute('data-color');
        var j = shopState.colors.indexOf(fam);
        if (j > -1) shopState.colors.splice(j, 1); else shopState.colors.push(fam);
        paintShop(); return;
      }
      if (ev.target.closest('[data-filter-toggle]')) { var f = $('.filters'); if (f) f.classList.toggle('is-open'); }
      if (ev.target.closest('[data-clear-filters]')) {
        shopState = { gender: 'all', collection: 'all', sizes: [], colors: [], maxPrice: 8000, sort: 'featured' };
        history.replaceState({}, '', 'shop.html'); paintShop();
      }
    });
  }

  /* ---------- product page ---------- */
  function initProduct() {
    var q = new URLSearchParams(location.search);
    var p = product(q.get('id')) || liveProducts()[0];
    var root = $('[data-pdp]');
    if (!p || !root) return;
    document.title = p.name + ' — BEBO SHOES';
    var state = { size: null, color: p.colors[0].name, qty: 1, img: 0 };

    $('[data-pdp-crumbs]').innerHTML = '<a href="index.html">Home</a><span>/</span><a href="shop.html">Shop</a><span>/</span><span>' + esc(p.name) + '</span>';
    $('[data-pdp-name]').textContent = p.name;
    $('[data-pdp-collection]').textContent = p.collection;
    $('[data-pdp-price]').innerHTML = egp(p.price) + (p.compareAt ? '<s>' + egp(p.compareAt) + '</s>' : '');
    $('[data-pdp-desc]').textContent = p.desc;
    $('[data-pdp-stock]').textContent = p.stock <= 10 ? 'Only ' + p.stock + ' pairs left' : 'In stock — ships in 24h';
    $('[data-pdp-features]').innerHTML = p.features.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('');
    $('[data-pdp-limit]').textContent = p.limited ? 'Limited run of ' + p.limited + ' pairs' : 'Core collection — restocked regularly';

    var main = $('[data-pdp-main]'), thumbs = $('[data-pdp-thumbs]');
    function paintGallery() {
      main.innerHTML = '<img src="' + p.images[state.img] + '" alt="' + esc(p.name) + ' — view ' + (state.img + 1) + '" width="900" height="900">';
      $$('button', thumbs).forEach(function (b, i) { b.classList.toggle('is-on', i === state.img); });
    }
    thumbs.innerHTML = p.images.map(function (src, i) {
      return '<button type="button" data-thumb="' + i + '"><img src="' + src + '" alt="' + esc(p.name) + ' thumbnail ' + (i + 1) + '" loading="lazy"></button>';
    }).join('');
    thumbs.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-thumb]');
      if (b) { state.img = Number(b.getAttribute('data-thumb')); paintGallery(); }
    });
    paintGallery();

    var colorsEl = $('[data-pdp-colors]');
    colorsEl.innerHTML = p.colors.map(function (c) {
      return '<button type="button" class="colbtn' + (c.name === state.color ? ' is-on' : '') + '" data-col="' + esc(c.name) + '"><span class="dot" style="background:' + c.hex + '"></span>' + esc(c.name) + '</button>';
    }).join('');
    colorsEl.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-col]');
      if (!b) return;
      state.color = b.getAttribute('data-col');
      $$('.colbtn', colorsEl).forEach(function (x) { x.classList.toggle('is-on', x === b); });
      $('[data-pdp-color-name]').textContent = state.color;
    });
    $('[data-pdp-color-name]').textContent = state.color;

    var sizesEl = $('[data-pdp-sizes]');
    sizesEl.innerHTML = p.sizes.map(function (s) { return '<button type="button" class="size" data-sz="' + s + '">' + s + '</button>'; }).join('');
    sizesEl.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-sz]');
      if (!b) return;
      state.size = Number(b.getAttribute('data-sz'));
      $$('.size', sizesEl).forEach(function (x) { x.classList.toggle('is-on', x === b); });
      $('[data-size-err]').style.display = 'none';
    });

    function qtyPaint() { $('[data-qty-val]').textContent = state.qty; }
    $('[data-qty-plus]').addEventListener('click', function () { state.qty = Math.min(10, state.qty + 1); qtyPaint(); });
    $('[data-qty-minus]').addEventListener('click', function () { state.qty = Math.max(1, state.qty - 1); qtyPaint(); });
    qtyPaint();

    function requireSize() {
      if (!state.size) { $('[data-size-err]').style.display = 'block'; return false; }
      return true;
    }
    $('[data-add]').addEventListener('click', function () {
      if (!requireSize()) return;
      addToCart(p.id, state.size, state.color, state.qty);
      toast(p.name + ' (EU ' + state.size + ') added to bag', 'cart.html', 'View bag');
    });
    $('[data-buy]').addEventListener('click', function () {
      if (!requireSize()) return;
      addToCart(p.id, state.size, state.color, state.qty);
      location.href = 'checkout.html';
    });

    var related = liveProducts().filter(function (x) { return x.id !== p.id && (x.gender === p.gender || x.collection === p.collection); }).slice(0, 4);
    renderGrid($('[data-grid="related"]'), related.length ? related : liveProducts().filter(function (x) { return x.id !== p.id; }).slice(0, 4));
    observeReveals();
  }

  /* ---------- cart page ---------- */
  function paintCartPage() {
    var t = totals();
    var list = $('[data-cart-list]');
    var summary = $('[data-cart-summary]');
    var emptyEl = $('[data-cart-empty]');
    if (!list) return;
    if (!t.lines.length) {
      list.innerHTML = '';
      if (emptyEl) emptyEl.style.display = 'block';
      if (summary) summary.style.display = 'none';
      return;
    }
    if (emptyEl) emptyEl.style.display = 'none';
    if (summary) summary.style.display = '';
    list.innerHTML = t.lines.map(function (l) {
      return '<div class="cart__item">' +
        '<img src="' + l.product.images[0] + '" alt="' + esc(l.product.name) + '">' +
        '<div><h3><a href="product.html?id=' + encodeURIComponent(l.id) + '">' + esc(l.product.name) + '</a></h3>' +
        '<div class="meta">Colour: ' + esc(l.color) + ' · EU ' + l.size + '</div>' +
        '<div class="row"><div class="qty qty--sm"><button type="button" data-dec="' + l.id + '|' + l.size + '|' + esc(l.color) + '">−</button><span>' + l.qty + '</span><button type="button" data-inc="' + l.id + '|' + l.size + '|' + esc(l.color) + '">+</button></div>' +
        '<button type="button" class="remove" data-rm="' + l.id + '|' + l.size + '|' + esc(l.color) + '">Remove</button></div></div>' +
        '<div class="cart__line">' + egp(l.line) + '</div></div>';
    }).join('');
    $('[data-sum-sub]').textContent = egp(t.subtotal);
    $('[data-sum-ship]').textContent = t.shipping ? egp(t.shipping) : 'Free';
    $('[data-sum-total]').textContent = egp(t.total);
    $('[data-sum-count]').textContent = t.count + (t.count === 1 ? ' item' : ' items');
    var bar = $('[data-ship-note]');
    if (bar) bar.textContent = t.shipping ? 'Add ' + egp(FREE_SHIPPING - t.subtotal) + ' more for free delivery' : 'Free delivery applied';
  }
  function initCart() {
    paintCartPage();
    var list = $('[data-cart-list]');
    if (!list) return;
    list.addEventListener('click', function (ev) {
      var t = ev.target.closest('[data-inc],[data-dec],[data-rm]');
      if (!t) return;
      var parts = (t.getAttribute('data-inc') || t.getAttribute('data-dec') || t.getAttribute('data-rm')).split('|');
      var id = parts[0], size = Number(parts[1]), color = parts[2];
      var cur = cart().filter(function (l) { return l.id === id && l.size === size && l.color === color; })[0];
      if (t.hasAttribute('data-rm')) removeLine(id, size, color);
      else if (t.hasAttribute('data-inc')) setQty(id, size, color, (cur ? cur.qty : 1) + 1);
      else setQty(id, size, color, (cur ? cur.qty : 1) - 1);
      paintCartPage();
    });
  }

  /* ---------- checkout ---------- */
  function initCheckout() {
    var q = new URLSearchParams(location.search);
    if (q.get('order')) { renderConfirmation(q.get('order')); return; }
    var t = totals();
    if (!t.lines.length) { location.replace('cart.html'); return; }
    var govSel = $('[data-gov]');
    if (govSel) govSel.innerHTML = '<option value="">Select governorate</option>' + GOVERNORATES.map(function (g) { return '<option value="' + esc(g) + '">' + esc(g) + '</option>'; }).join('');
    var mini = $('[data-mini]');
    if (mini) mini.innerHTML = t.lines.map(function (l) {
      return '<div class="mini__item"><img src="' + l.product.images[0] + '" alt=""><div><div>' + esc(l.product.name) + '</div><div class="m">' + esc(l.color) + ' · EU ' + l.size + ' · ×' + l.qty + '</div></div><div>' + egp(l.line) + '</div></div>';
    }).join('');
    $('[data-co-sub]').textContent = egp(t.subtotal);
    $('[data-co-ship]').textContent = t.shipping ? egp(t.shipping) : 'Free';
    $('[data-co-total]').textContent = egp(t.total);

    var form = $('[data-co-form]');
    if (!form) return;
    var placeBtn = $('[data-place-order]');
    if (placeBtn) placeBtn.addEventListener('click', function () { form.requestSubmit(); });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var data = {
        name: form.name.value.trim(), phone: form.phone.value.trim(), gov: form.gov.value,
        city: form.city.value.trim(), address: form.address.value.trim(), notes: form.notes.value.trim()
      };
      var bad = false;
      function fail(field, on) { field.closest('.field').classList.toggle('has-err', on); if (on) bad = true; }
      fail(form.name, data.name.length < 3);
      fail(form.phone, !/^(\+?20)?0?1[0125]\d{8}$/.test(data.phone.replace(/[\s-]/g, '')));
      fail(form.gov, !data.gov);
      fail(form.city, data.city.length < 2);
      fail(form.address, data.address.length < 8);
      if (bad) { var first = $('.field.has-err input,.field.has-err select'); if (first) first.focus(); return; }
      if (placeBtn) { placeBtn.disabled = true; placeBtn.textContent = 'Placing order…'; }
      placeOrder(data).then(function (order) {
        if (!order) return;
        location.href = 'checkout.html?order=' + encodeURIComponent(order.id);
      }).catch(function () {
        if (placeBtn) { placeBtn.disabled = false; placeBtn.textContent = 'Place order'; }
        toast('Could not place the order. Please try again.');
      });
    });
  }

  function findOrder(id) {
    var last = sessObj(LAST_ORDER);
    if (last && last.id === id) return last;
    return localOrders().filter(function (o) { return o.id === id; })[0];
  }

  function renderConfirmation(id) {
    var view = $('[data-confirm]');
    if (!view) return;
    var wrapEl = $('.checkout');
    if (wrapEl) wrapEl.style.display = 'none';
    view.style.display = 'block';
    var order = findOrder(id);
    if (!order) {
      view.innerHTML = '<div class="confirm"><h1>Order not found</h1><p class="muted" style="margin-top:14px">We could not find that order in this browser. Message us on WhatsApp with your order number and we will find it.</p><a class="btn" href="https://wa.me/' + WHATSAPP + '?text=Hello%20BEBO SHOES%2C%20my%20order%20number%20is%20' + encodeURIComponent(id) + '" target="_blank" rel="noopener" style="margin-top:24px">Message us</a><a class="link-arrow" href="shop.html" style="display:block;margin-top:18px">Continue shopping</a></div>';
      return;
    }
    var waLines = order.items.map(function (i) { return '• ' + i.name + ' — ' + i.color + ' / EU ' + i.size + ' ×' + i.qty; }).join('\n');
    var msg = 'Hello BEBO SHOES, I just placed order ' + order.id + '.\n\n' + waLines + '\n\nTotal: ' + egp(order.total) + ' (Cash on Delivery)\nName: ' + order.customer.name + '\nAddress: ' + order.customer.address + ', ' + order.customer.city + ', ' + order.customer.gov + '\nPhone: ' + order.customer.phone;
    var wa = 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent(msg);
    view.innerHTML = '<div class="confirm">' +
      '<div class="confirm__tick">✓</div><h1>Order confirmed</h1>' +
      '<div class="order-no">Order ' + esc(order.id) + '</div>' +
      '<p class="muted" style="margin-top:14px;max-width:46ch;margin-left:auto;margin-right:auto">Your order is saved and we will call you to confirm delivery. Payment is cash on delivery.</p>' +
      '<div class="confirm__box">' +
        '<div class="row"><span>Name</span><strong>' + esc(order.customer.name) + '</strong></div>' +
        '<div class="row"><span>Phone</span><strong>' + esc(order.customer.phone) + '</strong></div>' +
        '<div class="row"><span>Address</span><strong>' + esc(order.customer.address) + ', ' + esc(order.customer.city) + ', ' + esc(order.customer.gov) + '</strong></div>' +
        order.items.map(function (i) { return '<div class="row"><span>' + esc(i.name) + ' · ' + esc(i.color) + ' · EU ' + i.size + ' ×' + i.qty + '</span><strong>' + egp(i.price * i.qty) + '</strong></div>'; }).join('') +
        '<div class="row"><span>Delivery</span><strong>' + (order.shipping ? egp(order.shipping) : 'Free') + '</strong></div>' +
        '<div class="row"><span>Total (COD)</span><strong>' + egp(order.total) + '</strong></div>' +
      '</div>' +
      '<a class="btn btn--solid" href="' + wa + '" target="_blank" rel="noopener">Send order on WhatsApp</a>' +
      '<p class="muted" style="margin-top:16px;font-size:.8rem">Order number ' + esc(order.id) + ' — keep it for reference.</p>' +
      '<a class="link-arrow" href="shop.html" style="display:inline-block;margin-top:18px">Continue shopping</a></div>';
    window.scrollTo(0, 0);
  }

  /* ---------- contact ---------- */
  function initContact() {
    var f = $('[data-contact-form]');
    if (!f) return;
    f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var name = (f.name.value || '').trim(), msg = (f.message.value || '').trim();
      if (!name || !msg) return;
      window.open('https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent('Hello BEBO SHOES, I am ' + name + '.\n\n' + msg), '_blank', 'noopener');
    });
  }

  /* ---------- admin ---------- */
  function getPass() { return sess(ADMIN_KEY); }
  function adminUnlocked() { return !!getPass(); }

  function adminCheck(pass) {
    if (!REMOTE) return Promise.resolve(pass === (CFG.adminPass || 'velora2026'));
    return rpc('velora_admin_check', { p_pass: pass });
  }
  function fetchAdminOrders() {
    var pass = getPass();
    if (!REMOTE) return Promise.resolve(localOrders());
    return rpc('velora_admin_orders', { p_pass: pass });
  }

  function initAdmin() {
    var gate = $('[data-admin-gate]'), app = $('[data-admin-app]');
    function paint() {
      var on = adminUnlocked();
      if (gate) gate.style.display = on ? 'none' : 'block';
      if (app) app.style.display = on ? 'block' : 'none';
      if (on) paintAdmin();
    }
    var lf = $('[data-login-form]');
    if (lf) lf.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var btn = $('button[type=submit]', lf);
      if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
      adminCheck(lf.pin.value).then(function (ok) {
        if (ok) { sess(ADMIN_KEY, lf.pin.value); paint(); }
        else { $('[data-login-err]').style.display = 'block'; }
      }).catch(function () { $('[data-login-err]').style.display = 'block'; })
        .then(function () { if (btn) { btn.disabled = false; btn.textContent = 'Unlock'; } });
    });
    $$('[data-tab]').forEach(function (b) {
      b.addEventListener('click', function () {
        $$('[data-tab]').forEach(function (x) { x.classList.toggle('is-on', x === b); });
        $$('[data-pane]').forEach(function (p) { p.style.display = p.getAttribute('data-pane') === b.getAttribute('data-tab') ? 'block' : 'none'; });
      });
    });
    document.addEventListener('click', function (ev) {
      if (ev.target.closest('[data-logout]')) { try { sessionStorage.removeItem(ADMIN_KEY); } catch (e) {} paint(); return; }
      var st = ev.target.closest('[data-order-status]');
      if (st) {
        var id = st.getAttribute('data-order-id'), status = st.value;
        var done = function () { paintAdmin(); };
        if (REMOTE) rpc('velora_admin_set_status', { p_pass: getPass(), p_id: id, p_status: status }).then(done);
        else { var l = localOrders().map(function (o) { if (o.id === id) o.status = status; return o; }); write(ORDERS_KEY, l); done(); }
        return;
      }
      var del = ev.target.closest('[data-order-del]');
      if (del && confirm('Delete this order?')) {
        var did = del.getAttribute('data-order-del');
        var after = function () { paintAdmin(); };
        if (REMOTE) rpc('velora_admin_delete_order', { p_pass: getPass(), p_id: did }).then(after);
        else { write(ORDERS_KEY, localOrders().filter(function (o) { return o.id !== did; })); after(); }
        return;
      }
      var ps = ev.target.closest('[data-prod-save]');
      if (ps) {
        var pid = ps.getAttribute('data-prod-save'), row = ps.closest('tr');
        var price = Number($('[data-f-price]', row).value), stock = Number($('[data-f-stock]', row).value), active = $('[data-f-active]', row).checked;
        if (REMOTE) {
          rpc('velora_admin_update_product', { p_pass: getPass(), p_id: pid, p_price: price, p_stock: stock, p_active: active }).then(function () {
            loadCatalogue().then(function () { toast('Saved'); paintAdmin(); });
          });
        } else {
          var o = read(PROD_KEY, {}); o[pid] = Object.assign({}, o[pid] || {}, { price: price, stock: stock, active: active }); write(PROD_KEY, o);
          toast('Saved'); paintAdmin();
        }
        return;
      }
      if (ev.target.closest('[data-export]')) {
        fetchAdminOrders().then(function (list) {
          var blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
          var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'bebo-shoes-orders.json'; a.click();
          URL.revokeObjectURL(a.href);
        });
        return;
      }
      if (ev.target.closest('[data-seed-demo]')) {
        if (!REMOTE) {
          var demo = { id: 'VLR-100001', createdAt: new Date().toISOString(), status: 'new', payment: 'Cash on Delivery', customer: { name: 'Sample Customer', phone: '01000000000', gov: 'Cairo', city: 'New Cairo', address: 'Demo address, building 12', notes: '' }, items: [{ id: 'lumen', name: 'Lumen', size: 38, color: 'Bone', qty: 1, price: 3650, image: 'assets/shoes/p05-1.jpg' }], subtotal: 3650, shipping: 0, total: 3650 };
          var list2 = localOrders(); list2.unshift(demo); write(ORDERS_KEY, list2); toast('Sample order added'); paintAdmin();
        } else { toast('Sample orders are only for the offline mode'); }
        return;
      }
    });
    paint();
  }

  function paintAdmin() {
    if (!adminUnlocked()) return;
    fetchAdminOrders().then(function (list) {
      list = list || [];
      var revenue = list.filter(function (o) { return o.status !== 'cancelled'; }).reduce(function (n, o) { return n + o.total; }, 0);
      var set = function (sel, v) { var el = $(sel); if (el) el.textContent = v; };
      set('[data-stat-orders]', list.length);
      set('[data-stat-revenue]', egp(revenue));
      set('[data-stat-new]', list.filter(function (o) { return o.status === 'new'; }).length);
      set('[data-stat-aov]', list.length ? egp(Math.round(revenue / list.length)) : egp(0));

      var ob = $('[data-orders-body]');
      if (ob) {
        ob.innerHTML = list.length ? list.map(function (o) {
          var created = o.created_at || o.createdAt;
          return '<tr><td><strong>' + esc(o.id) + '</strong><div class="muted" style="font-size:.74rem">' + (created ? new Date(created).toLocaleString('en-GB') : '') + '</div></td>' +
            '<td>' + esc(o.customer.name) + '<div class="muted" style="font-size:.74rem">' + esc(o.customer.phone) + '</div></td>' +
            '<td style="max-width:240px">' + esc(o.customer.address) + ', ' + esc(o.customer.city) + ', ' + esc(o.customer.gov) + '</td>' +
            '<td>' + o.items.map(function (i) { return esc(i.name) + ' · ' + esc(i.color) + ' · EU ' + i.size + ' ×' + i.qty; }).join('<br>') + '</td>' +
            '<td><strong>' + egp(o.total) + '</strong><div class="muted" style="font-size:.74rem">COD</div></td>' +
            '<td><select data-order-status data-order-id="' + esc(o.id) + '">' + ['new', 'confirmed', 'shipped', 'delivered', 'cancelled'].map(function (s) { return '<option value="' + s + '"' + (o.status === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></td>' +
            '<td><button class="remove" data-order-del="' + esc(o.id) + '">Delete</button></td></tr>';
        }).join('') : '<tr><td colspan="7" class="muted" style="padding:30px 12px">No orders yet. Orders placed on the storefront appear here.</td></tr>';
      }
      var pb = $('[data-products-body]');
      if (pb) {
        pb.innerHTML = products().map(function (p) {
          return '<tr><td><img src="' + p.images[0] + '" alt=""></td>' +
            '<td><strong>' + esc(p.name) + '</strong><div class="muted" style="font-size:.74rem">' + esc(p.collection) + ' · ' + esc(p.gender) + '</div></td>' +
            '<td><input type="number" data-f-price value="' + p.price + '" step="50" min="0"></td>' +
            '<td><input type="number" data-f-stock value="' + p.stock + '" min="0"></td>' +
            '<td><label class="fopt"><input type="checkbox" data-f-active' + (p.active ? ' checked' : '') + '> Live</label></td>' +
            '<td><button class="btn btn--sm" data-prod-save="' + p.id + '">Save</button></td></tr>';
        }).join('');
      }
    }).catch(function (e) {
      console.warn('admin load failed', e);
      var ob = $('[data-orders-body]');
      if (ob) ob.innerHTML = '<tr><td colspan="7" class="muted" style="padding:30px 12px">Could not load orders. Check the connection and reload.</td></tr>';
    });
  }

  /* ---------- boot ---------- */
  function boot() {
    initHeader();
    observeReveals();
    loadCatalogue().then(function () {
      var page = document.body.getAttribute('data-page');
      if (page === 'home') initHome();
      if (page === 'shop') initShop();
      if (page === 'product') initProduct();
      if (page === 'cart') initCart();
      if (page === 'checkout') initCheckout();
      if (page === 'contact') initContact();
      if (page === 'admin') initAdmin();
      observeReveals();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
