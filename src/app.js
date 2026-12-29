import { CONFIG } from "./config.js";
import { DEMO_CATEGORIES, DEMO_PRODUCTS, fallbackImageForCategory } from "./demoData.js";
import {
  fetchStorefrontCatalog,
  placeGuestOrder,
  trackGuestOrder,
  submitCakeInquiry,
} from "./supabaseClient.js";

const CART_STORAGE_KEY = "paprys_kitchen_guest_cart_v1";
const ORDERS_STORAGE_KEY = "paprys_kitchen_guest_orders_v1";

const state = {
  categories: [],
  products: [],
  activeCategoryId: "ALL",
  searchQuery: "",
  sortBy: "featured",
  cart: loadCart(),
  isLiveSupabase: false,
  selectedZoneId: CONFIG.deliveryZones[0].id,
  selectedPaymentId: CONFIG.paymentMethods[0].id,
};

// Format integer paisa to ৳ BDT string
function formatMoney(paisa) {
  const amount = Math.round((Number(paisa) || 0) / 100);
  return `${CONFIG.currencySymbol}${amount.toLocaleString("en-US")}`;
}

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function loadCart() {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCart() {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(state.cart));
  } catch {
    // ignore storage quota errors
  }
}

function saveLocalOrderRecord(order) {
  try {
    const existing = JSON.parse(localStorage.getItem(ORDERS_STORAGE_KEY) || "[]");
    existing.unshift(order);
    localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(existing.slice(0, 20)));
  } catch {
    // ignore
  }
}

function findLocalOrder(orderCode, phone) {
  try {
    const existing = JSON.parse(localStorage.getItem(ORDERS_STORAGE_KEY) || "[]");
    const normCode = orderCode.trim().toUpperCase();
    const normPhone = phone.replace(/\D/g, "").slice(-10);
    return (
      existing.find(
        (o) =>
          o.order_code.toUpperCase() === normCode &&
          o.customer_phone.replace(/\D/g, "").slice(-10) === normPhone
      ) || null
    );
  } catch {
    return null;
  }
}

function getCartQty(productId) {
  const item = state.cart.find((c) => c.productId === productId);
  return item ? item.quantity : 0;
}

function getCartCount() {
  return state.cart.reduce((sum, item) => sum + item.quantity, 0);
}

function getCartSubtotalPaisa() {
  return state.cart.reduce((sum, item) => sum + item.unitPricePaisa * item.quantity, 0);
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toast.hidden = true;
  }, 2600);
}

function productImage(product) {
  return product.remote_image_url || fallbackImageForCategory(product.category_name);
}

function categoryImage(category) {
  if (category.image) return category.image;
  const matched = state.products.find((p) => p.category_id === category.id && p.remote_image_url);
  return matched ? matched.remote_image_url : fallbackImageForCategory(category.name);
}

function stockInfo(product) {
  const qty = Number(product.stock_qty ?? 0);
  if (qty <= 0) return { label: "Out of stock", cls: "out", available: false };
  if (qty <= Number(product.low_stock_threshold ?? 5)) {
    return { label: `Only ${qty} left`, cls: "low", available: true };
  }
  return { label: "In stock", cls: "in", available: true };
}

// Cart actions
function addToCart(productId, delta = 1) {
  const product = state.products.find((p) => p.id === productId);
  if (!product) return;

  const existing = state.cart.find((c) => c.productId === productId);
  const stockQty = Number(product.stock_qty ?? 99);

  if (existing) {
    const nextQty = existing.quantity + delta;
    if (nextQty <= 0) {
      state.cart = state.cart.filter((c) => c.productId !== productId);
    } else if (nextQty > stockQty && state.isLiveSupabase && stockQty > 0) {
      showToast(`Only ${stockQty} available right now.`);
      return;
    } else {
      existing.quantity = nextQty;
    }
  } else if (delta > 0) {
    state.cart.push({
      productId: product.id,
      name: product.name,
      unitLabel: product.unit_label || "pcs",
      unitPricePaisa: Number(product.selling_price_paisa),
      image: productImage(product),
      quantity: delta,
    });
    showToast(`Added "${product.name}" to cart`);
  }

  saveCart();
  updateCartUI();
  renderCatalog();
}

