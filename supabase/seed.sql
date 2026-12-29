-- Papry's Kitchen — Optional Sample Catalog Seed
-- Run this in Supabase Dashboard -> SQL Editor AFTER storefront.sql
-- if you want starter categories, products, and opening stock right away.
-- Safe to run multiple times (uses fixed UUIDs + ON CONFLICT DO NOTHING).

insert into public.workspaces (id, name, currency_code, join_code)
values ('11111111-1111-4111-8111-111111111111', 'Papry''s Kitchen', 'BDT', 'PAPRYS')
on conflict (id) do nothing;

insert into public.categories (id, workspace_id, name, sort_order) values
  ('22222222-2222-4222-8222-000000000001', '11111111-1111-4111-8111-111111111111', 'Momos & Dumplings', 1),
  ('22222222-2222-4222-8222-000000000002', '11111111-1111-4111-8111-111111111111', 'Custom Cakes', 2),
  ('22222222-2222-4222-8222-000000000003', '11111111-1111-4111-8111-111111111111', 'Fast Food', 3),
  ('22222222-2222-4222-8222-000000000004', '11111111-1111-4111-8111-111111111111', 'Desserts & Pastries', 4),
  ('22222222-2222-4222-8222-000000000005', '11111111-1111-4111-8111-111111111111', 'Snacks & Fries', 5),
  ('22222222-2222-4222-8222-000000000006', '11111111-1111-4111-8111-111111111111', 'Party Combos', 6)
on conflict (id) do nothing;

-- Prices are stored in paisa (100 paisa = ৳1)
insert into public.products (
  id, workspace_id, category_id, name, notes, unit_label,
  processing_cost_paisa, selling_price_paisa, low_stock_threshold, is_active, is_archived
) values
  ('33333333-3333-4333-8333-000000000101', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-000000000001',
   'Signature Steamed Chicken Momos', 'Juicy minced chicken folded in thin handmade wrappers with roasted chili-garlic chutney.', '8 pcs box',
   14000, 26000, 5, true, false),
  ('33333333-3333-4333-8333-000000000102', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-000000000001',
   'Spicy Chili Oil Chicken Momos', 'Handmade steamed momos tossed in aromatic sesame and fiery homemade chili oil.', '8 pcs box',
   16500, 31000, 5, true, false),
  ('33333333-3333-4333-8333-000000000103', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-000000000002',
   'Belgian Chocolate Fudge Cake', 'Rich moist dark cocoa sponge layered with silky chocolate ganache drip and gold sprinkles.', '1 lb',
   65000, 115000, 3, true, false),
  ('33333333-3333-4333-8333-000000000104', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-000000000003',
   'Crispy Chicken Wings & Dip', 'Golden double-crunch spiced wings fried fresh to order with garlic herb sauce.', '6 pcs',
   18000, 32000, 5, true, false),
  ('33333333-3333-4333-8333-000000000105', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-000000000004',
   'Assorted Cupcake & Brownie Platter', 'Freshly baked vanilla berry cupcakes, walnut fudge brownies, and red velvet slices.', '9 pcs box',
   49000, 89000, 3, true, false),
  ('33333333-3333-4333-8333-000000000106', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-000000000005',
   'Crispy Tea-Time Snack Tray', 'Flaky chicken samosas, golden spring rolls, and savory puffs with chutneys.', '10 pcs tray',
   19000, 36000, 5, true, false),
  ('33333333-3333-4333-8333-000000000107', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-000000000006',
   'Papry''s Grand Sharing Box', '3 mini burgers, seasoned fries, 5 steamed momos, chicken strips, and 3 signature dips.', 'Serves 3-4',
   76000, 129000, 3, true, false)
on conflict (id) do nothing;

-- Opening stock so items show "In stock" on the storefront
insert into public.stock_movements (
  id, workspace_id, product_id, user_id, user_name, business_date, type, qty_delta, unit_cost_snapshot_paisa, note
) values
  ('44444444-4444-4444-8444-000000000101', '11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-000000000101', '11111111-1111-4111-8111-111111111111', 'Owner', to_char(now(), 'YYYY-MM-DD'), 'RESTOCK', 24, 14000, 'Opening stock'),
  ('44444444-4444-4444-8444-000000000102', '11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-000000000102', '11111111-1111-4111-8111-111111111111', 'Owner', to_char(now(), 'YYYY-MM-DD'), 'RESTOCK', 16, 16500, 'Opening stock'),
  ('44444444-4444-4444-8444-000000000103', '11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-000000000103', '11111111-1111-4111-8111-111111111111', 'Owner', to_char(now(), 'YYYY-MM-DD'), 'RESTOCK', 8, 65000, 'Opening stock'),
  ('44444444-4444-4444-8444-000000000104', '11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-000000000104', '11111111-1111-4111-8111-111111111111', 'Owner', to_char(now(), 'YYYY-MM-DD'), 'RESTOCK', 18, 18000, 'Opening stock'),
  ('44444444-4444-4444-8444-000000000105', '11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-000000000105', '11111111-1111-4111-8111-111111111111', 'Owner', to_char(now(), 'YYYY-MM-DD'), 'RESTOCK', 9, 49000, 'Opening stock'),
  ('44444444-4444-4444-8444-000000000106', '11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-000000000106', '11111111-1111-4111-8111-111111111111', 'Owner', to_char(now(), 'YYYY-MM-DD'), 'RESTOCK', 20, 19000, 'Opening stock'),
  ('44444444-4444-4444-8444-000000000107', '11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-000000000107', '11111111-1111-4111-8111-111111111111', 'Owner', to_char(now(), 'YYYY-MM-DD'), 'RESTOCK', 10, 76000, 'Opening stock')
on conflict (id) do nothing;
