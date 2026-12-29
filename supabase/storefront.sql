-- Papry's Kitchen — Public Storefront Migration (No Sign-In Required)
-- Safe to run in your Supabase Dashboard -> SQL Editor (works whether or not
-- stock_management's schema.sql has been run yet!).
--
-- Security design:
-- - Customers NEVER sign in and NEVER get direct SELECT access to products,
--   stock_movements, sales, sale_items, or expenses.
-- - processing_cost_paisa and all profit/team fields stay 100% private.
-- - Public catalog reads go through SECURITY DEFINER RPCs exposing only public fields.
-- - Guest checkout computes authoritative prices server-side from public.products.

create extension if not exists "pgcrypto";

-- 0. Ensure core tables exist (matches stock_management/supabase/schema.sql)
create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  currency_code text not null default 'BDT',
  join_code text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  auth_uid uuid not null,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null,
  role text not null default 'MEMBER',
  created_at timestamptz not null default now(),
  primary key (auth_uid, workspace_id)
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  sort_order int not null default 0,
  is_deleted boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  sku text not null default '',
  name text not null,
  notes text not null default '',
  remote_image_url text,
  unit_label text not null default 'pcs',
  processing_cost_paisa bigint not null default 0,
  selling_price_paisa bigint not null default 0,
  low_stock_threshold int not null default 5,
  is_active boolean not null default true,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  product_id uuid not null,
  user_id uuid not null,
  user_name text not null default 'Teammate',
  business_date text not null,
  type text not null,
  qty_delta int not null,
  unit_cost_snapshot_paisa bigint not null default 0,
  reference_sale_id uuid,
  note text not null default '',
  created_at timestamptz not null default now()
);

-- Enable RLS on core tables (locked down from direct anon reads)
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.stock_movements enable row level security;

create or replace function public.is_workspace_member(ws_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workspace_members
    where auth_uid = auth.uid() and workspace_id = ws_id
  );
$$;

-- 1. Online Guest Orders & Items
create table if not exists public.online_orders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete set null,
  order_code text not null unique,
  customer_name text not null,
  customer_phone text not null,
  delivery_address text not null,
  delivery_zone text not null default 'INSIDE_DHAKA',
  delivery_fee_paisa bigint not null default 6000,
  payment_method text not null default 'COD',
  payment_trx_id text not null default '',
  subtotal_paisa bigint not null default 0,
  total_paisa bigint not null default 0,
  status text not null default 'PENDING',
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.online_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.online_orders(id) on delete cascade,
  product_id uuid not null,
  product_name_snapshot text not null,
  unit_label_snapshot text not null default 'pcs',
  quantity int not null check (quantity > 0),
  unit_price_paisa bigint not null,
  line_total_paisa bigint not null
);

create table if not exists public.custom_cake_inquiries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete set null,
  customer_name text not null,
  customer_phone text not null,
  cake_flavor text not null,
  weight_lb text not null default '1 lb',
  event_date text not null,
  message_on_cake text not null default '',
  notes text not null default '',
  status text not null default 'NEW',
  created_at timestamptz not null default now()
);

create index if not exists idx_online_orders_code on public.online_orders(order_code);
create index if not exists idx_online_orders_phone on public.online_orders(customer_phone);
create index if not exists idx_online_order_items_order on public.online_order_items(order_id);

-- Lock down direct table access from anon clients
alter table public.online_orders enable row level security;
alter table public.online_order_items enable row level security;
alter table public.custom_cake_inquiries enable row level security;

-- Workspace team members (from the stock_management app) can manage online orders
drop policy if exists "online_orders_member_all" on public.online_orders;
create policy "online_orders_member_all" on public.online_orders
  for all using (workspace_id is not null and public.is_workspace_member(workspace_id))
  with check (workspace_id is not null and public.is_workspace_member(workspace_id));

drop policy if exists "online_order_items_member_all" on public.online_order_items;
create policy "online_order_items_member_all" on public.online_order_items
  for all using (
    exists (
      select 1 from public.online_orders o
      where o.id = order_id
        and o.workspace_id is not null
        and public.is_workspace_member(o.workspace_id)
    )
  );

drop policy if exists "cake_inquiries_member_all" on public.custom_cake_inquiries;
create policy "cake_inquiries_member_all" on public.custom_cake_inquiries
  for all using (workspace_id is not null and public.is_workspace_member(workspace_id))
  with check (workspace_id is not null and public.is_workspace_member(workspace_id));

-- Helper: resolve default storefront workspace (first workspace if single-store)
create or replace function public.default_storefront_workspace_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.workspaces order by created_at asc limit 1;
$$;