function removeFromCart(productId) {
  state.cart = state.cart.filter((c) => c.productId !== productId);
  saveCart();
  updateCartUI();
  renderCatalog();
}

function clearCart() {
  state.cart = [];
  saveCart();
  updateCartUI();
  renderCatalog();
}

// Filtering & Sorting
function getFilteredProducts() {
  const q = state.searchQuery.trim().toLowerCase();
  let list = state.products.filter((p) => {
    const matchCat = state.activeCategoryId === "ALL" || p.category_id === state.activeCategoryId;
    const matchSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      (p.notes || "").toLowerCase().includes(q) ||
      (p.category_name || "").toLowerCase().includes(q);
    return matchCat && matchSearch;
  });

  if (state.sortBy === "price_asc") {
    list = [...list].sort((a, b) => a.selling_price_paisa - b.selling_price_paisa);
  } else if (state.sortBy === "price_desc") {
    list = [...list].sort((a, b) => b.selling_price_paisa - a.selling_price_paisa);
  } else if (state.sortBy === "name_asc") {
    list = [...list].sort((a, b) => a.name.localeCompare(b.name));
  } else {
    list = [...list].sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0));
  }

  return list;
}

// Rendering
function renderCategoryNavAndStrip() {
  const navBar = document.getElementById("categoryNavBar");
  const grid = document.getElementById("categoryGrid");
  const pills = document.getElementById("filterPills");

  const allCats = [{ id: "ALL", name: "All Items" }, ...state.categories];

  navBar.innerHTML = allCats
    .map(
      (cat) => `
      <button type="button" class="nav-cat-link ${state.activeCategoryId === cat.id ? "active" : ""}"
        data-cat-id="${escapeHtml(cat.id)}">
        ${escapeHtml(cat.name)}
      </button>
    `
    )
    .join("");

  pills.innerHTML = allCats
    .map(
      (cat) => `
      <button type="button" role="tab" aria-selected="${state.activeCategoryId === cat.id}"
        class="pill-btn ${state.activeCategoryId === cat.id ? "active" : ""}"
        data-cat-id="${escapeHtml(cat.id)}">
        ${escapeHtml(cat.name)}
      </button>
    `
    )
    .join("");

  grid.innerHTML = state.categories
    .map((cat) => {
      const count = state.products.filter((p) => p.category_id === cat.id).length;
      return `
        <button type="button" class="category-card ${state.activeCategoryId === cat.id ? "active" : ""}"
          data-cat-id="${escapeHtml(cat.id)}">
          <img src="${escapeHtml(categoryImage(cat))}" alt="${escapeHtml(cat.name)}" class="category-card-img" loading="lazy" />
          <div class="category-card-body">
            <span class="category-card-title">${escapeHtml(cat.name)}</span>
            <span class="category-count">${count}</span>
          </div>
        </button>
      `;
    })
    .join("");

  document.querySelectorAll("[data-cat-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeCategoryId = btn.dataset.catId;
      renderCategoryNavAndStrip();
      renderCatalog();
      if (btn.closest("#categoryGrid") || btn.closest("#categoryNavBar")) {
        document.getElementById("catalogSection").scrollIntoView({ behavior: "smooth" });
      }
    });
  });
}

