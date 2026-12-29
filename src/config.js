// Papry's Kitchen — Storefront Configuration
// Update contact info, delivery fees, and workspace ID here anytime.

export const CONFIG = {
  brandName: "Papry's Kitchen",
  tagline: "Sale • Custom Cakes • Fast Food",
  hotlineDisplay: "+880 1XXX-XXXXXX",
  whatsappNumber: "8801XXXXXXXXX", // digits only with country code
  email: "hello@papryskitchen.com",
  location: "Dhaka, Bangladesh",
  currencySymbol: "৳",

  // Supabase connection (anon key is safe for public clients when RLS + RPCs are enforced)
  supabaseUrl: "https://bomvfcqpsydmfoytvalx.supabase.co",
  supabaseAnonKey:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJvbXZmY3Fwc3lkbWZveXR2YWx4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg1NjIyODksImV4cCI6MjExNDEzODI4OX0.WBh4K2cGFDTGUJfHdWYOJW-lFyOYzguMhJEnK9hpdRw",

  // Optional: set a specific workspace UUID if you have multiple workspaces in Supabase
  workspaceId: null,

  // Delivery charges in paisa (100 paisa = 1 BDT)
  deliveryZones: [
    { id: "INSIDE_DHAKA", label: "Inside Dhaka", feePaisa: 6000, eta: "Same day / 2–4 hrs" },
    { id: "OUTSIDE_DHAKA", label: "Outside Dhaka", feePaisa: 12000, eta: "24–48 hrs" },
  ],

  paymentMethods: [
    { id: "COD", label: "Cash on Delivery", hint: "Pay in cash when your food arrives." },
    { id: "BKASH", label: "bKash", hint: "Send money & add your TrxID (optional)." },
    { id: "NAGAD", label: "Nagad", hint: "Send money & add your TrxID (optional)." },
  ],

  announcement:
    "Freshly made to order • No account needed — just browse, add to cart & order in seconds!",
};
