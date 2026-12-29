# Papry's Kitchen — Online Food Storefront

A fast, mobile-first food e-commerce storefront for **Papry's Kitchen** (`Sale • Custom Cakes • Fast Food`), built with **zero sign-in / guest-only checkout** and backed by **Supabase**.

## Features
- **No Sign-In Required:** Browse categories, search, filter, add to cart, and place orders directly as a guest.
- **Categories & Search:** Quick category navigation bar, Shop by Category cards, showcase sections, live search, and sorting.
- **Cart & Guest Checkout:** Persistent `localStorage` cart drawer, delivery zone fees (`Inside Dhaka` / `Outside Dhaka`), **Cash on Delivery**, **bKash**, **Nagad** (with optional TrxID), readable order code (`PK-YY-XXXX`), and one-tap **Send on WhatsApp**.
- **Guest Order Tracking:** Check order status anytime with Order Code + Mobile Number (no login).
- **Custom Cake Request Form:** Guest inquiry form saved to Supabase.
- **Secure Supabase Integration:** Public catalog reads and guest actions run through `SECURITY DEFINER` RPCs — private cost/profit/sales tables stay locked down.

## Setup
1. **Supabase Database (one-time):**
   - Run `supabase/storefront.sql` in your Supabase **SQL Editor**.
   - *(Optional)* Run `supabase/seed.sql` to populate starter categories, products, and opening stock.
2. **Customize Store Info:**
   - Edit `src/config.js` to set your real hotline, WhatsApp number (`8801XXXXXXXXX`), email, and delivery fees.
3. **Run Locally:**
   ```bash
   python -m http.server 4173
   ```
   Then open `http://localhost:4173` in your browser.
4. **Deploy Live:**
   - Static HTML/CSS/JS — enable **GitHub Pages** (branch `main`, root `/`) or deploy directly to Netlify / Vercel / Cloudflare Pages.