function renderProductCard(product) {
  const stock = stockInfo(product);
  const qtyInCart = getCartQty(product.id);
  const img = productImage(product);

  const controlHtml =
    qtyInCart > 0
      ? `
        <div class="qty-stepper" data-stop-card="true">
          <button type="button" data-action="dec" data-id="${escapeHtml(product.id)}" aria-label="Decrease quantity">−</button>
          <span>${qtyInCart}</span>
          <button type="button" data-action="inc" data-id="${escapeHtml(product.id)}" aria-label="Increase quantity">+</button>
        </div>
      `
      : `
        <button type="button" class="btn-add" data-action="add" data-id="${escapeHtml(product.id)}" ${
          stock.available ? "" : "disabled"
        }>
          ${stock.available ? "+ Add" : "Sold Out"}
        </button>
      `;

  return `
    <article class="product-card" data-product-id="${escapeHtml(product.id)}">
      <div class="product-media" data-action="detail" data-id="${escapeHtml(product.id)}">
        <img src="${escapeHtml(img)}" alt="${escapeHtml(product.name)}" loading="lazy" />
        ${product.badge ? `<span class="product-badge">${escapeHtml(product.badge)}</span>` : ""}
        <span class="stock-chip ${stock.cls}">${escapeHtml(stock.label)}</span>
      </div>
      <div class="product-body">
        <span class="product-cat">${escapeHtml(product.category_name || "Specials")}</span>
        <h3 class="product-title" data-action="detail" data-id="${escapeHtml(product.id)}">${escapeHtml(product.name)}</h3>
        <span class="product-unit">${escapeHtml(product.unit_label || "pcs")}</span>
        <div class="product-footer">
          <span class="product-price">${formatMoney(product.selling_price_paisa)}</span>
          ${controlHtml}
        </div>
      </div>
    </article>
  `;
}

function renderCatalog() {
  const heading = document.getElementById("catalogHeading");
  const sub = document.getElementById("catalogSub");
  const grid = document.getElementById("filteredProductGrid");
  const showcases = document.getElementById("categoryShowcases");
  const emptyState = document.getElementById("emptyState");

  const filtered = getFilteredProducts();
  const isDefaultView =
    state.activeCategoryId === "ALL" && !state.searchQuery.trim() && state.sortBy === "featured";

  if (filtered.length === 0) {
    grid.hidden = true;
    showcases.innerHTML = "";
    emptyState.hidden = false;
    heading.textContent = "Search Results";
    sub.textContent = "0 items found";
    return;
  }

  emptyState.hidden = true;

  if (isDefaultView) {
    heading.textContent = "Menu & Categories";
    sub.textContent = "Freshly prepared favorites organized by category";
    grid.hidden = true;

    showcases.innerHTML = state.categories
      .map((cat) => {
        const items = state.products.filter((p) => p.category_id === cat.id);
        if (!items.length) return "";
        return `
          <div class="showcase-block">
            <div class="showcase-header">
              <h3>${escapeHtml(cat.name)}</h3>
              <button type="button" class="link-btn" data-showcase-cat="${escapeHtml(cat.id)}">
                View All (${items.length})
              </button>
            </div>
            <div class="product-grid">
              ${items.slice(0, 4).map(renderProductCard).join("")}
            </div>
          </div>
        `;
      })
      .join("");

    showcases.querySelectorAll("[data-showcase-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeCategoryId = btn.dataset.showcaseCat;
        renderCategoryNavAndStrip();
        renderCatalog();
        document.getElementById("catalogSection").scrollIntoView({ behavior: "smooth" });
      });
    });
  } else {
    const activeCat = state.categories.find((c) => c.id === state.activeCategoryId);
    if (state.searchQuery.trim()) {
      heading.textContent = `Results for "${state.searchQuery.trim()}"`;
    } else if (activeCat) {
      heading.textContent = activeCat.name;
    } else {
      heading.textContent = "All Items";
    }
    sub.textContent = `${filtered.length} item${filtered.length === 1 ? "" : "s"} available`;

    showcases.innerHTML = "";
    grid.hidden = false;
    grid.innerHTML = filtered.map(renderProductCard).join("");
  }

  bindProductActions();
}

function bindProductActions() {
  document.querySelectorAll("[data-action]").forEach((el) => {
    el.onclick = (e) => {
      e.stopPropagation();
      const action = el.dataset.action;
      const id = el.dataset.id;
      if (action === "add" || action === "inc") addToCart(id, 1);
      else if (action === "dec") addToCart(id, -1);
      else if (action === "detail") openProductModal(id);
    };
  });
}

