const { Marketplace, MarketplaceListing, Product } = require('../models');
const ApiError = require('../utils/ApiError');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../middleware/asyncHandler');
const syncService = require('../services/sync.service');
const orderService = require('../services/order.service');
const { getAdapter } = require('../adapters/marketplace');
const { encryptSecret, maskSecret } = require('../utils/crypto');

function sanitizeMarketplace(mp) {
  const obj = mp.toObject ? mp.toObject() : { ...mp };
  const hasApiSecret = Boolean(obj.apiSecret);
  const hasRefreshToken = Boolean(obj.refreshToken);
  const hasWebhookSecret = Boolean(obj.webhookSecret);

  const apiSecretPreview = maskSecret(obj.apiSecret);
  const refreshTokenPreview = maskSecret(obj.refreshToken);
  const webhookSecretPreview = maskSecret(obj.webhookSecret);

  delete obj.apiSecret;
  delete obj.refreshToken;
  delete obj.webhookSecret;

  return {
    ...obj,
    adapterType: obj.adapterType || inferAdapterType(obj.code),
    hasApiSecret,
    hasRefreshToken,
    hasWebhookSecret,
    apiSecretPreview,
    refreshTokenPreview,
    webhookSecretPreview,
  };
}

function inferAdapterType(code) {
  const lower = String(code || '').toLowerCase();
  if (lower.startsWith('amazon')) return 'amazon';
  if (lower.startsWith('flipkart')) return 'flipkart';
  if (lower.startsWith('meesho')) return 'meesho';
  if (lower.startsWith('shopify')) return 'shopify';
  return 'generic';
}

const getMarketplaces = asyncHandler(async (req, res) => {
  const marketplaces = await Marketplace.find().sort({ createdAt: 1 });

  const enriched = await Promise.all(
    marketplaces.map(async (mp) => {
      const listings = await MarketplaceListing.find({ marketplaceId: mp._id });
      return {
        ...sanitizeMarketplace(mp),
        totalListings: listings.length,
        inSyncCount: listings.filter((l) => l.syncStatus === 'IN_SYNC').length,
        failedCount: listings.filter((l) => l.syncStatus === 'FAILED').length,
      };
    })
  );

  return new ApiResponse(200, 'Marketplaces fetched', enriched).send(res, 200);
});

const getMarketplaceById = asyncHandler(async (req, res) => {
  const marketplace = await Marketplace.findById(req.params.id);
  if (!marketplace) throw new ApiError(404, 'Marketplace not found');

  const listings = await MarketplaceListing.find({ marketplaceId: marketplace._id }).populate(
    'productId'
  );

  return new ApiResponse(200, 'Marketplace details', {
    marketplace: sanitizeMarketplace(marketplace),
    listings,
  }).send(res, 200);
});

const createMarketplace = asyncHandler(async (req, res) => {
  const {
    name,
    code,
    adapterType,
    isSimulated,
    sellerId,
    externalMarketplaceId,
    region,
    locationId,
    apiKey,
    apiSecret,
    refreshToken,
    webhookSecret,
    settings,
  } = req.body;

  if (!name || !code) {
    throw new ApiError(400, 'Marketplace name and code are required');
  }

  const normalizedCode = String(code).toLowerCase().trim();
  const existing = await Marketplace.findOne({ code: normalizedCode });
  if (existing) throw new ApiError(400, `Marketplace ${code} already registered`);

  const liveMode = isSimulated === false;

  const marketplace = new Marketplace({
    name: String(name).trim(),
    code: normalizedCode,
    adapterType: adapterType || inferAdapterType(normalizedCode),
    isSimulated: !liveMode,
    sellerId: sellerId ? String(sellerId).trim() : '',
    externalMarketplaceId: externalMarketplaceId ? String(externalMarketplaceId).trim() : '',
    region: region ? String(region).toLowerCase() : 'eu',
    locationId: locationId ? String(locationId).trim() : '',
    apiKey: apiKey ? String(apiKey).trim() : '',
    apiSecret: encryptSecret(apiSecret),
    refreshToken: encryptSecret(refreshToken),
    webhookSecret: encryptSecret(webhookSecret),
    settings,
  });

  await marketplace.save();

  // Automatically create listings for all active products
  const products = await Product.find({ isActive: true });
  const listings = products.map((prod) => ({
    productId: prod._id,
    marketplaceId: marketplace._id,
    internalSKU: prod.sku,
    externalSKU: liveMode ? prod.sku : `${marketplace.code.toUpperCase()}-${prod.sku}`,
    externalProductId: `${marketplace.code.toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`,
    channelAllocatedStock: prod.stock?.availableStock || 0,
    lastPublishedStock: prod.stock?.availableStock || 0,
    syncStatus: liveMode ? 'PENDING' : 'IN_SYNC',
    lastSyncedAt: liveMode ? null : new Date(),
  }));

  if (listings.length > 0) {
    await MarketplaceListing.insertMany(listings);
  }

  return new ApiResponse(201, 'Marketplace registered', sanitizeMarketplace(marketplace)).send(
    res,
    201
  );
});

