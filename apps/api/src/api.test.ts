import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FacMartApiClient } from '@facmart/shared';
import { createFacMartApp, type FacMartApp } from './app.ts';
import { loadConfig } from './config/env.ts';
import { toPgSql } from './db/database.ts';
import { bootstrapDatabase } from './db/masterCatalog.ts';
import { seedDevelopmentDatabase } from './db/seedData.ts';
import { signPaymentIntent } from './security/crypto.ts';

describe('FacMart API integration & security tests', () => {
  let app: FacMartApp;
  let baseUrl: string;
  let tempDir: string;

  const clientFor = (token: string | null) =>
    new FacMartApiClient({ baseUrl, getToken: () => token });

  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'facmart-test-'));
    const config = loadConfig({
      nodeEnv: 'test',
      port: 0,
      host: '127.0.0.1',
      trustProxy: false,
      databasePath: ':memory:',
      uploadDir: path.join(tempDir, 'uploads'),
      rateLimitMaxRequests: 500,
      authRateLimitMaxRequests: 100,
    });
    app = await createFacMartApp(config);
    await seedDevelopmentDatabase(app.database);

    await new Promise<void>((resolve) => {
      app.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = app.server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await app.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('serves health check with DB readiness and security headers', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    const body = (await res.json()) as { status: string; database: string };
    assert.equal(body.status, 'ok');
    assert.equal(body.database, 'sqlite');

    assert.equal(
      toPgSql("SELECT * FROM users WHERE email = ? AND note != 'why?' AND role = ?"),
      "SELECT * FROM users WHERE email = $1 AND note != 'why?' AND role = $2"
    );
  });

  it('enforces seller verification before product creation, listings, RFQs, and emergency alerts', async () => {
    const anon = clientFor(null);

    const sellerSession = await anon.register({
      name: 'Kiran Hardware',
      email: 'kiran.shop@example.com',
      phone: '+919811223344',
      password: 'Password123',
      role: 'seller',
      sellerType: 'local_shop',
      businessName: 'Kiran Industrial Hardware',
      address: '21 Hingna MIDC Road',
      city: 'Nagpur',
      lat: 21.106,
      lng: 78.984,
      supportsEmergency: true,
    });
    assert.equal(sellerSession.sellerProfile?.verificationStatus, 'pending');

    const sellerClient = clientFor(sellerSession.accessToken);

    // Pending seller cannot create products, publish listings, browse RFQs, or scrape emergency alerts
    await assert.rejects(
      () =>
        sellerClient.createProduct({
          sku: 'SPAM-001',
          oemCode: null,
          name: 'Unverified Product',
          brand: 'Test',
          categoryId: 'cat-c04',
          description: 'Should be blocked',
          unit: 'piece',
          gstRatePercent: 18,
          compatibleMachines: [],
          specs: {},
          imageUrl: null,
        }),
      (err: any) => err.status === 403 && err.code === 'SELLER_NOT_VERIFIED'
    );

    await assert.rejects(
      () =>
        sellerClient.upsertListing({
          productId: 'fm-c01-00001',
          unitPricePaise: 30000,
          bulkTiers: [],
          stockQty: 50,
          minOrderQty: 1,
          dispatchHours: 3,
          warrantyMonths: 12,
          isActive: true,
        }),
      (err: any) => err.status === 403 && err.code === 'SELLER_NOT_VERIFIED'
    );

    await assert.rejects(
      () => sellerClient.listRfqs(),
      (err: any) => err.status === 403 && err.code === 'SELLER_NOT_VERIFIED'
    );

    await assert.rejects(
      () => sellerClient.listEmergencyAlerts(),
      (err: any) => err.status === 403 && err.code === 'SELLER_NOT_VERIFIED'
    );

    // Seller cannot access admin overview
    await assert.rejects(
      () => sellerClient.adminOverview(),
      (err: any) => err.status === 403 && err.code === 'FORBIDDEN'
    );

    // Admin verifies seller
    const adminSession = await anon.login({
      email: 'admin@facmart.in',
      password: 'Admin@1234',
    });
    const adminClient = clientFor(adminSession.accessToken);
    const verified = await adminClient.adminVerifySeller(
      sellerSession.sellerProfile!.id,
      'verified'
    );
    assert.equal(verified.seller.verificationStatus, 'verified');

    const created = await sellerClient.upsertListing({
      productId: 'fm-c01-00001',
      unitPricePaise: 29500,
      bulkTiers: [{ minQty: 10, unitPricePaise: 27000 }],
      stockQty: 40,
      minOrderQty: 1,
      dispatchHours: 2,
      warrantyMonths: 12,
      isActive: true,
    });
    assert.equal(created.listing.stockQty, 40);
  });

  it('supports catalog search, SQL pagination, multi-seller comparison, Part Finder, and geo discovery', async () => {
    const anon = clientFor(null);
    const fullCatalog = await anon.searchProducts({ limit: 5, offset: 0 });
    assert.equal(fullCatalog.total, 514);

    const search = await anon.searchProducts({ q: 'Ball Bearing', limit: 5, offset: 0 });
    assert.ok(search.items.length >= 1);
    assert.ok(search.total >= 1);
    assert.ok((search.items[0]?.offerCount ?? 0) >= 1);
    assert.ok(search.items[0]?.lowestListingId);
    assert.ok((search.items[0]?.lowestMinOrderQty ?? 0) >= 1);
    assert.ok(search.items[0]?.imageUrl?.startsWith('/parts/'));
    assert.ok(search.items[0]?.location?.includes('Nagpur'));

    const byLoc = await anon.searchProducts({ location: 'Butibori MIDC', limit: 5 });
    assert.ok(byLoc.items.length >= 1);
    assert.ok(byLoc.items.every((p) => p.location?.includes('Butibori')));

    // Verify white-background studio product image is served by the single server
    const imgRes = await fetch(`${baseUrl}${search.items[0]!.imageUrl}`);
    assert.equal(imgRes.status, 200);
    assert.ok(imgRes.headers.get('content-type')?.startsWith('image/'));

    const bearingId = search.items[0]!.id;
    const detail = await anon.getProductDetail(bearingId, {
      qty: 10,
      lat: 21.1045,
      lng: 78.9835,
    });
    assert.ok(detail.offers.length >= 1);
    assert.ok(detail.offers[0]!.distanceKm !== null);

    const finder = await anon.partFinder({
      oemCode: search.items[0]!.sku,
      keyword: 'Bearing',
    });
    assert.equal(finder.items[0]?.product.id, bearingId);
    assert.ok((finder.items[0]?.matchScore ?? 0) >= 40);

    const nearby = await anon.discoverSuppliers({
      lat: 21.1045,
      lng: 78.9835,
      radiusKm: 30,
    });
    assert.ok(nearby.items.length >= 2);
    assert.ok(nearby.items.every((s) => s.distanceKm <= 30));

    // Buyer quick-add from catalog lowestListingId + save/delete delivery address with 10-digit phone normalization
    const custSession = await anon.login({ email: 'customer@facmart.in', password: 'Demo@1234' });
    const custClient = clientFor(custSession.accessToken);
    const addedCart = await custClient.addToCart({
      listingId: search.items[0]!.lowestListingId!,
      quantity: search.items[0]!.lowestMinOrderQty ?? 1,
    });
    assert.ok(addedCart.items.length >= 1);
    const createdAddr = await custClient.createAddress({
      label: 'MIHAN Annex Gate',
      recipientName: 'Rohan Patil',
      phone: '9876501122',
      addressLine: 'Sector 8, MIHAN SEZ, Nagpur',
      city: 'Nagpur',
      pincode: '441108',
      isDefault: false,
    });
    assert.equal(createdAddr.address.phone, '+919876501122');
    const addrList = await custClient.listAddresses();
    assert.ok(addrList.items.some((a) => a.id === createdAddr.address.id));
    await custClient.deleteAddress(createdAddr.address.id);
    await custClient.removeCartItem(addedCart.items[0]!.id);
  });

  it('prevents payment verification bypass, blocks cross-customer/seller access, and stops concurrent overselling', async () => {
    const anon = clientFor(null);
    const cust1Session = await anon.login({
      email: 'customer@facmart.in',
      password: 'Demo@1234',
    });
    const cust2Session = await anon.register({
      name: 'Second Buyer',
      email: 'buyer2@example.com',
      phone: '+919899887766',
      password: 'Password123',
      role: 'customer',
    });

    const cust1 = clientFor(cust1Session.accessToken);
    const cust2 = clientFor(cust2Session.accessToken);

    // Customer 1 lists saved addresses & creates a new address
    const addrs = await cust1.listAddresses();
    assert.ok(addrs.items.length >= 1);
    const createdAddr = await cust1.createAddress({
      label: 'Plant 3 Gate',
      recipientName: 'Arjun Deshpande',
      phone: '+919800000002',
      addressLine: 'Plot C-4, Hingna MIDC',
      city: 'Nagpur',
      pincode: '440016',
      isDefault: true,
    });
    assert.equal(createdAddr.address.city, 'Nagpur');

    // Butibori supplier updates stock on Copper Wire (fm-c02-00034) to exactly 9 for concurrency test
    const supplierSession = await anon.login({
      email: 'supplier@facmart.in',
      password: 'Demo@1234',
    });
    const supplierClient = clientFor(supplierSession.accessToken);
    const { listing: raceListing } = await supplierClient.upsertListing({
      productId: 'fm-c02-00034',
      unitPricePaise: 145000,
      bulkTiers: [],
      stockQty: 9,
      minOrderQty: 1,
      dispatchHours: 2,
      warrantyMonths: 12,
      isActive: true,
    });

    // Add 2 units from Butibori seller listing (stock 9)
    await cust1.addToCart({ listingId: raceListing.id, quantity: 2 });
    const checkedOut = await cust1.checkout({
      shippingAddress: 'Plot 7, MIHAN Industrial Area',
      shippingCity: 'Nagpur',
      shippingPincode: '441108',
      paymentMethod: 'upi',
    });
    assert.equal(checkedOut.orders.length, 1);
    const order = checkedOut.orders[0]!;
    assert.equal(order.status, 'pending_payment');

    // Checkout MUST NOT expose HMAC signature to client
    assert.equal('signature' in checkedOut.paymentIntent, false);

    // Tampered webhook signature must fail with 403
    const badWebhook = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-FacMart-Signature': 'forged-client-signature',
      },
      body: JSON.stringify({
        paymentReference: checkedOut.paymentIntent.reference,
        status: 'paid',
      }),
    });
    assert.equal(badWebhook.status, 403);

    // Trusted server-to-server webhook signature succeeds
    const validSig = signPaymentIntent(
      checkedOut.paymentIntent.reference,
      checkedOut.paymentIntent.amountPaise,
      cust1Session.user.id,
      app.config.paymentWebhookSecret
    );
    const goodWebhook = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-FacMart-Signature': validSig,
      },
      body: JSON.stringify({
        paymentReference: checkedOut.paymentIntent.reference,
        status: 'paid',
      }),
    });
    assert.equal(goodWebhook.status, 200);
    const paidPayload = (await goodWebhook.json()) as { orders: Array<{ status: string; paymentStatus: string }> };
    assert.equal(paidPayload.orders[0]?.status, 'confirmed');
    assert.equal(paidPayload.orders[0]?.paymentStatus, 'paid');

    // Customer 1 can view generated Tax Invoice & download real PDF; Customer 2 is blocked (403)
    const inv = await cust1.getOrderInvoice(order.id);
    assert.equal(inv.invoice.invoiceNumber, `INV-${order.orderNumber}`);
    assert.equal(inv.invoice.cgstPaise + inv.invoice.sgstPaise, inv.invoice.gstPaise);
    const pdfBlob = await cust1.downloadInvoicePdfBlob(order.id);
    const pdfBytes = new Uint8Array(await pdfBlob.arrayBuffer());
    const pdfHeader = new TextDecoder().decode(pdfBytes.slice(0, 8));
    assert.ok(pdfHeader.startsWith('%PDF-1.4'));
    const dlTok = await cust1.getInvoicePdfToken(order.id);
    assert.ok(dlTok.token.length > 20 && dlTok.expiresInSeconds === 120);
    const dlRes = await fetch(cust1.getInvoicePdfUrl(order.id, dlTok.token));
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers.get('content-type'), 'application/pdf');
    const dlHeader = new TextDecoder().decode(new Uint8Array(await dlRes.arrayBuffer()).slice(0, 8));
    assert.ok(dlHeader.startsWith('%PDF-1.4'));
    await assert.rejects(
      () => cust2.getOrderInvoice(order.id),
      (err: any) => err.status === 403 && err.code === 'FORBIDDEN'
    );
    await assert.rejects(
      () => cust2.getInvoicePdfToken(order.id),
      (err: any) => err.status === 403 && err.code === 'FORBIDDEN'
    );

    // Seller can update store profile settings; Buyer is blocked (403)
    const origBusinessName = supplierSession.sellerProfile?.businessName ?? 'MIDC Bearing & Pneumatics Supply';
    const updatedSeller = await supplierClient.updateSellerProfile({
      businessName: `${origBusinessName} Hub`,
      supportsEmergency: true,
    });
    assert.equal(updatedSeller.sellerProfile.businessName, `${origBusinessName} Hub`);
    await supplierClient.updateSellerProfile({ businessName: origBusinessName });
    await assert.rejects(
      () => cust1.updateSellerProfile({ businessName: 'Unauthorized Store' }),
      (err: any) => err.status === 403 && err.code === 'FORBIDDEN'
    );

    // Customer 2 cannot see or modify Customer 1's order
    const cust2Orders = await cust2.listOrders();
    assert.equal(cust2Orders.items.some((o) => o.id === order.id), false);
    await assert.rejects(
      () => cust2.updateOrderStatus(order.id, 'cancelled'),
      (err: any) => err.status === 403 && err.code === 'FORBIDDEN'
    );

    // Unrelated seller (localshop) cannot modify MIHAN Spares' order
    const localShopSession = await anon.login({
      email: 'localshop@facmart.in',
      password: 'Demo@1234',
    });
    const localShop = clientFor(localShopSession.accessToken);
    await assert.rejects(
      () => localShop.updateOrderStatus(order.id, 'packed'),
      (err: any) => err.status === 403 && err.code === 'FORBIDDEN'
    );

    // Live Nagpur delivery tracking: buyer can track, cross-buyer/buyer-GPS-update blocked, outside-Nagpur GPS rejected
    const trk = await cust1.getOrderTracking(order.id);
    assert.ok(trk.tracking.currentLat >= 20.85 && trk.tracking.currentLat <= 21.3);
    assert.ok(trk.tracking.currentLng >= 78.8 && trk.tracking.currentLng <= 79.28);
    assert.ok((trk.tracking.distanceKm ?? 0) > 0);
    assert.ok(Boolean(trk.tracking.estimatedArrivalAt));
    await assert.rejects(
      () => cust2.getOrderTracking(order.id),
      (err: any) => err.status === 403 && err.code === 'FORBIDDEN'
    );
    await assert.rejects(
      () => cust1.updateOrderTracking(order.id, { currentLat: 21.1, currentLng: 79.0 }),
      (err: any) => err.status === 403 && err.code === 'FORBIDDEN'
    );
    await assert.rejects(
      () => supplierClient.updateOrderTracking(order.id, { currentLat: 19.076, currentLng: 72.877 }),
      (err: any) => err.status === 400 && err.code === 'VALIDATION_ERROR'
    );
    const farTrk = await supplierClient.updateOrderTracking(order.id, {
      currentLat: 21.2314,
      currentLng: 78.9182,
      trackingNote: 'Departing Kalmeshwar corridor',
    });
    const nearTrk = await supplierClient.updateOrderTracking(order.id, {
      currentLat: 21.0668,
      currentLng: 79.0558,
      trackingNote: 'At Chinchbhavan Wardha Rd approaching MIHAN',
    });
    assert.ok((farTrk.tracking.distanceKm ?? 0) > (nearTrk.tracking.distanceKm ?? 0));
    assert.ok(farTrk.tracking.etaMinutes > nearTrk.tracking.etaMinutes);
    assert.equal(nearTrk.tracking.currentLat, 21.0668);

    // Concurrent race test: stock on raceListing is now 7. Both buyers add 5, race checkout -> only ONE can succeed!
    await cust1.addToCart({ listingId: raceListing.id, quantity: 5 });
    await cust2.addToCart({ listingId: raceListing.id, quantity: 5 });
    const [r1, r2] = await Promise.allSettled([
      cust1.checkout({
        shippingAddress: 'Plot 7, MIHAN',
        shippingCity: 'Nagpur',
        shippingPincode: '441108',
        paymentMethod: 'upi',
      }),
      cust2.checkout({
        shippingAddress: 'Plot 9, Hingna MIDC',
        shippingCity: 'Nagpur',
        shippingPincode: '440016',
        paymentMethod: 'upi',
      }),
    ]);
    const successes = [r1, r2].filter((r) => r.status === 'fulfilled');
    const failures = [r1, r2].filter((r) => r.status === 'rejected');
    assert.equal(successes.length, 1);
    assert.equal(failures.length, 1);

    // Stock cannot become negative
    const stockRow = await app.database.get<{ stock_qty: number }>(
      `SELECT stock_qty FROM seller_listings WHERE id = ?`,
      [raceListing.id]
    );
    assert.equal(stockRow?.stock_qty, 2);

    // Concurrent order cancellation cannot double-restore stock
    const [c1, c2] = await Promise.allSettled([
      cust1.updateOrderStatus(order.id, 'cancelled'),
      cust1.updateOrderStatus(order.id, 'cancelled'),
    ]);
    assert.equal([c1, c2].filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal([c1, c2].filter((r) => r.status === 'rejected').length, 1);
    const afterCancelRow = await app.database.get<{ stock_qty: number }>(
      `SELECT stock_qty FROM seller_listings WHERE id = ?`,
      [raceListing.id]
    );
    assert.equal(afterCancelRow?.stock_qty, 4); // 2 + 2 restored once, never 2 + 4!
  });

  it('redacts sensitive factory GPS coordinates on seller emergency views and isolates factory RFQ quotes', async () => {
    const anon = clientFor(null);
    const factory1Session = await anon.login({
      email: 'factory@facmart.in',
      password: 'Demo@1234',
    });
    const factory2Session = await anon.register({
      name: 'Rival Factory Ops',
      email: 'factory2@example.com',
      phone: '+919877665544',
      password: 'Password123',
      role: 'factory',
      businessName: 'Rival Auto Components',
      industryType: 'Automotive',
      address: 'Butibori MIDC',
      city: 'Nagpur',
      lat: 20.9318,
      lng: 78.9994,
    });
    const supplierSession = await anon.login({
      email: 'supplier@facmart.in',
      password: 'Demo@1234',
    });

    const factory1 = clientFor(factory1Session.accessToken);
    const factory2 = clientFor(factory2Session.accessToken);
    const supplier = clientFor(supplierSession.accessToken);

    // Factory 1 creates RFQ & receives quote
    const { rfq } = await factory1.createRfq({
      title: '100x Industrial Contactors',
      categoryId: 'cat-c02',
      productId: 'fm-c02-00047',
      partSpecs: '220V AC coil, genuine contactor with GST invoice',
      quantity: 100,
      targetPricePaise: 140000,
      deliveryCity: 'Nagpur',
      neededByDate: '2027-02-01',
    });
    const { quote } = await supplier.submitRfqQuote(rfq.id, {
      unitPricePaise: 138000,
      leadTimeDays: 3,
      notes: 'Ready stock in Butibori MIDC',
    });

    // Factory 2 CANNOT inspect Factory 1's quotes
    await assert.rejects(
      () => factory2.listRfqQuotes(rfq.id),
      (err: any) => err.status === 403 && err.code === 'FORBIDDEN'
    );

    // Factory 1 accepts quote -> Order
    const { order } = await factory1.acceptRfqQuote(rfq.id, quote.id, {
      shippingAddress: 'Plot E-24, Hingna MIDC',
      shippingCity: 'Nagpur',
      shippingPincode: '440016',
    });
    assert.equal(order.rfqId, rfq.id);

    // RFQ cancellation lifecycle test
    const { rfq: rfqToCancel } = await factory1.createRfq({
      title: 'Cancellable RFQ Test',
      categoryId: null,
      productId: null,
      partSpecs: 'Temporary requirement',
      quantity: 10,
      targetPricePaise: null,
      deliveryCity: 'Nagpur',
      neededByDate: '2027-03-01',
    });
    const cancelled = await factory1.cancelRfq(rfqToCancel.id);
    assert.equal(cancelled.rfq.status, 'cancelled');

    // Emergency Alert: Factory 1 broadcasts from Hingna MIDC Nagpur, Seller sees redacted lat/lng = null
    const { alert } = await factory1.createEmergencyAlert({
      title: 'CNC Spindle Bearing Seized',
      machineModel: 'Lakshmi CNC Lathe',
      partCode: 'SKF-6205-2RS1',
      description: 'Urgent replacement bearing needed on night shift',
      urgency: 'critical',
      lat: 21.1082,
      lng: 78.9865,
      radiusKm: 50,
      city: 'Nagpur',
    });

    // Factory 1 shares unused store surplus via imperfect CSV (matches CSV PVC Pipe by SKU, creates Unmatched Part)
    const imported = await factory1.importFactorySurplusCsv(
      'Part Name,Code,Qty,Price INR\nPVC Pipe,FM-C01-00001,5,175\nCustom Unlisted Spacer 40mm,,3,950'
    );
    assert.equal(imported.importedCount, 2);
    assert.equal(imported.matchedCatalogCount, 1);
    assert.equal(imported.createdCatalogCount, 1);

    const sellerAlerts = await supplier.listEmergencyAlerts();
    const visibleAlert = sellerAlerts.items.find((a) => a.id === alert.id);
    assert.ok(visibleAlert);
    assert.equal(visibleAlert.lat, null);
    assert.equal(visibleAlert.lng, null);
    assert.equal(visibleAlert.requesterName, undefined);
    assert.ok(typeof visibleAlert.distanceKm === 'number');

    const { response } = await supplier.respondEmergencyAlert(alert.id, {
      quotedPricePaise: 35000,
      etaMinutes: 45,
      message: 'In stock, rider ready to dispatch from Chakan',
    });
    const accepted = await factory1.acceptEmergencyResponse(alert.id, response.id);
    assert.equal(accepted.alert.status, 'accepted');

    // Factory 1 marks alert resolved
    const resolved = await factory1.updateEmergencyAlertStatus(alert.id, 'resolved');
    assert.equal(resolved.alert.status, 'resolved');

    // Buyer (customer) starts a Requirement Alert and local Seller reacts on it
    const buyerSession = await anon.login({ email: 'customer@facmart.in', password: 'Demo@1234' });
    const buyerClient = clientFor(buyerSession.accessToken);
    const localShopSession = await anon.login({ email: 'localshop@facmart.in', password: 'Demo@1234' });
    const localSellerClient = clientFor(localShopSession.accessToken);

    const { alert: buyerAlert } = await buyerClient.createEmergencyAlert({
      title: 'Need Fenner SPB 2120 V-Belt',
      machineModel: 'Crompton 10HP Compressor',
      partCode: 'FENNER-SPB2120',
      description: 'Need 2 belts urgently at Hingna MIDC Plot E-18',
      urgency: 'critical',
      lat: 21.1045,
      lng: 78.9835,
      radiusKm: 60,
      city: 'Nagpur',
      manufacturer: 'Fenner',
      requiredQuantity: 2,
      technicalSpecs: 'SPB profile, 2120 mm pitch length',
      factoryName: 'Hingna Components Unit 2',
      deliveryAddress: 'Plot E-18, Hingna MIDC',
      requiredBy: '2027-02-15T10:00:00.000Z',
      priority: 'critical',
    });
    assert.equal(buyerAlert.requiredQuantity, 2);
    assert.equal(buyerAlert.manufacturer, 'Fenner');

    const sellerVisible = await localSellerClient.listEmergencyAlerts();
    const buyerVisibleAlert = sellerVisible.items.find((a) => a.id === buyerAlert.id);
    assert.ok(buyerVisibleAlert);
    assert.equal(buyerVisibleAlert.deliveryAddress, '');
    assert.equal(buyerVisibleAlert.requiredQuantity, 2);

    const { response: sellerReaction } = await localSellerClient.respondEmergencyAlert(
      buyerAlert.id,
      {
        quotedPricePaise: 72000,
        etaMinutes: 25,
        message: '2 belts in stock at Hingna counter, rider ready',
        verifiedQuantity: 2,
        stockCondition: 'new',
        afterHoursAvailable: true,
        pickupAvailable: true,
      }
    );
    assert.equal(sellerReaction.etaMinutes, 25);
    assert.equal(sellerReaction.verifiedQuantity, 2);
    assert.equal(sellerReaction.afterHoursAvailable, true);

    const buyerReactions = await buyerClient.listEmergencyResponses(buyerAlert.id);
    assert.equal(buyerReactions.items.length, 1);
    assert.equal(buyerReactions.items[0]?.sellerPhone, undefined);
    assert.equal(buyerReactions.items[0]?.verifiedQuantity, 2);
    const acceptedBuyerAlert = await buyerClient.acceptEmergencyResponse(
      buyerAlert.id,
      sellerReaction.id
    );
    assert.equal(acceptedBuyerAlert.alert.status, 'accepted');
    const acceptedReactions = await buyerClient.listEmergencyResponses(buyerAlert.id);
    assert.ok(acceptedReactions.items[0]?.sellerPhone);

    await new Promise((r) => setTimeout(r, 20));
    const supNotifs = await supplier.listNotifications();
    assert.ok(supNotifs.items.length > 0);
  });

  it('detects refresh token replay attacks and prevents X-Forwarded-For rate-limit bypass', async () => {
    const anon = clientFor(null);
    const s1 = await anon.login({ email: 'customer@facmart.in', password: 'Demo@1234' });

    // Rotate refresh token once
    const r1 = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: s1.refreshToken }),
    });
    assert.equal(r1.status, 200);
    const s2 = (await r1.json()) as { refreshToken: string };

    // Replay old refresh token s1.refreshToken -> triggers TOKEN_REUSE_DETECTED and revokes s2.refreshToken!
    const replay = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: s1.refreshToken }),
    });
    assert.equal(replay.status, 401);

    const afterReplay = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: s2.refreshToken }),
    });
    assert.equal(afterReplay.status, 401);

    // Spoofed X-Forwarded-For header cannot bypass authLimiter (test on isolated server with limit 5)
    const rlApp = await createFacMartApp(
      loadConfig({
        nodeEnv: 'test',
        port: 0,
        trustProxy: false,
        databasePath: ':memory:',
        authRateLimitMaxRequests: 5,
      })
    );
    await new Promise<void>((resolve) => rlApp.server.listen(0, '127.0.0.1', () => resolve()));
    const rlAddr = rlApp.server.address();
    if (!rlAddr || typeof rlAddr === 'string') throw new Error('Failed to bind rl test server');
    const rlUrl = `http://127.0.0.1:${rlAddr.port}`;
    try {
      let gotRateLimited = false;
      for (let i = 0; i < 8; i += 1) {
        const res = await fetch(`${rlUrl}/api/auth/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Forwarded-For': `10.0.0.${i + 1}`,
          },
          body: JSON.stringify({ email: 'nobody@example.com', password: 'wrong' }),
        });
        if (res.status === 429) {
          gotRateLimited = true;
          break;
        }
      }
      assert.equal(gotRateLimited, true);
    } finally {
      await rlApp.close();
    }
  });

  it('disables demo payment confirmation and wildcard CORS in production config', async () => {
    assert.throws(() =>
      loadConfig({
        nodeEnv: 'production',
        authTokenSecret: 'a'.repeat(32),
        refreshTokenSecret: 'b'.repeat(32),
        paymentWebhookSecret: 'c'.repeat(32),
        corsOrigins: ['*'],
      })
    );

    const prodApp = await createFacMartApp(
      loadConfig({
        nodeEnv: 'production',
        port: 0,
        databasePath: ':memory:',
        authTokenSecret: 'a'.repeat(32),
        refreshTokenSecret: 'b'.repeat(32),
        paymentWebhookSecret: 'c'.repeat(32),
        corsOrigins: ['https://facmart.in'],
      })
    );
    await seedDevelopmentDatabase(prodApp.database);
    await new Promise<void>((resolve) => prodApp.server.listen(0, '127.0.0.1', () => resolve()));
    const addr = prodApp.server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind prod test server');
    const prodUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const prodClient = new FacMartApiClient({ baseUrl: prodUrl });
      const prodHealth = await prodClient.health();
      assert.equal(prodHealth.environment, 'production');
      assert.equal(prodHealth.demoMode, false);

      const login = await prodClient.login({ email: 'customer@facmart.in', password: 'Demo@1234' });
      const authed = new FacMartApiClient({
        baseUrl: prodUrl,
        getToken: () => login.accessToken,
      });
      await assert.rejects(
        () => authed.confirmDemoPayment({ paymentReference: 'PAY-ANY', status: 'paid' }),
        (err: any) => err.status === 403 && err.code === 'DISABLED_IN_PRODUCTION'
      );
    } finally {
      await prodApp.close();
    }

    // Production bootstrap seeds master CSV catalog only, with zero demo accounts (and respects AUTO_SEED=false)
    const cleanProdApp = await createFacMartApp(
      loadConfig({
        nodeEnv: 'production',
        port: 0,
        databasePath: ':memory:',
        authTokenSecret: 'a'.repeat(32),
        refreshTokenSecret: 'b'.repeat(32),
        paymentWebhookSecret: 'c'.repeat(32),
        corsOrigins: ['https://facmart.in'],
      })
    );
    try {
      await bootstrapDatabase(cleanProdApp.database, 'production', 'false');
      const beforeProducts = await cleanProdApp.database.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM products');
      assert.equal(Number(beforeProducts?.cnt ?? 0), 0);

      await bootstrapDatabase(cleanProdApp.database, 'production', 'true');
      const afterProducts = await cleanProdApp.database.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM products');
      const afterListings = await cleanProdApp.database.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM seller_listings');
      const activeUsers = await cleanProdApp.database.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM users WHERE is_active = 1');
      assert.equal(Number(afterProducts?.cnt ?? 0), 514);
      assert.equal(Number(afterListings?.cnt ?? 0), 514);
      assert.equal(Number(activeUsers?.cnt ?? 0), 0);

      // Even if listings are deleted (simulating a DB with existing users & products but 0 offers) and run in dev, bootstrapDatabase backfills all 514 offers
      await cleanProdApp.database.run('DELETE FROM seller_listings');
      await bootstrapDatabase(cleanProdApp.database, 'development', 'true');
      const backfilledListings = await cleanProdApp.database.get<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM seller_listings'
      );
      assert.equal(Number(backfilledListings?.cnt ?? 0), 514);
    } finally {
      await cleanProdApp.close();
    }
  });

  it('rejects invalid image uploads via magic-byte inspection and accepts valid PNG', async () => {
    const anon = clientFor(null);
    const supplierSession = await anon.login({
      email: 'supplier@facmart.in',
      password: 'Demo@1234',
    });

    const fakeRes = await fetch(`${baseUrl}/api/uploads/image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${supplierSession.accessToken}`,
      },
      body: JSON.stringify({
        imageBase64: Buffer.from('not-actually-an-image-script').toString('base64'),
      }),
    });
    assert.equal(fakeRes.status, 400);

    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const okRes = await fetch(`${baseUrl}/api/uploads/image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${supplierSession.accessToken}`,
      },
      body: JSON.stringify({ imageBase64: pngBase64 }),
    });
    assert.equal(okRes.status, 201);
    const uploaded = (await okRes.json()) as { urlPath: string };
    assert.ok(uploaded.urlPath.startsWith('/uploads/'));

    // Buyer can upload a broken-part image and attach it to a Requirement Alert, and Seller sees it
    const buyerSession = await anon.login({
      email: 'customer@facmart.in',
      password: 'Demo@1234',
    });
    const buyerClient = clientFor(buyerSession.accessToken);
    const supplierClient = clientFor(supplierSession.accessToken);

    const buyerUpload = await buyerClient.uploadImage(`data:image/png;base64,${pngBase64}`);
    assert.ok(buyerUpload.urlPath.startsWith('/uploads/'));

    const { alert: photoAlert } = await buyerClient.createEmergencyAlert({
      title: 'Need Damaged Valve Seal Replaced',
      machineModel: 'Kirloskar Press 40T',
      partCode: 'SEAL-VITON-40',
      description: 'Attached broken seal photo from Hingna shop',
      imageUrl: buyerUpload.urlPath,
      urgency: 'high',
      lat: 21.1045,
      lng: 78.9835,
      radiusKm: 60,
      city: 'Nagpur',
    });
    assert.equal(photoAlert.imageUrl, buyerUpload.urlPath);

    const sellerAlerts = await supplierClient.listEmergencyAlerts();
    const seenBySeller = sellerAlerts.items.find((a) => a.id === photoAlert.id);
    assert.equal(seenBySeller?.imageUrl, buyerUpload.urlPath);

    // Seller imports full-column product CSV including brand, category, and image_url
    const csvRes = await supplierClient.importInventoryCsv(
      [
        'name,sku,oem_code,brand,category,description,unit,gst_rate,qty,price,image_url',
        'NTN 6306 Sealed Bearing,BRG-NTN-6306,NTN-6306LLU,NTN,Bearings & Bushings,Heavy duty rotor bearing,piece,18,25,640,/parts/bearing-6205.png',
      ].join('\n')
    );
    assert.equal(csvRes.importedCount, 1);
    assert.equal(csvRes.createdCatalogCount, 1);

    const csvSearch = await anon.searchProducts({ q: 'BRG-NTN-6306' });
    assert.equal(csvSearch.items[0]?.brand, 'NTN');
    assert.equal(csvSearch.items[0]?.imageUrl, '/parts/bearing-6205.png');
    assert.equal(csvSearch.items[0]?.lowestPricePaise, 64000);
  });

  it('supports phone OTP login, rejects unregistered phones, locks brute-force OTPs, and resets forgotten passwords', async () => {
    const anon = clientFor(null);

    // Unregistered mobile number returns 404 ACCOUNT_NOT_REGISTERED so UI redirects to registration
    await assert.rejects(
      () => anon.requestLoginOtp({ phone: '9999911111', role: 'customer' }),
      (err: any) => err.status === 404 && err.code === 'ACCOUNT_NOT_REGISTERED'
    );

    // Register buyer with 10-digit mobile number (normalized to +91...)
    const reg = await anon.register({
      name: 'OTP Buyer',
      email: 'otp.buyer@example.com',
      phone: '9876501234',
      password: 'Password123',
      role: 'customer',
    });
    assert.equal(reg.user.phone, '+919876501234');

    // Request OTP for registered number
    const otpReq = await anon.requestLoginOtp({ phone: '9876501234', role: 'customer' });
    assert.equal(otpReq.sent, true);
    assert.ok(otpReq.devOtp && otpReq.devOtp.length === 6);

    // Verify OTP -> returns valid AuthSession and consumes OTP (cannot be reused)
    const otpSession = await anon.verifyLoginOtp({ phone: '9876501234', otp: otpReq.devOtp! });
    assert.equal(otpSession.user.id, reg.user.id);
    await assert.rejects(
      () => anon.verifyLoginOtp({ phone: '9876501234', otp: otpReq.devOtp! }),
      (err: any) => err.status === 401
    );

    // OTP brute-force lockout after 5 wrong attempts
    await anon.requestLoginOtp({ phone: '9876501234' });
    for (let i = 0; i < 4; i += 1) {
      await assert.rejects(
        () => anon.verifyLoginOtp({ phone: '9876501234', otp: '000000' }),
        (err: any) => err.status === 401 && err.code === 'INVALID_OTP'
      );
    }
    await assert.rejects(
      () => anon.verifyLoginOtp({ phone: '9876501234', otp: '000000' }),
      (err: any) => err.status === 429 && err.code === 'OTP_MAX_ATTEMPTS'
    );

    // Forgot password -> Reset password -> revokes old refresh token & allows login with new password
    const forgot = await anon.forgotPassword({ identifier: '9876501234' });
    assert.equal(forgot.sent, true);
    assert.ok(forgot.devOtp);

    const reset = await anon.resetPassword({
      identifier: '9876501234',
      otp: forgot.devOtp!,
      newPassword: 'NewPassword99',
    });
    assert.equal(reset.ok, true);

    // Old password fails, new password succeeds via mobile number
    await assert.rejects(
      () => anon.login({ identifier: '9876501234', password: 'Password123' }),
      (err: any) => err.status === 401
    );
    const loggedInNew = await anon.login({ identifier: '9876501234', password: 'NewPassword99' });
    assert.equal(loggedInNew.user.id, reg.user.id);

    // Old refresh token was revoked by password reset
    const refreshAfterReset = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: otpSession.refreshToken }),
    });
    assert.equal(refreshAfterReset.status, 401);
  });
});