// Product Detail Modal
function openProductModal(productId) {
  const product = state.products.find((p) => p.id === productId);
  if (!product) return;
  const stock = stockInfo(product);
  const content = document.getElementById("productModalContent");

  content.innerHTML = `
    <img src="${escapeHtml(productImage(product))}" alt="${escapeHtml(product.name)}" class="pm-image" />
    <div class="pm-details">
      <span class="product-cat">${escapeHtml(product.category_name || "Specials")}</span>
      <h2 id="pmTitle">${escapeHtml(product.name)}</h2>
      <div class="pm-price">${formatMoney(product.selling_price_paisa)}</div>
      <div>
        <span class="stock-chip ${stock.cls}" style="position:static">${escapeHtml(stock.label)}</span>
        <span class="product-unit" style="margin-left:8px">${escapeHtml(product.unit_label || "pcs")}</span>
      </div>
      <p class="pm-notes">${escapeHtml(product.notes || "Freshly handmade at Papry's Kitchen with quality ingredients.")}</p>
      <div class="pm-actions">
        <button type="button" class="btn-primary" id="pmAddBtn" ${stock.available ? "" : "disabled"}>
          Add to Cart
        </button>
        <button type="button" class="btn-secondary" id="pmBuyNowBtn" ${stock.available ? "" : "disabled"}>
          Order Now
        </button>
      </div>
    </div>
  `;

  document.getElementById("pmAddBtn").addEventListener("click", () => {
    addToCart(product.id, 1);
    closeModal("productModalBackdrop");
  });

  document.getElementById("pmBuyNowBtn").addEventListener("click", () => {
    if (getCartQty(product.id) === 0) addToCart(product.id, 1);
    closeModal("productModalBackdrop");
    openCheckoutModal();
  });

  openModal("productModalBackdrop");
}

