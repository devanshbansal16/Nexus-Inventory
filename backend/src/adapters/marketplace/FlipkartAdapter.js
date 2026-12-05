const crypto = require('crypto');
const BaseAdapter = require('./BaseAdapter');
const { decryptSecret } = require('../../utils/crypto');

const FLIPKART_TOKEN_URL =
  'https://api.flipkart.net/oauth-service/oauth/token?grant_type=client_credentials&scope=Seller_Api';
const FLIPKART_API_BASE = 'https://api.flipkart.net/sellers';

class FlipkartAdapter extends BaseAdapter {
  constructor() {
    super('Flipkart', 'flipkart');
    this.tokenCache = new Map();
  }

  /**
   * Exchange Flipkart App ID & App Secret for a Bearer token.
   */
  async getFlipkartAccessToken(marketplace) {
    const appId = marketplace?.apiKey?.trim();
    const appSecret = decryptSecret(marketplace?.apiSecret);

    if (!appId || !appSecret) {
      throw new Error(
        'Missing required Flipkart Seller API credentials (Flipkart App ID and App Secret are required for Live Mode).'
      );
    }

    const cacheKey = `${appId}:${appSecret.slice(-6)}`;
    const cached = this.tokenCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() + 60000) {
      return cached.accessToken;
    }

    const basicAuth = Buffer.from(`${appId}:${appSecret}`).toString('base64');
    const response = await fetch(FLIPKART_TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        Accept: 'application/json',
      },
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) {
      throw new Error(
        `[Flipkart OAuth Error ${response.status}] ${data.error_description || data.error || 'Failed to obtain Flipkart access token'}`
      );
    }

    const ttlMs = Number(data.expires_in || 3600) * 1000;
    this.tokenCache.set(cacheKey, {
      accessToken: data.access_token,
      expiresAt: Date.now() + ttlMs,
    });

    return data.access_token;
  }

  async flipkartRequest(marketplace, path, options = {}) {
    const accessToken = await this.getFlipkartAccessToken(marketplace);
    const url = `${FLIPKART_API_BASE}${path}`;

    const response = await fetch(url, {
      method: options.method || 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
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
      const errMsg = data?.message || data?.error || data?.raw || `HTTP ${response.status}`;
      throw new Error(`[Flipkart Seller API Error ${response.status}] ${errMsg}`);
    }

    return data;
  }

  async verifyLiveConnection(marketplace) {
    await this.getFlipkartAccessToken(marketplace);
    return {
      connected: true,
      mode: 'LIVE',
      sellerId: marketplace.sellerId || marketplace.apiKey,
      locationId: marketplace.locationId || '',
      message: `Authenticated Flipkart Seller API App (${marketplace.apiKey})`,
    };
  }

  async pushLiveInventory(sku, quantity, { marketplace, listing }) {
    const targetSku = listing?.externalSKU || sku;
    const locationId = marketplace.locationId || 'LOC1';

    const entry = {
      locations: [
        {
          id: locationId,
          inventory: Number(quantity),
        },
      ],
    };
    if (listing?.externalProductId) {
      entry.product_id = listing.externalProductId;
    }

    const data = await this.flipkartRequest(marketplace, '/listings/v3/update/inventory', {
      method: 'POST',
      body: { [targetSku]: entry },
    });

    return {
      marketplace: this.name,
      sku: targetSku,
      publishedStock: Number(quantity),
      status: 'SUCCESS',
      timestamp: new Date().toISOString(),
      isSimulated: false,
      externalResponse: data,
    };
  }

  async pullLiveOrders(marketplace, createdAfter = null) {
    const fromDate = createdAfter
      ? new Date(createdAfter).toISOString()
      : new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const toDate = new Date().toISOString();

    const data = await this.flipkartRequest(marketplace, '/v3/shipments/filter', {
      method: 'POST',
      body: {
        filter: {
          type: 'preDispatch',
          states: ['APPROVED'],
          orderDate: { fromDate, toDate },
        },
      },
    });

    const shipments = data?.shipments || [];
    return shipments.map((shipment) =>
      this.normalizeOrder({
        orderId: shipment.shipmentId || shipment.orderId,
        orderItems: shipment.orderItems || [],
        deliveryAddress: shipment.deliveryAddress || {},
      })
    );
  }

  normalizeOrder(rawOrder) {
    const orderId = rawOrder.orderId || rawOrder.flipkartOrderId || `FLP-${Date.now()}`;
    const customer = rawOrder.customer || rawOrder.deliveryAddress || {};

    const items = (rawOrder.orderItems || rawOrder.items || []).map((item) => ({
      sku: item.sku || item.fsn || item.sellerSku,
      quantity: Number(item.quantity || item.quantityOrdered || 1),
      unitPrice: Number(item.sellingPrice || item.price || item.unitPrice || 0),
    }));

    const totalAmount =
      Number(rawOrder.totalPrice) ||
      items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

    return {
      marketplaceOrderId: orderId,
      marketplaceName: 'Flipkart',
      marketplaceCode: 'flipkart',
      customer: {
        name: customer.name || customer.contactName || 'Flipkart Buyer',
        email: customer.email || 'customer@flipkart-user.in',
        phone: customer.phone || '9876543211',
        shippingAddress: {
          city: customer.city || 'Mumbai',
          state: customer.state || 'Maharashtra',
          pincode: customer.pincode || customer.postalCode || '400001',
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

    return true;
  }
}

module.exports = FlipkartAdapter;