-- 2. Public Read-Only Categories RPC
create or replace function public.get_storefront_categories(p_workspace_id uuid default null)
returns table (
  id uuid,
  name text,
  sort_order int
)
language sql
stable
security definer
set search_path = public
as $$
  with target_ws as (
    select coalesce(p_workspace_id, public.default_storefront_workspace_id()) as ws_id
  )
  select c.id, c.name, c.sort_order
  from public.categories c
  join target_ws t on c.workspace_id = t.ws_id
  where c.is_deleted = false
  order by c.sort_order asc, c.name asc;
$$;

-- 3. Public Read-Only Products RPC (NO processing_cost_paisa exposed!)
create or replace function public.get_storefront_products(p_workspace_id uuid default null)
returns table (
  id uuid,
  category_id uuid,
  category_name text,
  name text,
  notes text,
  remote_image_url text,
  unit_label text,
  selling_price_paisa bigint,
  low_stock_threshold int,
  stock_qty int
)
language sql
stable
security definer
set search_path = public
as $$
  with target_ws as (
    select coalesce(p_workspace_id, public.default_storefront_workspace_id()) as ws_id
  ),
  stock_totals as (
    select m.product_id, coalesce(sum(m.qty_delta), 0)::int as qty
    from public.stock_movements m
    join target_ws t on m.workspace_id = t.ws_id
    group by m.product_id
  )
  select
    p.id,
    p.category_id,
    coalesce(c.name, 'Specials') as category_name,
    p.name,
    p.notes,
    p.remote_image_url,
    p.unit_label,
    p.selling_price_paisa,
    p.low_stock_threshold,
    coalesce(s.qty, 0) as stock_qty
  from public.products p
  join target_ws t on p.workspace_id = t.ws_id
  left join public.categories c on c.id = p.category_id and c.is_deleted = false
  left join stock_totals s on s.product_id = p.id
  where p.is_active = true
    and p.is_archived = false
    and p.selling_price_paisa > 0
  order by coalesce(c.sort_order, 999) asc, p.created_at desc;
$$;

-- 4. Guest Order Placement RPC (authoritative server-side price calculation)
create or replace function public.place_guest_order(
  p_customer_name text,
  p_customer_phone text,
  p_delivery_address text,
  p_delivery_zone text default 'INSIDE_DHAKA',
  p_payment_method text default 'COD',
  p_payment_trx_id text default '',
  p_note text default '',
  p_items jsonb default '[]'::jsonb,
  p_workspace_id uuid default null
)
returns table (
  order_code text,
  subtotal_paisa bigint,
  delivery_fee_paisa bigint,
  total_paisa bigint,
  status text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ws_id uuid := coalesce(p_workspace_id, public.default_storefront_workspace_id());
  v_order_id uuid := gen_random_uuid();
  v_order_code text;
  v_delivery_fee bigint := case when upper(p_delivery_zone) = 'OUTSIDE_DHAKA' then 12000 else 6000 end;
  v_subtotal bigint := 0;
  v_total bigint := 0;
  v_item jsonb;
  v_prod public.products%rowtype;
  v_qty int;
  v_line_total bigint;
  v_clean_phone text := regexp_replace(coalesce(p_customer_phone, ''), '[^0-9+]', '', 'g');
begin
  if length(trim(coalesce(p_customer_name, ''))) < 2 then
    raise exception 'Please enter your full name.';
  end if;

  if length(v_clean_phone) < 10 then
    raise exception 'Please enter a valid mobile number.';
  end if;

  if length(trim(coalesce(p_delivery_address, ''))) < 5 then
    raise exception 'Please enter a complete delivery address.';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your cart is empty.';
  end if;

  v_order_code := 'PK-' || to_char(now(), 'YY') || '-' || lpad((floor(random() * 9000) + 1000)::int::text, 4, '0');
  while exists (select 1 from public.online_orders o where o.order_code = v_order_code) loop
    v_order_code := 'PK-' || to_char(now(), 'YY') || '-' || lpad((floor(random() * 90000) + 10000)::int::text, 5, '0');
  end loop;

  insert into public.online_orders (
    id, workspace_id, order_code, customer_name, customer_phone,
    delivery_address, delivery_zone, delivery_fee_paisa,
    payment_method, payment_trx_id, note, status
  )
  values (
    v_order_id, v_ws_id, v_order_code, trim(p_customer_name), v_clean_phone,
    trim(p_delivery_address), upper(coalesce(p_delivery_zone, 'INSIDE_DHAKA')), v_delivery_fee,
    upper(coalesce(p_payment_method, 'COD')), trim(coalesce(p_payment_trx_id, '')),
    trim(coalesce(p_note, '')), 'PENDING'
  );

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_qty := greatest(coalesce((v_item->>'quantity')::int, 0), 0);
    if v_qty <= 0 then
      continue;
    end if;

    select * into v_prod
    from public.products
    where id = (v_item->>'product_id')::uuid
      and is_active = true
      and is_archived = false
      and (v_ws_id is null or workspace_id = v_ws_id)
    limit 1;

    if not found then
      raise exception 'One of the selected items is no longer available.';
    end if;

    v_line_total := v_prod.selling_price_paisa * v_qty;
    v_subtotal := v_subtotal + v_line_total;

    insert into public.online_order_items (
      order_id, product_id, product_name_snapshot, unit_label_snapshot,
      quantity, unit_price_paisa, line_total_paisa
    )
    values (
      v_order_id, v_prod.id, v_prod.name, v_prod.unit_label,
      v_qty, v_prod.selling_price_paisa, v_line_total
    );
  end loop;

  if v_subtotal <= 0 then
    raise exception 'No valid items found in order.';
  end if;

  v_total := v_subtotal + v_delivery_fee;

  update public.online_orders
  set subtotal_paisa = v_subtotal,
      total_paisa = v_total,
      updated_at = now()
  where id = v_order_id;

  return query
  select o.order_code, o.subtotal_paisa, o.delivery_fee_paisa, o.total_paisa, o.status, o.created_at
  from public.online_orders o
  where o.id = v_order_id;
end;
$$;

-- 5. Guest Order Tracking RPC (requires matching Order Code + Phone)
create or replace function public.track_guest_order(
  p_order_code text,
  p_customer_phone text
)
returns table (
  order_code text,
  status text,
  customer_name text,
  delivery_zone text,
  delivery_fee_paisa bigint,
  subtotal_paisa bigint,
  total_paisa bigint,
  payment_method text,
  created_at timestamptz,
  items jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  select
    o.order_code,
    o.status,
    o.customer_name,
    o.delivery_zone,
    o.delivery_fee_paisa,
    o.subtotal_paisa,
    o.total_paisa,
    o.payment_method,
    o.created_at,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'name', i.product_name_snapshot,
            'unit', i.unit_label_snapshot,
            'quantity', i.quantity,
            'unit_price_paisa', i.unit_price_paisa,
            'line_total_paisa', i.line_total_paisa
          )
        )
        from public.online_order_items i
        where i.order_id = o.id
      ),
      '[]'::jsonb
    ) as items
  from public.online_orders o
  where upper(o.order_code) = upper(trim(coalesce(p_order_code, '')))
    and right(regexp_replace(o.customer_phone, '[^0-9]', '', 'g'), 10)
        = right(regexp_replace(coalesce(p_customer_phone, ''), '[^0-9]', '', 'g'), 10)
  limit 1;