// Cart UI
function updateCartUI() {
  const count = getCartCount();
  const subtotal = getCartSubtotalPaisa();
  document.getElementById("cartCountBadge").textContent = count;
  document.getElementById("cartDrawerSub").textContent = `${count} item${count === 1 ? "" : "s"}`;
  document.getElementById("cartSubtotalText").textContent = formatMoney(subtotal);
  document.getElementById("proceedCheckoutBtn").disabled = count === 0;

  const container = document.getElementById("cartItemsContainer");
  if (count === 0) {
    container.innerHTML = `
      <div class="cart-empty">
        <p style="font-size:2rem;margin:0 0 8px">🧺</p>
        <h3>Your cart is empty</h3>
        <p>Add some momos, cakes, or crispy snacks to get started.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = state.cart
    .map(
      (item) => `
      <div class="cart-item">
        <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.name)}" />
        <div class="cart-item-info">
          <div class="cart-item-name">${escapeHtml(item.name)}</div>
          <div class="cart-item-meta">${escapeHtml(item.unitLabel)} • ${formatMoney(item.unitPricePaisa)}</div>
          <div class="cart-item-actions">
            <div class="qty-stepper">
              <button type="button" data-cart-dec="${escapeHtml(item.productId)}" aria-label="Decrease">−</button>
              <span>${item.quantity}</span>
              <button type="button" data-cart-inc="${escapeHtml(item.productId)}" aria-label="Increase">+</button>
            </div>
            <strong>${formatMoney(item.unitPricePaisa * item.quantity)}</strong>
            <button type="button" class="cart-remove" data-cart-rem="${escapeHtml(item.productId)}">Remove</button>
          </div>
        </div>
      </div>
    `
    )
    .join("");

  container.querySelectorAll("[data-cart-dec]").forEach((btn) =>
    btn.addEventListener("click", () => addToCart(btn.dataset.cartDec, -1))
  );
  container.querySelectorAll("[data-cart-inc]").forEach((btn) =>
    btn.addEventListener("click", () => addToCart(btn.dataset.cartInc, 1))
  );
  container.querySelectorAll("[data-cart-rem]").forEach((btn) =>
    btn.addEventListener("click", () => removeFromCart(btn.dataset.cartRem))
  );
}

// Drawer / Modal helpers
function openCart() {
  document.getElementById("cartOverlay").hidden = false;
  const drawer = document.getElementById("cartDrawer");
  drawer.classList.add("open");
  drawer.setAttribute("aria-hidden", "false");
}

function closeCart() {
  document.getElementById("cartOverlay").hidden = true;
  const drawer = document.getElementById("cartDrawer");
  drawer.classList.remove("open");
  drawer.setAttribute("aria-hidden", "true");
}

function openModal(id) {
  document.getElementById(id).hidden = false;
}

function closeModal(id) {
  document.getElementById(id).hidden = true;
}

// Checkout
function renderCheckoutOptions() {
  const zoneBox = document.getElementById("deliveryZoneOptions");
  zoneBox.innerHTML = CONFIG.deliveryZones
    .map(
      (z) => `
      <label class="radio-card ${state.selectedZoneId === z.id ? "selected" : ""}">
        <span class="radio-card-label">
          <input type="radio" name="deliveryZone" value="${escapeHtml(z.id)}" ${
            state.selectedZoneId === z.id ? "checked" : ""
          } />
          ${escapeHtml(z.label)}
          <span class="radio-card-hint" style="margin-left:8px">${escapeHtml(z.eta)}</span>
        </span>
        <strong>${formatMoney(z.feePaisa)}</strong>
      </label>
    `
    )
    .join("");

  zoneBox.querySelectorAll("input[name='deliveryZone']").forEach((input) => {
    input.addEventListener("change", () => {
      state.selectedZoneId = input.value;
      renderCheckoutOptions();
      renderCheckoutSummary();
    });
  });

  const payBox = document.getElementById("paymentMethodOptions");
  payBox.innerHTML = CONFIG.paymentMethods
    .map(
      (p) => `
      <label class="radio-card ${state.selectedPaymentId === p.id ? "selected" : ""}">
        <span class="radio-card-label">
          <input type="radio" name="paymentMethod" value="${escapeHtml(p.id)}" ${
            state.selectedPaymentId === p.id ? "checked" : ""
          } />
          ${escapeHtml(p.label)}
        </span>
        <span class="radio-card-hint">${escapeHtml(p.hint)}</span>
      </label>
    `
    )
    .join("");

  payBox.querySelectorAll("input[name='paymentMethod']").forEach((input) => {
    input.addEventListener("change", () => {
      state.selectedPaymentId = input.value;
      document.getElementById("trxIdGroup").hidden = state.selectedPaymentId === "COD";
      renderCheckoutOptions();
    });
  });
}

function renderCheckoutSummary() {
  const subtotal = getCartSubtotalPaisa();
  const zone =
    CONFIG.deliveryZones.find((z) => z.id === state.selectedZoneId) || CONFIG.deliveryZones[0];
  const total = subtotal + zone.feePaisa;

  document.getElementById("coItemsList").innerHTML = state.cart
    .map(
      (item) => `
      <div class="co-item-row">
        <span>${item.quantity}× ${escapeHtml(item.name)}</span>
        <strong>${formatMoney(item.unitPricePaisa * item.quantity)}</strong>
      </div>
    `
    )
    .join("");

  document.getElementById("coSubtotal").textContent = formatMoney(subtotal);
  document.getElementById("coDeliveryFee").textContent = formatMoney(zone.feePaisa);
  document.getElementById("coTotal").textContent = formatMoney(total);
}

function openCheckoutModal() {
  if (state.cart.length === 0) return;
  closeCart();
  document.getElementById("checkoutForm").hidden = false;
  document.getElementById("orderSuccessView").hidden = true;
  document.getElementById("checkoutError").textContent = "";
  renderCheckoutOptions();
  renderCheckoutSummary();
  openModal("checkoutModalBackdrop");
}

function buildWhatsAppOrderUrl(order, customerName, customerPhone, address) {
  const lines = [
    `Hello ${CONFIG.brandName}! I placed an order.`,
    `Order Code: ${order.order_code}`,
    `Name: ${customerName}`,
    `Phone: ${customerPhone}`,
    `Address: ${address}`,
    `Total: ${formatMoney(order.total_paisa)}`,
  ];
  return `https://wa.me/${CONFIG.whatsappNumber}?text=${encodeURIComponent(lines.join("\n"))}`;
}

