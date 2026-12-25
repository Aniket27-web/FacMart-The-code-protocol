import type { FacMartDatabase } from './database.ts';

export async function applySchema(db: FacMartDatabase): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('customer', 'seller', 'factory', 'admin')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS refresh_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS seller_profiles (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      business_name TEXT NOT NULL,
      seller_type TEXT NOT NULL CHECK (seller_type IN ('local_shop', 'industrial_supplier', 'repair_shop', 'factory_store')),
      gst_number TEXT,
      address TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      pincode TEXT NOT NULL,
      lat DOUBLE PRECISION NOT NULL,
      lng DOUBLE PRECISION NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected', 'suspended')),
      rating DOUBLE PRECISION NOT NULL DEFAULT 4.5,
      review_count INTEGER NOT NULL DEFAULT 0,
      supports_emergency INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS factory_profiles (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      company_name TEXT NOT NULL,
      industry_type TEXT NOT NULL,
      gst_number TEXT,
      address TEXT NOT NULL,
      city TEXT NOT NULL,
      lat DOUBLE PRECISION NOT NULL,
      lng DOUBLE PRECISION NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'verified' CHECK (verification_status IN ('pending', 'verified', 'rejected', 'suspended')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      parent_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
      description TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      sku TEXT NOT NULL UNIQUE,
      oem_code TEXT,
      name TEXT NOT NULL,
      brand TEXT NOT NULL,
      category_id TEXT NOT NULL REFERENCES categories(id),
      description TEXT NOT NULL DEFAULT '',
      unit TEXT NOT NULL DEFAULT 'piece',
      gst_rate_percent DOUBLE PRECISION NOT NULL DEFAULT 18,
      compatible_machines_json TEXT NOT NULL DEFAULT '[]',
      specs_json TEXT NOT NULL DEFAULT '{}',
      image_url TEXT,
      location TEXT NOT NULL DEFAULT 'Hingna MIDC, Nagpur',
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS seller_listings (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      seller_id TEXT NOT NULL REFERENCES seller_profiles(id) ON DELETE CASCADE,
      unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 100),
      bulk_tiers_json TEXT NOT NULL DEFAULT '[]',
      stock_qty INTEGER NOT NULL CHECK (stock_qty >= 0),
      min_order_qty INTEGER NOT NULL DEFAULT 1 CHECK (min_order_qty >= 1),
      dispatch_hours INTEGER NOT NULL DEFAULT 24,
      warranty_months INTEGER NOT NULL DEFAULT 6,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      UNIQUE(product_id, seller_id)
    );

    CREATE TABLE IF NOT EXISTS cart_items (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      listing_id TEXT NOT NULL REFERENCES seller_listings(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL CHECK (quantity >= 1),
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, listing_id)
    );

    CREATE TABLE IF NOT EXISTS payment_intents (
      reference TEXT PRIMARY KEY,
      buyer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
      method TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'failed')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      order_number TEXT NOT NULL UNIQUE,
      buyer_id TEXT NOT NULL REFERENCES users(id),
      seller_id TEXT NOT NULL REFERENCES seller_profiles(id),
      status TEXT NOT NULL CHECK (status IN ('pending_payment', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled')),
      payment_status TEXT NOT NULL CHECK (payment_status IN ('pending', 'paid', 'failed', 'refunded')),
      payment_reference TEXT,
      subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise >= 0),
      gst_paise INTEGER NOT NULL CHECK (gst_paise >= 0),
      delivery_fee_paise INTEGER NOT NULL CHECK (delivery_fee_paise >= 0),
      total_paise INTEGER NOT NULL CHECK (total_paise >= 0),
      shipping_address TEXT NOT NULL,
      shipping_city TEXT NOT NULL,
      shipping_pincode TEXT NOT NULL,
      rfq_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      listing_id TEXT,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      sku TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity >= 1),
      unit_price_paise INTEGER NOT NULL,
      gst_rate_percent DOUBLE PRECISION NOT NULL,
      line_total_paise INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rfqs (
      id TEXT PRIMARY KEY,
      buyer_id TEXT NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
      product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
      part_specs TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity >= 1),
      target_price_paise INTEGER,
      delivery_city TEXT NOT NULL,
      needed_by_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'quoted', 'awarded', 'closed', 'cancelled')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rfq_quotes (
      id TEXT PRIMARY KEY,
      rfq_id TEXT NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
      seller_id TEXT NOT NULL REFERENCES seller_profiles(id) ON DELETE CASCADE,
      unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 100),
      total_price_paise INTEGER NOT NULL,
      lead_time_days INTEGER NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
      created_at TEXT NOT NULL,
      UNIQUE(rfq_id, seller_id)
    );

    CREATE TABLE IF NOT EXISTS emergency_alerts (
      id TEXT PRIMARY KEY,
      requester_id TEXT NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      machine_model TEXT NOT NULL,
      part_code TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL,
      image_url TEXT,
      urgency TEXT NOT NULL CHECK (urgency IN ('high', 'critical')),
      lat DOUBLE PRECISION NOT NULL,
      lng DOUBLE PRECISION NOT NULL,
      radius_km DOUBLE PRECISION NOT NULL,
      city TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'responded', 'accepted', 'resolved', 'cancelled')),
      accepted_response_id TEXT,
      manufacturer TEXT NOT NULL DEFAULT '',
      required_quantity INTEGER NOT NULL DEFAULT 1 CHECK (required_quantity > 0),
      technical_specs TEXT NOT NULL DEFAULT '',
      factory_name TEXT NOT NULL DEFAULT '',
      delivery_address TEXT NOT NULL DEFAULT '',
      required_by TEXT,
      priority TEXT NOT NULL DEFAULT 'critical' CHECK (priority IN ('critical', 'high', 'medium')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS emergency_responses (
      id TEXT PRIMARY KEY,
      alert_id TEXT NOT NULL REFERENCES emergency_alerts(id) ON DELETE CASCADE,
      seller_id TEXT NOT NULL REFERENCES seller_profiles(id) ON DELETE CASCADE,
      quoted_price_paise INTEGER NOT NULL CHECK (quoted_price_paise >= 100),
      eta_minutes INTEGER NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'offered' CHECK (status IN ('offered', 'accepted', 'declined')),
      verified_quantity INTEGER CHECK (verified_quantity IS NULL OR verified_quantity >= 0),
      stock_condition TEXT CHECK (stock_condition IS NULL OR stock_condition IN ('new', 'surplus', 'refurbished', 'used')),
      after_hours_available INTEGER NOT NULL DEFAULT 0,
      pickup_available INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(alert_id, seller_id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('order', 'rfq', 'emergency', 'verification', 'system')),
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      reference_id TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS buyer_addresses (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      recipient_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      address_line TEXT NOT NULL,
      city TEXT NOT NULL,
      pincode TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS otp_challenges (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      identifier TEXT NOT NULL,
      purpose TEXT NOT NULL CHECK (purpose IN ('login_otp', 'reset_password')),
      code_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      expires_at INTEGER NOT NULL,
      consumed_at INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_deliveries (
      order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
      driver_name TEXT NOT NULL,
      driver_phone TEXT NOT NULL,
      vehicle_number TEXT NOT NULL,
      origin_lat DOUBLE PRECISION NOT NULL,
      origin_lng DOUBLE PRECISION NOT NULL,
      dest_lat DOUBLE PRECISION NOT NULL,
      dest_lng DOUBLE PRECISION NOT NULL,
      current_lat DOUBLE PRECISION NOT NULL,
      current_lng DOUBLE PRECISION NOT NULL,
      eta_minutes INTEGER NOT NULL DEFAULT 35,
      tracking_note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
    CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone);
    CREATE INDEX IF NOT EXISTS idx_seller_profiles_city_status ON seller_profiles(city, verification_status);
    CREATE INDEX IF NOT EXISTS idx_seller_profiles_geo ON seller_profiles(lat, lng);
    CREATE INDEX IF NOT EXISTS idx_products_category_brand ON products(category_id, brand);
    CREATE INDEX IF NOT EXISTS idx_products_oem ON products(oem_code);
    CREATE INDEX IF NOT EXISTS idx_listings_product_active ON seller_listings(product_id, is_active, unit_price_paise);
    CREATE INDEX IF NOT EXISTS idx_listings_seller ON seller_listings(seller_id);
    CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_seller ON orders(seller_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_payment_ref ON orders(payment_reference);
    CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
    CREATE INDEX IF NOT EXISTS idx_rfqs_status ON rfqs(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_rfq_quotes_rfq ON rfq_quotes(rfq_id);
    CREATE INDEX IF NOT EXISTS idx_emergency_status ON emergency_alerts(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_emergency_responses_alert ON emergency_responses(alert_id);
    CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id, revoked_at);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id, is_read, created_at);
    CREATE INDEX IF NOT EXISTS idx_buyer_addresses_user ON buyer_addresses(user_id, is_default);
    CREATE INDEX IF NOT EXISTS idx_otp_challenges_lookup ON otp_challenges(identifier, purpose, consumed_at);
    CREATE INDEX IF NOT EXISTS idx_order_deliveries_updated ON order_deliveries(updated_at);
  `);

  const recordMigration = async (version: number, name: string) => {
    const existing = await db.get<{ version: number }>(
      `SELECT version FROM schema_migrations WHERE version = ?`,
      [version]
    );
    if (!existing) {
      await db.run(
        `INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)`,
        [version, name, new Date().toISOString()]
      );
    }
  };

  await recordMigration(1, 'initial_facmart_schema');

  if (db.dialect === 'sqlite') {
    const v2 = await db.get<{ version: number }>(
      `SELECT version FROM schema_migrations WHERE version = 2`
    );
    if (!v2) {
      const tableSql = await db.get<{ sql?: string }>(
        `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'seller_profiles'`
      );
      if (tableSql?.sql && !tableSql.sql.includes('factory_store')) {
        await db.exec(`PRAGMA foreign_keys = OFF;`);
        await db.exec(`
          BEGIN IMMEDIATE;
          CREATE TABLE seller_profiles_new (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
            business_name TEXT NOT NULL,
            seller_type TEXT NOT NULL CHECK (seller_type IN ('local_shop', 'industrial_supplier', 'repair_shop', 'factory_store')),
            gst_number TEXT,
            address TEXT NOT NULL,
            city TEXT NOT NULL,
            state TEXT NOT NULL,
            pincode TEXT NOT NULL,
            lat DOUBLE PRECISION NOT NULL,
            lng DOUBLE PRECISION NOT NULL,
            verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected', 'suspended')),
            rating DOUBLE PRECISION NOT NULL DEFAULT 4.5,
            review_count INTEGER NOT NULL DEFAULT 0,
            supports_emergency INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
          );
          INSERT INTO seller_profiles_new SELECT * FROM seller_profiles;
          DROP TABLE seller_profiles;
          ALTER TABLE seller_profiles_new RENAME TO seller_profiles;
          CREATE INDEX IF NOT EXISTS idx_seller_profiles_city_status ON seller_profiles(city, verification_status);
          CREATE INDEX IF NOT EXISTS idx_seller_profiles_geo ON seller_profiles(lat, lng);
          COMMIT;
        `);
        await db.exec(`PRAGMA foreign_keys = ON;`);
      }
    }
  }
  await recordMigration(2, 'expand_seller_types_for_repair_and_factory_stores');
  await recordMigration(3, 'add_buyer_addresses');
  await recordMigration(4, 'add_otp_challenges');

  // Migration v5: add image_url to existing emergency_alerts tables
  if (db.dialect === 'sqlite') {
    const cols = await db.all<{ name: string }>(`PRAGMA table_info(emergency_alerts)`);
    if (!cols.some((c) => c.name === 'image_url')) {
      await db.exec(`ALTER TABLE emergency_alerts ADD COLUMN image_url TEXT;`);
    }
  } else {
    await db.exec(`ALTER TABLE emergency_alerts ADD COLUMN IF NOT EXISTS image_url TEXT;`);
  }
  await recordMigration(5, 'add_emergency_alert_image');

  // Migration v6: add location to existing products tables
  if (db.dialect === 'sqlite') {
    const pCols = await db.all<{ name: string }>(`PRAGMA table_info(products)`);
    if (!pCols.some((c) => c.name === 'location')) {
      await db.exec(
        `ALTER TABLE products ADD COLUMN location TEXT NOT NULL DEFAULT 'Hingna MIDC, Nagpur';`
      );
    }
  } else {
    await db.exec(
      `ALTER TABLE products ADD COLUMN IF NOT EXISTS location TEXT NOT NULL DEFAULT 'Hingna MIDC, Nagpur';`
    );
  }
  await recordMigration(6, 'add_product_location');
  await recordMigration(7, 'add_order_deliveries');

  // Migration v8: additive details for emergency procurement requests and supplier offers.
  const addColumn = async (table: string, column: string, sqliteType: string, pgType: string) => {
    if (db.dialect === 'sqlite') {
      const cols = await db.all<{ name: string }>(`PRAGMA table_info(${table})`);
      if (!cols.some((col) => col.name === column)) {
        await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${sqliteType}`);
      }
    } else {
      await db.exec(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${pgType}`);
    }
  };
  await addColumn('emergency_alerts', 'manufacturer', "TEXT NOT NULL DEFAULT ''", "TEXT NOT NULL DEFAULT ''");
  await addColumn('emergency_alerts', 'required_quantity', 'INTEGER NOT NULL DEFAULT 1', 'INTEGER NOT NULL DEFAULT 1');
  await addColumn('emergency_alerts', 'technical_specs', "TEXT NOT NULL DEFAULT ''", "TEXT NOT NULL DEFAULT ''");
  await addColumn('emergency_alerts', 'factory_name', "TEXT NOT NULL DEFAULT ''", "TEXT NOT NULL DEFAULT ''");
  await addColumn('emergency_alerts', 'delivery_address', "TEXT NOT NULL DEFAULT ''", "TEXT NOT NULL DEFAULT ''");
  await addColumn('emergency_alerts', 'required_by', 'TEXT', 'TEXT');
  await addColumn('emergency_alerts', 'priority', "TEXT NOT NULL DEFAULT 'critical'", "TEXT NOT NULL DEFAULT 'critical'");
  await addColumn('emergency_responses', 'verified_quantity', 'INTEGER', 'INTEGER');
  await addColumn('emergency_responses', 'stock_condition', 'TEXT', 'TEXT');
  await addColumn('emergency_responses', 'after_hours_available', 'INTEGER NOT NULL DEFAULT 0', 'INTEGER NOT NULL DEFAULT 0');
  await addColumn('emergency_responses', 'pickup_available', 'INTEGER NOT NULL DEFAULT 0', 'INTEGER NOT NULL DEFAULT 0');
  await db.exec(`CREATE INDEX IF NOT EXISTS idx_emergency_priority ON emergency_alerts(priority, created_at)`);
  await recordMigration(8, 'add_emergency_procurement_details');

  // Migration v9: seller-owned team members and first-acknowledgment alert ownership.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS seller_team_members (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL REFERENCES seller_profiles(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      can_manage_inventory INTEGER NOT NULL DEFAULT 1,
      can_manage_emergency INTEGER NOT NULL DEFAULT 1,
      can_manage_orders INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
      added_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      UNIQUE(seller_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS seller_team_invites (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL REFERENCES seller_profiles(id) ON DELETE CASCADE,
      invited_by TEXT NOT NULL REFERENCES users(id),
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      can_manage_inventory INTEGER NOT NULL DEFAULT 1,
      can_manage_emergency INTEGER NOT NULL DEFAULT 1,
      can_manage_orders INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER NOT NULL,
      consumed_at INTEGER,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS emergency_alert_claims (
      alert_id TEXT PRIMARY KEY REFERENCES emergency_alerts(id) ON DELETE CASCADE,
      seller_id TEXT NOT NULL REFERENCES seller_profiles(id) ON DELETE CASCADE,
      claimed_by TEXT NOT NULL REFERENCES users(id),
      claimed_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS emergency_night_incentives (
      alert_id TEXT PRIMARY KEY REFERENCES emergency_alerts(id) ON DELETE CASCADE,
      response_id TEXT NOT NULL REFERENCES emergency_responses(id),
      seller_id TEXT NOT NULL REFERENCES seller_profiles(id),
      beneficiary_user_id TEXT NOT NULL REFERENCES users(id),
      bonus_percent_basis_points INTEGER NOT NULL CHECK (bonus_percent_basis_points BETWEEN 0 AND 10000),
      sale_amount_paise INTEGER NOT NULL CHECK (sale_amount_paise >= 0),
      bonus_amount_paise INTEGER NOT NULL CHECK (bonus_amount_paise >= 0),
      status TEXT NOT NULL DEFAULT 'accrued' CHECK (status IN ('accrued', 'approved', 'paid', 'rejected')),
      accrued_at TEXT NOT NULL,
      paid_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_seller_team_seller_status ON seller_team_members(seller_id, status);
    CREATE INDEX IF NOT EXISTS idx_seller_invites_seller_expiry ON seller_team_invites(seller_id, expires_at, consumed_at);
  `);
  await recordMigration(9, 'add_seller_teams_and_emergency_claims');
  await recordMigration(10, 'add_emergency_night_incentive_ledger');
  await db.exec(`
    CREATE TABLE IF NOT EXISTS seller_emergency_settings (
      seller_id TEXT PRIMARY KEY REFERENCES seller_profiles(id) ON DELETE CASCADE,
      backup_delay_seconds INTEGER NOT NULL DEFAULT 120 CHECK (backup_delay_seconds BETWEEN 0 AND 3600),
      night_start_hour_ist INTEGER NOT NULL DEFAULT 22 CHECK (night_start_hour_ist BETWEEN 0 AND 23),
      night_end_hour_ist INTEGER NOT NULL DEFAULT 6 CHECK (night_end_hour_ist BETWEEN 0 AND 23),
      night_bonus_percent_basis_points INTEGER NOT NULL DEFAULT 1500 CHECK (night_bonus_percent_basis_points BETWEEN 0 AND 10000),
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS emergency_team_claims (
      id TEXT PRIMARY KEY,
      alert_id TEXT NOT NULL REFERENCES emergency_alerts(id) ON DELETE CASCADE,
      seller_id TEXT NOT NULL REFERENCES seller_profiles(id) ON DELETE CASCADE,
      claimed_by TEXT NOT NULL REFERENCES users(id),
      claimed_at TEXT NOT NULL,
      UNIQUE(alert_id, seller_id)
    );
    CREATE INDEX IF NOT EXISTS idx_emergency_team_claims_alert ON emergency_team_claims(alert_id, seller_id);
  `);
  await recordMigration(11, 'add_seller_emergency_routing_settings');
}