const updateMarketplaceCredentials = asyncHandler(async (req, res) => {
  const marketplace = await Marketplace.findById(req.params.id);
  if (!marketplace) throw new ApiError(404, 'Marketplace not found');

  const {
    name,
    adapterType,
    isSimulated,
    sellerId,
    externalMarketplaceId,
    region,
    locationId,
    apiKey,
    apiSecret,
    refreshToken,
    webhookSecret,
    safetyBufferPercentage,
    autoSync,
  } = req.body;

  if (name !== undefined && String(name).trim()) marketplace.name = String(name).trim();
  if (adapterType !== undefined) marketplace.adapterType = String(adapterType).toLowerCase();
  if (isSimulated !== undefined) marketplace.isSimulated = Boolean(isSimulated);
  if (sellerId !== undefined) marketplace.sellerId = String(sellerId).trim();
  if (externalMarketplaceId !== undefined) {
    marketplace.externalMarketplaceId = String(externalMarketplaceId).trim();
  }
  if (region !== undefined) marketplace.region = String(region).toLowerCase();
  if (locationId !== undefined) marketplace.locationId = String(locationId).trim();
  if (apiKey !== undefined) marketplace.apiKey = String(apiKey).trim();

  // Only overwrite encrypted secrets if a new non-empty value was supplied
  if (apiSecret && String(apiSecret).trim()) {
    marketplace.apiSecret = encryptSecret(String(apiSecret).trim());
  }
  if (refreshToken && String(refreshToken).trim()) {
    marketplace.refreshToken = encryptSecret(String(refreshToken).trim());
  }
  if (webhookSecret && String(webhookSecret).trim()) {
    marketplace.webhookSecret = encryptSecret(String(webhookSecret).trim());
  }

  if (safetyBufferPercentage !== undefined) {
    marketplace.settings.safetyBufferPercentage = Math.max(
      0,
      Math.min(50, Number(safetyBufferPercentage) || 0)
    );
  }
  if (autoSync !== undefined) {
    marketplace.settings.autoSync = Boolean(autoSync);
  }

  marketplace.lastError = '';
  if (marketplace.status === 'ERROR') {
    marketplace.status = 'CONNECTED';
  }

  await marketplace.save();

  return new ApiResponse(
    200,
    `${marketplace.name} configuration updated`,
    sanitizeMarketplace(marketplace)
  ).send(res, 200);
});

const testMarketplaceConnection = asyncHandler(async (req, res) => {
  const marketplace = await Marketplace.findById(req.params.id);
  if (!marketplace) throw new ApiError(404, 'Marketplace not found');

  const adapter = getAdapter(marketplace.code, marketplace.adapterType);

  try {
    const result = await adapter.testConnection(marketplace);
    marketplace.status = 'CONNECTED';
    marketplace.lastError = '';
    await marketplace.save();

    return new ApiResponse(200, result.message || 'Connection verified', result).send(res, 200);
  } catch (err) {
    marketplace.status = 'ERROR';
    marketplace.lastError = err.message;
    await marketplace.save();
    throw new ApiError(400, `Connection test failed: ${err.message}`);
  }
});

const pullMarketplaceOrders = asyncHandler(async (req, res) => {
  const marketplace = await Marketplace.findById(req.params.id);
  if (!marketplace) throw new ApiError(404, 'Marketplace not found');

  if (marketplace.isSimulated !== false) {
    throw new ApiError(
      400,
      `${marketplace.name} is in Simulation Mode. Switch it to Live API Mode with valid credentials to pull real orders.`
    );
  }

  const adapter = getAdapter(marketplace.code, marketplace.adapterType);
  const { createdAfter } = req.body || {};

  let pulledOrders = [];
  try {
    pulledOrders = await adapter.fetchRecentOrders(marketplace, createdAfter);
  } catch (err) {
    marketplace.lastError = err.message;
    await marketplace.save();
    throw new ApiError(400, `Failed to fetch live orders: ${err.message}`);
  }

  const processed = [];
  const skipped = [];
  const errors = [];

  for (const ord of pulledOrders) {
    try {
      const result = await orderService.processIncomingOrder({
        marketplaceId: marketplace._id,
        marketplaceOrderId: ord.marketplaceOrderId,
        customer: ord.customer,
        items: ord.items,
        totalAmount: ord.totalAmount,
        idempotencyKey: `${marketplace.code}-${ord.marketplaceOrderId}`,
      });

      if (result.isDuplicate) {
        skipped.push(ord.marketplaceOrderId);
      } else {
        processed.push(result.order.orderId);
        for (const item of result.order.items) {
          syncService
            .syncProductToAllMarketplaces(item.productId, marketplace._id)
            .catch((e) => console.error('[PullOrders] Sync error:', e.message));
        }
      }
    } catch (err) {
      errors.push({ marketplaceOrderId: ord.marketplaceOrderId, error: err.message });
    }
  }

  marketplace.settings.lastSyncAt = new Date();
  marketplace.lastError = '';
  await marketplace.save();

  return new ApiResponse(
    200,
    `Fetched ${pulledOrders.length} live order(s): ${processed.length} imported, ${skipped.length} duplicate(s), ${errors.length} error(s)`,
    {
      fetchedCount: pulledOrders.length,
      importedOrderIds: processed,
      duplicateOrderIds: skipped,
      errors,
    }
  ).send(res, 200);
});

const updateMarketplaceStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  const marketplace = await Marketplace.findByIdAndUpdate(
    req.params.id,
    { status },
    { new: true }
  );
  if (!marketplace) throw new ApiError(404, 'Marketplace not found');

  return new ApiResponse(200, 'Marketplace status updated', sanitizeMarketplace(marketplace)).send(
    res,
    200
  );
});

const connectMarketplace = asyncHandler(async (req, res) => {
  const marketplace = await Marketplace.findByIdAndUpdate(
    req.params.id,
    { status: 'CONNECTED', 'settings.lastSyncAt': new Date() },
    { new: true }
  );
  if (!marketplace) throw new ApiError(404, 'Marketplace not found');

  return new ApiResponse(
    200,
    'Marketplace connected successfully',
    sanitizeMarketplace(marketplace)
  ).send(res, 200);
});

const syncMarketplace = asyncHandler(async (req, res) => {
  const marketplace = await Marketplace.findById(req.params.id);
  if (!marketplace) throw new ApiError(404, 'Marketplace not found');

  const products = await Product.find({ isActive: true });
  const results = [];

  for (const prod of products) {
    const resList = await syncService.syncProductToAllMarketplaces(
      prod._id,
      null,
      marketplace._id
    );
    results.push({ sku: prod.sku, resList });
  }

  marketplace.settings.lastSyncAt = new Date();
  await marketplace.save();

  return new ApiResponse(200, `Synchronized all products to ${marketplace.name}`, results).send(
    res,
    200
  );
});

const getMarketplaceListings = asyncHandler(async (req, res) => {
  const marketplace = await Marketplace.findById(req.params.id);
  if (!marketplace) throw new ApiError(404, 'Marketplace not found');

  // Ensure every active product has a listing entry so the user can map SKUs easily
  const products = await Product.find({ isActive: true });
  const existingListings = await MarketplaceListing.find({ marketplaceId: marketplace._id });
  const existingProductIds = new Set(existingListings.map((l) => String(l.productId)));

  const missingListings = products
    .filter((p) => !existingProductIds.has(String(p._id)))
    .map((p) => ({
      productId: p._id,
      marketplaceId: marketplace._id,
      internalSKU: p.sku,
      externalSKU:
        marketplace.isSimulated === false
          ? p.sku
          : `${marketplace.code.toUpperCase()}-${p.sku}`,
      externalProductId: `${marketplace.code.toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`,
      channelAllocatedStock: 0,
      lastPublishedStock: 0,
      syncStatus: 'PENDING',
    }));

  if (missingListings.length > 0) {
    await MarketplaceListing.insertMany(missingListings);
  }

  const listings = await MarketplaceListing.find({ marketplaceId: req.params.id }).populate(
    'productId'
  );
  return new ApiResponse(200, 'Marketplace listings', listings).send(res, 200);
});

const updateListingMapping = asyncHandler(async (req, res) => {
  const { externalSKU, externalProductId } = req.body;
  const listing = await MarketplaceListing.findOne({
    _id: req.params.listingId,
    marketplaceId: req.params.id,
  });

  if (!listing) throw new ApiError(404, 'Marketplace listing not found');

  if (externalSKU !== undefined && String(externalSKU).trim()) {
    listing.externalSKU = String(externalSKU).trim();
  }
  if (externalProductId !== undefined) {
    listing.externalProductId = String(externalProductId).trim();
  }
  listing.syncStatus = 'PENDING';
  await listing.save();

  const populated = await MarketplaceListing.findById(listing._id).populate('productId');
  return new ApiResponse(200, 'SKU mapping updated', populated).send(res, 200);
});

// Chaos test endpoint: toggle simulated failure on marketplace adapter
const toggleSimulatedFailure = asyncHandler(async (req, res) => {
  const marketplace = await Marketplace.findById(req.params.id);
  if (!marketplace) throw new ApiError(404, 'Marketplace not found');

  const { failNext } = req.body;
  const adapter = getAdapter(marketplace.code, marketplace.adapterType);
  adapter.setSimulatedFailure(Boolean(failNext));

  return new ApiResponse(
    200,
    `Simulated failure for ${marketplace.name} set to ${Boolean(failNext)}`
  ).send(res, 200);
});

module.exports = {
  getMarketplaces,
  getMarketplaceById,
  createMarketplace,
  updateMarketplaceCredentials,
  testMarketplaceConnection,
  pullMarketplaceOrders,
  updateMarketplaceStatus,
  connectMarketplace,
  syncMarketplace,
  getMarketplaceListings,
  updateListingMapping,
  toggleSimulatedFailure,
};