async function handleCheckoutSubmit(event) {
  event.preventDefault();
  const errorEl = document.getElementById("checkoutError");
  const submitBtn = document.getElementById("placeOrderBtn");
  errorEl.textContent = "";

  const customerName = document.getElementById("coName").value.trim();
  const customerPhone = document.getElementById("coPhone").value.trim();
  const deliveryAddress = document.getElementById("coAddress").value.trim();
  const paymentTrxId = document.getElementById("coTrxId").value.trim();
  const note = document.getElementById("coNote").value.trim();

  if (customerName.length < 2) {
    errorEl.textContent = "Please enter your full name.";
    return;
  }
  if (customerPhone.replace(/\D/g, "").length < 10) {
    errorEl.textContent = "Please enter a valid mobile number.";
    return;
  }
  if (deliveryAddress.length < 5) {
    errorEl.textContent = "Please enter your full delivery address.";
    return;
  }

  const zone =
    CONFIG.deliveryZones.find((z) => z.id === state.selectedZoneId) || CONFIG.deliveryZones[0];
  const subtotalPaisa = getCartSubtotalPaisa();
  const totalPaisa = subtotalPaisa + zone.feePaisa;
  const itemsSnapshot = state.cart.map((item) => ({
    name: item.name,
    unit: item.unitLabel,
    quantity: item.quantity,
    unit_price_paisa: item.unitPricePaisa,
    line_total_paisa: item.unitPricePaisa * item.quantity,
  }));

  submitBtn.disabled = true;
  submitBtn.textContent = "Placing Order...";

  try {
    let confirmedOrder;
    if (state.isLiveSupabase) {
      confirmedOrder = await placeGuestOrder({
        customerName,
        customerPhone,
        deliveryAddress,
        deliveryZone: state.selectedZoneId,
        paymentMethod: state.selectedPaymentId,
        paymentTrxId,
        note,
        items: state.cart,
      });
    } else {
      const rand = Math.floor(1000 + Math.random() * 9000);
      confirmedOrder = {
        order_code: `PK-26-${rand}`,
        subtotal_paisa: subtotalPaisa,
        delivery_fee_paisa: zone.feePaisa,
        total_paisa: totalPaisa,
        status: "PENDING",
        created_at: new Date().toISOString(),
      };
    }

    saveLocalOrderRecord({
      ...confirmedOrder,
      customer_name: customerName,
      customer_phone: customerPhone,
      delivery_zone: state.selectedZoneId,
      payment_method: state.selectedPaymentId,
      items: itemsSnapshot,
    });

    const waUrl = buildWhatsAppOrderUrl(confirmedOrder, customerName, customerPhone, deliveryAddress);
    const successEl = document.getElementById("orderSuccessView");
    successEl.innerHTML = `
      <div class="success-badge">✓</div>
      <h2>Order Placed Successfully!</h2>
      <p style="color:var(--espresso-600);margin:6px 0">Save your order code to track delivery anytime (no login needed):</p>
      <div class="order-code-box">${escapeHtml(confirmedOrder.order_code)}</div>
      <p style="margin:6px 0">
        Total Payable: <strong>${formatMoney(confirmedOrder.total_paisa)}</strong>
        (${escapeHtml(state.selectedPaymentId)})
      </p>
      ${
        state.isLiveSupabase
          ? ""
          : `<p style="font-size:0.82rem;color:var(--espresso-400)">Preview mode order saved in your browser. Run <code>supabase/storefront.sql</code> in Supabase to sync live orders.</p>`
      }
      <div class="success-actions">
        <a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="btn-primary">
          Send on WhatsApp
        </a>
        <button type="button" class="btn-secondary" id="doneSuccessBtn">Continue Shopping</button>
      </div>
    `;

    document.getElementById("checkoutForm").hidden = true;
    successEl.hidden = false;
    clearCart();

    document.getElementById("doneSuccessBtn").addEventListener("click", () => {
      closeModal("checkoutModalBackdrop");
    });
  } catch (err) {
    errorEl.textContent = err.message || "Could not place order. Please try again.";
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Confirm Order";
  }
}

