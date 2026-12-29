import { CONFIG } from "./config.js";

function headers() {
  return {
    "Content-Type": "application/json",
    apikey: CONFIG.supabaseAnonKey,
    Authorization: `Bearer ${CONFIG.supabaseAnonKey}`,
  };
}

async function callRpc(fnName, payload = {}) {
  const url = `${CONFIG.supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/${fnName}`;
  const res = await fetch(url, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      if (err && (err.message || err.hint)) {
        message = err.message || err.hint;
      }
    } catch {
      // ignore non-JSON body
    }
    const error = new Error(message);
    error.status = res.status;
    throw error;
  }

  return res.json();
}

export async function fetchStorefrontCatalog() {
  const args = CONFIG.workspaceId ? { p_workspace_id: CONFIG.workspaceId } : {};
  const [categories, products] = await Promise.all([
    callRpc("get_storefront_categories", args),
    callRpc("get_storefront_products", args),
  ]);
  return {
    categories: Array.isArray(categories) ? categories : [],
    products: Array.isArray(products) ? products : [],
  };
}

export async function placeGuestOrder(orderPayload) {
  const rows = await callRpc("place_guest_order", {
    p_customer_name: orderPayload.customerName,
    p_customer_phone: orderPayload.customerPhone,
    p_delivery_address: orderPayload.deliveryAddress,
    p_delivery_zone: orderPayload.deliveryZone,
    p_payment_method: orderPayload.paymentMethod,
    p_payment_trx_id: orderPayload.paymentTrxId || "",
    p_note: orderPayload.note || "",
    p_items: orderPayload.items.map((item) => ({
      product_id: item.productId,
      quantity: item.quantity,
    })),
    p_workspace_id: CONFIG.workspaceId || null,
  });

  return Array.isArray(rows) ? rows[0] : rows;
}

export async function trackGuestOrder(orderCode, phone) {
  const rows = await callRpc("track_guest_order", {
    p_order_code: orderCode,
    p_customer_phone: phone,
  });
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

export async function submitCakeInquiry(payload) {
  const rows = await callRpc("submit_cake_inquiry", {
    p_customer_name: payload.customerName,
    p_customer_phone: payload.customerPhone,
    p_cake_flavor: payload.cakeFlavor,
    p_weight_lb: payload.weightLb,
    p_event_date: payload.eventDate || "",
    p_message_on_cake: payload.messageOnCake || "",
    p_notes: payload.notes || "",
    p_workspace_id: CONFIG.workspaceId || null,
  });
  return Array.isArray(rows) ? rows[0] : rows;
}