$$;

-- 6. Custom Cake Inquiry RPC (Guest)
create or replace function public.submit_cake_inquiry(
  p_customer_name text,
  p_customer_phone text,
  p_cake_flavor text,
  p_weight_lb text default '1 lb',
  p_event_date text default '',
  p_message_on_cake text default '',
  p_notes text default '',
  p_workspace_id uuid default null
)
returns table (
  inquiry_id uuid,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ws_id uuid := coalesce(p_workspace_id, public.default_storefront_workspace_id());
  v_id uuid := gen_random_uuid();
begin
  if length(trim(coalesce(p_customer_name, ''))) < 2 then
    raise exception 'Please enter your name.';
  end if;
  if length(regexp_replace(coalesce(p_customer_phone, ''), '[^0-9]', '', 'g')) < 10 then
    raise exception 'Please enter a valid mobile number.';
  end if;

  insert into public.custom_cake_inquiries (
    id, workspace_id, customer_name, customer_phone, cake_flavor,
    weight_lb, event_date, message_on_cake, notes
  )
  values (
    v_id, v_ws_id, trim(p_customer_name), trim(p_customer_phone), trim(p_cake_flavor),
    trim(coalesce(p_weight_lb, '1 lb')), trim(coalesce(p_event_date, '')),
    trim(coalesce(p_message_on_cake, '')), trim(coalesce(p_notes, ''))
  );

  return query
  select c.id, c.created_at from public.custom_cake_inquiries c where c.id = v_id;
end;
$$;

-- Allow anonymous storefront visitors to execute ONLY the public RPCs
grant execute on function public.get_storefront_categories(uuid) to anon, authenticated;
grant execute on function public.get_storefront_products(uuid) to anon, authenticated;
grant execute on function public.place_guest_order(text, text, text, text, text, text, text, jsonb, uuid) to anon, authenticated;
grant execute on function public.track_guest_order(text, text) to anon, authenticated;
grant execute on function public.submit_cake_inquiry(text, text, text, text, text, text, text, uuid) to anon, authenticated;