// Track Order
async function handleTrackSubmit(event) {
  event.preventDefault();
  const code = document.getElementById("trackCode").value.trim();
  const phone = document.getElementById("trackPhone").value.trim();
  const resultBox = document.getElementById("trackResult");

  resultBox.innerHTML = `<p style="color:var(--espresso-600)">Checking order status...</p>`;

  try {
    let order = null;
    if (state.isLiveSupabase) {
      order = await trackGuestOrder(code, phone);
    }
    if (!order) {
      order = findLocalOrder(code, phone);
    }

    if (!order) {
      resultBox.innerHTML = `<p class="form-error">No order found for that code and phone number.</p>`;
      return;
    }

    const itemsHtml = Array.isArray(order.items)
      ? order.items
          .map(
            (i) => `
          <div class="co-item-row">
            <span>${i.quantity}× ${escapeHtml(i.name)}</span>
            <strong>${formatMoney(i.line_total_paisa)}</strong>
          </div>`
          )
          .join("")
      : "";

    resultBox.innerHTML = `
      <div class="track-card">
        <div class="summary-row" style="margin-bottom:10px">
          <strong>${escapeHtml(order.order_code)}</strong>
          <span class="status-pill">${escapeHtml(order.status)}</span>
        </div>
        <p style="margin:0 0 10px;font-size:0.86rem;color:var(--espresso-600)">
          Customer: ${escapeHtml(order.customer_name)} • ${escapeHtml(order.payment_method)}
        </p>
        ${itemsHtml}
        <div class="summary-row total-row">
          <span>Total</span>
          <strong>${formatMoney(order.total_paisa)}</strong>
        </div>
      </div>
    `;
  } catch (err) {
    resultBox.innerHTML = `<p class="form-error">${escapeHtml(err.message || "Unable to check status.")}</p>`;
  }
}

// Custom Cake Inquiry
async function handleCakeInquiry(event) {
  event.preventDefault();
  const feedback = document.getElementById("cakeFeedback");
  const btn = document.getElementById("cakeSubmitBtn");
  feedback.classList.remove("error");
  feedback.textContent = "";

  const payload = {
    customerName: document.getElementById("cakeName").value.trim(),
    customerPhone: document.getElementById("cakePhone").value.trim(),
    cakeFlavor: document.getElementById("cakeFlavor").value.trim(),
    weightLb: document.getElementById("cakeWeight").value,
    eventDate: document.getElementById("cakeDate").value,
    messageOnCake: document.getElementById("cakeMessage").value.trim(),
    notes: document.getElementById("cakeNotes").value.trim(),
  };

  if (payload.customerName.length < 2 || payload.customerPhone.replace(/\D/g, "").length < 10 || !payload.cakeFlavor) {
    feedback.classList.add("error");
    feedback.textContent = "Please fill in your name, mobile number, and cake flavor.";
    return;
  }

  btn.disabled = true;
  btn.textContent = "Sending...";

  try {
    if (state.isLiveSupabase) {
      await submitCakeInquiry(payload);
    }
    feedback.textContent =
      "Request received! We'll call or WhatsApp you shortly to confirm your custom cake.";
    event.target.reset();
    showToast("Custom cake request sent!");
  } catch (err) {
    feedback.classList.add("error");
    feedback.textContent = err.message || "Could not send request. Please try again.";
  } finally {
    btn.disabled = false;
    btn.textContent = "Send Cake Request";
  }
}

// Load Catalog (Supabase first, graceful demo preview fallback)
async function loadCatalog() {
  const modeBanner = document.getElementById("modeBanner");
  const modeBannerText = document.getElementById("modeBannerText");

  try {
    const { categories, products } = await fetchStorefrontCatalog();
    if (products.length > 0) {
      state.isLiveSupabase = true;
      state.products = products.map((p) => ({
        ...p,
        category_name:
          p.category_name || categories.find((c) => c.id === p.category_id)?.name || "Specials",
      }));
      state.categories =
        categories.length > 0
          ? categories
          : [...new Set(products.map((p) => p.category_id || "cat-special"))].map((id) => ({
              id,
              name: state.products.find((p) => p.category_id === id)?.category_name || "Specials",
            }));
      modeBanner.hidden = true;
    } else {
      throw new Error("Empty live catalog");
    }
  } catch {
    state.isLiveSupabase = false;
    state.categories = DEMO_CATEGORIES;
    state.products = DEMO_PRODUCTS;
    modeBannerText.textContent =
      "Preview catalog active — run supabase/storefront.sql in your Supabase SQL Editor to load your live Papry's Kitchen inventory & orders.";
    modeBanner.hidden = false;
  }

  renderCategoryNavAndStrip();
  renderCatalog();
  updateCartUI();
}

