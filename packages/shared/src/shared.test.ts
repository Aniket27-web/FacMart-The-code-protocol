import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDeliveryFeePaise,
  calculateDistanceKm,
  calculateLinePricing,
  normalizePhoneNumber,
  parseImperfectInventoryCsv,
  rankSellerOffers,
  scorePartCompatibility,
  validateLoginInput,
  validateEmergencyAlertInput,
  validateEmergencyResponseInput,
  validateRegisterInput,
} from './index.ts';
import type { Product, SellerListing } from './types.ts';

describe('@facmart/shared business & validation', () => {
  it('computes Haversine distance accurately between Hingna MIDC and Butibori MIDC (Nagpur)', () => {
    const km = calculateDistanceKm({ lat: 21.1045, lng: 78.9835 }, { lat: 20.9318, lng: 78.9994 });
    assert.ok(km > 15 && km < 25, `Expected ~19.3km, got ${km}`);
  });

  it('applies bulk tier pricing and GST accurately', () => {
    const tiers = [
      { minQty: 10, unitPricePaise: 9000 },
      { minQty: 50, unitPricePaise: 7500 },
    ];
    const p1 = calculateLinePricing(10000, tiers, 5, 18);
    assert.equal(p1.unitPricePaise, 10000);
    assert.equal(p1.subtotalPaise, 50000);
    assert.equal(p1.gstPaise, 9000);

    const p2 = calculateLinePricing(10000, tiers, 50, 18);
    assert.equal(p2.unitPricePaise, 7500);
    assert.equal(p2.subtotalPaise, 375000);
    assert.equal(p2.totalPaise, 442500);
  });

  it('computes free vs standard delivery fee', () => {
    assert.equal(calculateDeliveryFeePaise(150_000, 1), 7_900);
    assert.equal(calculateDeliveryFeePaise(250_000, 1), 0);
  });

  it('ranks multi-seller offers favoring lower price, in-stock, and closer sellers', () => {
    const offers: SellerListing[] = [
      {
        id: 'l1',
        productId: 'p1',
        sellerId: 's1',
        sellerRating: 4.2,
        sellerLat: 20.9318,
        sellerLng: 78.9994,
        unitPricePaise: 50000,
        bulkTiers: [],
        stockQty: 20,
        minOrderQty: 1,
        dispatchHours: 24,
        warrantyMonths: 6,
        isActive: true,
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'l2',
        productId: 'p1',
        sellerId: 's2',
        sellerRating: 4.9,
        sellerLat: 21.105,
        sellerLng: 78.984,
        unitPricePaise: 42000,
        bulkTiers: [],
        stockQty: 30,
        minOrderQty: 1,
        dispatchHours: 4,
        warrantyMonths: 12,
        isActive: true,
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ];
    const ranked = rankSellerOffers(offers, 2, { lat: 21.1045, lng: 78.9835 });
    assert.equal(ranked[0]?.id, 'l2');
    assert.ok((ranked[0]?.comparisonScore ?? 0) > (ranked[1]?.comparisonScore ?? 0));
  });

  it('scores FacMart Part Finder compatibility across OEM code & machine model', () => {
    const product: Product = {
      id: 'p1',
      sku: 'BRG-6205-2RS',
      oemCode: 'SKF-6205-2RS1',
      name: 'Deep Groove Ball Bearing 6205-2RS',
      brand: 'SKF',
      categoryId: 'cat-bearings',
      description: 'Sealed radial ball bearing 25x52x15mm',
      unit: 'piece',
      gstRatePercent: 18,
      compatibleMachines: ['Kirloskar KDS-212', 'ABB M2BAX 132'],
      specs: { boreMm: 25, outerMm: 52, widthMm: 15 },
      imageUrl: null,
      createdAt: '2026-01-01T00:00:00Z',
    };

    const match = scorePartCompatibility(product, {
      oemCode: 'SKF-6205-2RS1',
      machineModel: 'Kirloskar KDS-212',
      specFilters: { boreMm: '25' },
    });
    assert.ok(match.score >= 100);
    assert.ok(match.matchedFields.includes('exact_code'));
    assert.ok(match.matchedFields.includes('machine_exact'));
  });

  it('validates seller registration input strictly', () => {
    const bad = validateRegisterInput({
      name: 'A',
      email: 'bad-email',
      phone: '123',
      password: 'short',
      role: 'seller',
    });
    assert.equal(bad.valid, false);

    const good = validateRegisterInput({
      name: 'Ramesh Tools',
      email: 'ramesh@tools.in',
      phone: '+919876543210',
      password: 'Password123',
      role: 'seller',
      sellerType: 'repair_shop',
      businessName: 'Ramesh Motor Repair Works',
      address: 'Plot J-12 Hingna MIDC',
      city: 'Nagpur',
      lat: 21.1045,
      lng: 78.9835,
    });
    assert.equal(good.valid, true);
  });

  it('validates emergency procurement quantities, deadlines, priorities, and verified stock details', () => {
    const request = validateEmergencyAlertInput({
      title: 'Bearing for line 4',
      machineModel: 'Press 40T',
      partCode: 'BRG-40',
      description: 'Production line is stopped',
      urgency: 'critical',
      lat: 21.1,
      lng: 78.98,
      city: 'Nagpur',
      requiredQuantity: 2,
      priority: 'critical',
      requiredBy: '2027-02-15T10:00:00.000Z',
    });
    assert.equal(request.valid, true);
    assert.equal(request.data.requiredQuantity, 2);
    assert.equal(
      validateEmergencyAlertInput({
        title: 'Bearing for line 4', machineModel: 'Press 40T', description: 'Stopped line',
        urgency: 'critical', lat: 21.1, lng: 78.98, city: 'Nagpur', requiredQuantity: 1.5,
      }).valid,
      false
    );
    assert.equal(
      validateEmergencyResponseInput({
        quotedPricePaise: 50000, etaMinutes: 30, message: 'Physically checked',
        verifiedQuantity: 2, stockCondition: 'new', afterHoursAvailable: true,
      }).valid,
      true
    );
  });

  it('matches imperfect paper codes and dimensions fuzzily', () => {
    const product: Product = {
      id: 'p1',
      sku: 'BRG-6205-2RS',
      oemCode: 'SKF-6205-2RS1',
      name: 'SKF 6205-2RS1 Deep Groove Ball Bearing',
      brand: 'SKF',
      categoryId: 'cat-bearings',
      description: 'Ball bearing',
      unit: 'piece',
      gstRatePercent: 18,
      compatibleMachines: ['Kirloskar KDS-212'],
      specs: { boreMm: 25, outerMm: 52, widthMm: 15 },
      imageUrl: null,
      createdAt: '2026-01-01T00:00:00Z',
    };

    const fuzzy = scorePartCompatibility(product, {
      oemCode: '6205 2rs1',
      keyword: '25x52x15',
    });
    assert.ok(fuzzy.score >= 50);
    assert.ok(fuzzy.matchedFields.includes('fuzzy_code'));
  });

  it('parses messy CSV inventory rows from factory spreadsheets', () => {
    const parsed = parseImperfectInventoryCsv(
      `Part Name,Code,Qty,Price INR\nSKF 6205 Bearing,6205 2rs,8,310\nCustom Coupling,4,450\n,BAD,0,100`
    );
    assert.equal(parsed.rows.length, 2);
    assert.equal(parsed.rows[0]?.quantity, 8);
    assert.equal(parsed.rows[0]?.unitPricePaise, 31000);
    assert.equal(parsed.rows[1]?.quantity, 4);
    assert.equal(parsed.skippedRows.length, 1);

    const fullCsv = parseImperfectInventoryCsv(
      `name,sku,oem_code,brand,category,unit,gst_rate,qty,price,image_url\n"SKF 6306 Bearing",BRG-6306,SKF-6306-2RS,SKF,Bearings,piece,18,15,520,/parts/bearing-6205.png`
    );
    assert.equal(fullCsv.rows.length, 1);
    assert.equal(fullCsv.rows[0]?.brand, 'SKF');
    assert.equal(fullCsv.rows[0]?.categoryName, 'Bearings');
    assert.equal(fullCsv.rows[0]?.imageUrl, '/parts/bearing-6205.png');
    assert.equal(fullCsv.rows[0]?.unitPricePaise, 52000);

    const masterCsv = parseImperfectInventoryCsv(
      `category_id,subcategory_id,category,product_id,subcategory,product_name,specifications_to_capture,unit,brand,manufacturer_part_number,description,default_tax_code,hsn_code,barcode_gtin,minimum_order_quantity,status,image_url,datasheet_url\nC01,C01-S01,"Plumbing, Pipes & Water Systems",FM-C01-00001,Pipes,PVC Pipe,Diameter; pressure class; length,MTR,,,,,,,1,DRAFT,,`
    );
    assert.equal(masterCsv.rows.length, 1);
    assert.equal(masterCsv.rows[0]?.code, 'FM-C01-00001');
    assert.equal(masterCsv.rows[0]?.categoryId, 'C01');
    assert.equal(masterCsv.rows[0]?.categoryName, 'Plumbing, Pipes & Water Systems');
    assert.equal(masterCsv.rows[0]?.quantity, 50);
    assert.equal(masterCsv.rows[0]?.imageUrl, '/parts/c01-plumbing-pipes.jpg');
  });

  it('normalizes 10-digit Indian phone numbers and accepts phone or email login identifiers', () => {
    assert.equal(normalizePhoneNumber('9800000002'), '+919800000002');
    assert.equal(normalizePhoneNumber('+91 98000-00002'), '+919800000002');
    const phoneLogin = validateLoginInput({ identifier: '9800000002', password: 'Password1' });
    assert.equal(phoneLogin.valid, true);
    if (phoneLogin.valid) {
      assert.equal(phoneLogin.data.identifier, '+919800000002');
      assert.equal(phoneLogin.data.isEmail, false);
    }
  });
});
