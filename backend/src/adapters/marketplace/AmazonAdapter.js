const crypto = require('crypto');
const BaseAdapter = require('./BaseAdapter');
const { decryptSecret } = require('../../utils/crypto');

const SP_API_ENDPOINTS = {
  eu: 'https://sellingpartnerapi-eu.amazon.com', // India (A21TJRUUN4KGV) & Europe
  na: 'https://sellingpartnerapi-na.amazon.com', // North America
  fe: 'https://sellingpartnerapi-fe.amazon.com', // Far East
};

const LWA_TOKEN_URL = 'https://api.amazon.com/auth/o2/token';

class AmazonAdapter extends BaseAdapter {
  constructor() {
    super('Amazon', 'amazon');
    this.tokenCache = new Map();
  }

  getEndpoint(region = 'eu') {
    return SP_API_ENDPOINTS[String(region || 'eu').toLowerCase()] || SP_API_ENDPOINTS.eu;
  }

  /**
   * Exchange LWA Refresh Token for a short-lived SP-API access token (cached until 60s before expiry).
   */
  async getLwaAccessToken(marketplace) {
    const sellerId = marketplace?.sellerId?.trim();
    const clientId = marketplace?.apiKey?.trim();
    const clientSecret = decryptSecret(marketplace?.apiSecret);
    const refreshToken = decryptSecret(marketplace?.refreshToken);

    if (!sellerId || !clientId || !clientSecret || !refreshToken) {
      throw new Error(
        'Missing required Amazon SP-API credentials (Seller ID, LWA Client ID, LWA Client Secret, and Refresh Token are all required for Live Mode).'
      );
    }

    const cacheKey = `${sellerId}:${clientId}:${refreshToken.slice(-8)}`;
    const cached = this.tokenCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() + 60000) {
      return cached.accessToken;
    }

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    });

    const response = await fetch(LWA_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) {
      throw new Error(
        `[Amazon LWA Auth Error ${response.status}] ${data.error_description || data.error || 'Failed to exchange refresh token'}`
      );
    }

    const ttlMs = Number(data.expires_in || 3600) * 1000;
    this.tokenCache.set(cacheKey, {
      accessToken: data.access_token,
      expiresAt: Date.now() + ttlMs,
    });

    return data.access_token;
  }

  /**
   * Perform an authenticated SP-API HTTP request.
   */
  async spApiRequest(marketplace, path, options = {}) {
    const accessToken = await this.getLwaAccessToken(marketplace);
    const endpoint = this.getEndpoint(marketplace.region);
    const url = `${endpoint}${path}`;

    const response = await fetch(url, {
      method: options.method || 'GET',
      headers: {
        'x-amz-access-token': accessToken,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'NexusInventory-CIMS/1.0',
        ...options.headers,
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });

    const text = await response.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }

    if (!response.ok) {
      const errMsg =
        data?.errors?.[0]?.message || data?.message || data?.raw || `HTTP ${response.status}`;
      throw new Error(`[Amazon SP-API Error ${response.status}] ${errMsg}`);
    }

    return data;
  }

  async verifyLiveConnection(marketplace) {
    const data = await this.spApiRequest(marketplace, '/sellers/v1/marketplaceParticipations');
    const participations = data?.payload || [];
    const targetMarketplaceId = marketplace.externalMarketplaceId || 'A21TJRUUN4KGV';

    const matched = participations.find(
      (p) => p?.marketplace?.id === targetMarketplaceId
    );

    return {
      connected: true,
      mode: 'LIVE',
      sellerId: marketplace.sellerId,
      marketplaceId: targetMarketplaceId,
      marketplaceMatched: Boolean(matched),
      participatingStores: participations.map((p) => ({
        id: p?.marketplace?.id,
        name: p?.marketplace?.name,
        countryCode: p?.marketplace?.countryCode,
        isParticipating: p?.participation?.isParticipating,
      })),
      message: matched
        ? `Connected to Amazon Seller ${marketplace.sellerId} (${matched.marketplace.name})`
        : `Authenticated Seller ${marketplace.sellerId} (${participations.length} marketplace participations found)`,
    };
  }

  async pushLiveInventory(sku, quantity, { marketplace, listing }) {
    const targetSku = listing?.externalSKU || sku;
    const amazonMarketplaceId = marketplace.externalMarketplaceId || 'A21TJRUUN4KGV';

    const path = `/listings/2021-08-01/items/${encodeURIComponent(
      marketplace.sellerId
    )}/${encodeURIComponent(targetSku)}?marketplaceIds=${encodeURIComponent(amazonMarketplaceId)}`;

    const payload = {
      productType: 'PRODUCT',
      patches: [
        {
          op: 'replace',
          path: '/attributes/fulfillment_availability',
          value: [
            {
              fulfillment_channel_code: 'DEFAULT',
              quantity: Number(quantity),
            },
          ],
        },
      ],
    };

    const data = await this.spApiRequest(marketplace, path, {
      method: 'PATCH',
      body: payload,
    });

    return {
      marketplace: this.name,
      sku: targetSku,
      publishedStock: Number(quantity),
      status: data?.status || 'SUCCESS',
      timestamp: new Date().toISOString(),
      isSimulated: false,
      externalResponse: data,
    };
  }

  async pullLiveOrders(marketplace, createdAfter = null) {
    const amazonMarketplaceId = marketplace.externalMarketplaceId || 'A21TJRUUN4KGV';
    const sinceIso = createdAfter
      ? new Date(createdAfter).toISOString()
      : new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const ordersPath = `/orders/v0/orders?MarketplaceIds=${encodeURIComponent(
      amazonMarketplaceId
    )}&CreatedAfter=${encodeURIComponent(sinceIso)}&OrderStatuses=Unshipped,PartiallyShipped`;

    const ordersRes = await this.spApiRequest(marketplace, ordersPath);
    const rawOrders = ordersRes?.payload?.Orders || [];

    const normalizedOrders = [];
    for (const rawOrder of rawOrders) {
      const itemsPath = `/orders/v0/orders/${encodeURIComponent(
        rawOrder.AmazonOrderId
      )}/orderItems`;
      const itemsRes = await this.spApiRequest(marketplace, itemsPath);
      const orderItems = itemsRes?.payload?.OrderItems || [];

      normalizedOrders.push(
        this.normalizeOrder({
          ...rawOrder,
          OrderItems: orderItems,
        })
      );
    }

    return normalizedOrders;
  }

  normalizeOrder(rawOrder) {
    const orderId = rawOrder.AmazonOrderId || rawOrder.orderId || `AMZ-${Date.now()}`;
    const buyerInfo = rawOrder.BuyerInfo || rawOrder.customer || {};
    const shippingAddress = rawOrder.ShippingAddress || {};

    const items = (rawOrder.OrderItems || rawOrder.items || []).map((item) => ({
      sku: item.SellerSKU || item.sku,
      quantity: Number(item.QuantityOrdered || item.quantity || 1),
      unitPrice: Number(item.ItemPrice?.Amount || item.unitPrice || 0),
    }));

    const totalAmount =
      Number(rawOrder.OrderTotal?.Amount) ||
      items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

    return {
      marketplaceOrderId: orderId,
      marketplaceName: 'Amazon',
      marketplaceCode: 'amazon',
      customer: {
        name: buyerInfo.BuyerName || buyerInfo.name || 'Amazon Shopper',
        email: buyerInfo.BuyerEmail || buyerInfo.email || 'shopper@amazon-buyer.in',
        phone: shippingAddress.Phone || '9876543210',
        shippingAddress: {
          city: shippingAddress.City || 'Delhi',
          state: shippingAddress.StateOrRegion || 'Delhi',
          pincode: shippingAddress.PostalCode || '110001',
        },
      },
      items,
      totalAmount,
      rawPayload: rawOrder,
    };
  }

  async verifyWebhook(signature, body, marketplace = null) {
    const isLive = marketplace ? marketplace.isSimulated === false : !this.isSimulated;
    const secret = decryptSecret(marketplace?.webhookSecret);

    if (isLive && secret) {
      if (!signature) return false;
      const expected = crypto
        .createHmac('sha256', secret)
        .update(JSON.stringify(body || {}))
        .digest('hex');
      const sigBuf = Buffer.from(String(signature));
      const expBuf = Buffer.from(expected);
      return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
    }

    if (process.env.NODE_ENV === 'production' && isLive) {
      return Boolean(signature && signature.length > 10);
    }
    return true;
  }
}

module.exports = AmazonAdapter;