function init() {
  document.getElementById("currentYear").textContent = String(new Date().getFullYear());
  document.getElementById("announcementText").textContent = CONFIG.announcement;
  document.getElementById("announcementPhone").querySelector("span").textContent =
    CONFIG.hotlineDisplay;
  document.getElementById("announcementPhone").href = `tel:+${CONFIG.whatsappNumber}`;
  document.getElementById("footerPhoneLink").textContent = CONFIG.hotlineDisplay;
  document.getElementById("footerPhoneLink").href = `tel:+${CONFIG.whatsappNumber}`;
  document.getElementById("footerEmailLink").textContent = CONFIG.email;
  document.getElementById("footerEmailLink").href = `mailto:${CONFIG.email}`;

  // Search
  const searchInput = document.getElementById("searchInput");
  const clearBtn = document.getElementById("searchClearBtn");
  searchInput.addEventListener("input", () => {
    state.searchQuery = searchInput.value;
    clearBtn.hidden = !state.searchQuery;
    renderCatalog();
  });
  clearBtn.addEventListener("click", () => {
    searchInput.value = "";
    state.searchQuery = "";
    clearBtn.hidden = true;
    renderCatalog();
    searchInput.focus();
  });
  document.getElementById("searchForm").addEventListener("submit", (e) => {
    e.preventDefault();
    document.getElementById("catalogSection").scrollIntoView({ behavior: "smooth" });
  });

  // Sort & reset
  document.getElementById("sortSelect").addEventListener("change", (e) => {
    state.sortBy = e.target.value;
    renderCatalog();
  });
  document.getElementById("viewAllCategoriesBtn").addEventListener("click", () => {
    state.activeCategoryId = "ALL";
    state.searchQuery = "";
    searchInput.value = "";
    clearBtn.hidden = true;
    renderCategoryNavAndStrip();
    renderCatalog();
    document.getElementById("catalogSection").scrollIntoView({ behavior: "smooth" });
  });
  document.getElementById("resetFiltersBtn").addEventListener("click", () => {
    state.activeCategoryId = "ALL";
    state.searchQuery = "";
    state.sortBy = "featured";
    searchInput.value = "";
    clearBtn.hidden = true;
    document.getElementById("sortSelect").value = "featured";
    renderCategoryNavAndStrip();
    renderCatalog();
  });

  // Drawer & Modal triggers
  document.getElementById("openCartBtn").addEventListener("click", openCart);
  document.getElementById("footerCartBtn").addEventListener("click", openCart);
  document.getElementById("closeCartBtn").addEventListener("click", closeCart);
  document.getElementById("cartOverlay").addEventListener("click", closeCart);
  document.getElementById("proceedCheckoutBtn").addEventListener("click", openCheckoutModal);

  document.getElementById("openTrackBtn").addEventListener("click", () => openModal("trackModalBackdrop"));
  document.getElementById("footerTrackBtn").addEventListener("click", () => openModal("trackModalBackdrop"));
  document.getElementById("closeTrackBtn").addEventListener("click", () => closeModal("trackModalBackdrop"));
  document.getElementById("closeProductModalBtn").addEventListener("click", () => closeModal("productModalBackdrop"));
  document.getElementById("closeCheckoutBtn").addEventListener("click", () => closeModal("checkoutModalBackdrop"));
  document.getElementById("modeBannerDismiss").addEventListener("click", () => {
    document.getElementById("modeBanner").hidden = true;
  });

  // Close modals on backdrop click or Escape
  ["productModalBackdrop", "checkoutModalBackdrop", "trackModalBackdrop"].forEach((id) => {
    document.getElementById(id).addEventListener("click", (e) => {
      if (e.target.id === id) closeModal(id);
    });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeCart();
      closeModal("productModalBackdrop");
      closeModal("checkoutModalBackdrop");
      closeModal("trackModalBackdrop");
    }
  });

  // Forms
  document.getElementById("checkoutForm").addEventListener("submit", handleCheckoutSubmit);
  document.getElementById("trackForm").addEventListener("submit", handleTrackSubmit);
  document.getElementById("cakeInquiryForm").addEventListener("submit", handleCakeInquiry);

  loadCatalog();
}

init();
