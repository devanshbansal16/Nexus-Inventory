const crypto = require('crypto');
const { encryptSecret, decryptSecret, maskSecret } = require('../src/utils/crypto');
const { getAdapter } = require('../src/adapters/marketplace');
const webhookRoutes = require('../src/routes/webhook.routes');

describe('Credential Encryption & Live Marketplace Adapters', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('encryptSecret / decryptSecret round-trips AES-256-GCM secrets and masks previews', () => {
    const raw = 'Atzr|IwEBIA_example_secret_token_9876';
    const encrypted = encryptSecret(raw);

    expect(encrypted).toMatch(/^enc:v1:/);
    expect(encrypted).not.toContain(raw);
    expect(encryptSecret(encrypted)).toBe(encrypted);
    expect(decryptSecret(encrypted)).toBe(raw);
    expect(decryptSecret('legacy-plaintext')).toBe('legacy-plaintext');
    expect(maskSecret(encrypted)).toBe('••••9876');
  });

  it('getAdapter maps custom channel codes and explicit adapterType properly', () => {
    expect(getAdapter('amazon-us').code).toBe('amazon');
    expect(getAdapter('flipkart-live').code).toBe('flipkart');
    expect(getAdapter('myntra', 'generic').code).toBe('myntra');
  });

  it('AmazonAdapter rejects live sync when required SP-API credentials are missing', async () => {
    const adapter = getAdapter('amazon');
    await expect(
      adapter.updateInventory('LAP-MBP-16', 15, {
        marketplace: { isSimulated: false, sellerId: 'A2TEST', apiKey: 'client-id' },
      })
    ).rejects.toThrow('Missing required Amazon SP-API credentials');
  });

  it('AmazonAdapter exchanges LWA token, tests connection, pushes live inventory, and pulls orders', async () => {
    const adapter = getAdapter('amazon');
    adapter.tokenCache.clear();

    const calls = [];
    global.fetch = jest.fn(async (url, opts) => {
      calls.push({ url, method: opts?.method || 'GET', body: opts?.body });

      if (url.startsWith('https://api.amazon.com/auth/o2/token')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ access_token: 'Atza|live_access_token', expires_in: 3600 }),
        };
      }

      if (url.includes('/sellers/v1/marketplaceParticipations')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              payload: [
                {
                  marketplace: { id: 'A21TJRUUN4KGV', name: 'Amazon.in', countryCode: 'IN' },
                  participation: { isParticipating: true },
                },
              ],
            }),
        };
      }

      if (url.includes('/listings/2021-08-01/items/')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ sku: 'AMZ-REAL-SKU', status: 'ACCEPTED' }),
        };
      }

      if (url.includes('/orders/v0/orders?')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              payload: {
                Orders: [
                  {
                    AmazonOrderId: 'AMZ-LIVE-101',
                    BuyerInfo: { BuyerName: 'Priya Verma' },
                    ShippingAddress: { City: 'Mumbai', StateOrRegion: 'MH', PostalCode: '400001' },
                    OrderTotal: { Amount: '1999' },
                  },
                ],
              },
            }),
        };
      }

      if (url.includes('/orders/v0/orders/AMZ-LIVE-101/orderItems')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              payload: {
                OrderItems: [
                  { SellerSKU: 'AMZ-REAL-SKU', QuantityOrdered: 2, ItemPrice: { Amount: '999.5' } },
                ],
              },
            }),
        };
      }

      throw new Error(`Unexpected URL: ${url}`);
    });

    const marketplace = {
      isSimulated: false,
      sellerId: 'A2SELLER123',
      externalMarketplaceId: 'A21TJRUUN4KGV',
      region: 'eu',
      apiKey: 'amzn1.application-oa2-client.test',
      apiSecret: encryptSecret('lwa-secret-xyz'),
      refreshToken: encryptSecret('Atzr|refresh-xyz'),
    };

    const connRes = await adapter.testConnection(marketplace);
    expect(connRes.connected).toBe(true);
    expect(connRes.mode).toBe('LIVE');
    expect(connRes.marketplaceMatched).toBe(true);

    const invRes = await adapter.updateInventory('LAP-MBP-16', 42, {
      marketplace,
      listing: { externalSKU: 'AMZ-REAL-SKU' },
    });
    expect(invRes.isSimulated).toBe(false);
    expect(invRes.sku).toBe('AMZ-REAL-SKU');
    expect(invRes.publishedStock).toBe(42);

    const patchCall = calls.find((c) => c.method === 'PATCH');
    expect(patchCall.url).toContain('/listings/2021-08-01/items/A2SELLER123/AMZ-REAL-SKU');
    expect(JSON.parse(patchCall.body).patches[0].value[0].quantity).toBe(42);

    const pulled = await adapter.fetchRecentOrders(marketplace);
    expect(pulled).toHaveLength(1);
    expect(pulled[0].marketplaceOrderId).toBe('AMZ-LIVE-101');
    expect(pulled[0].items[0].sku).toBe('AMZ-REAL-SKU');
    expect(pulled[0].items[0].quantity).toBe(2);
  });

  it('FlipkartAdapter authenticates OAuth, pushes live inventory, and verifies webhook HMAC', async () => {
    const adapter = getAdapter('flipkart');
    adapter.tokenCache.clear();

    global.fetch = jest.fn(async (url) => {
      if (url.startsWith('https://api.flipkart.net/oauth-service/oauth/token')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ access_token: 'flp_live_token', expires_in: 3600 }),
        };
      }
      if (url.includes('/listings/v3/update/inventory')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ status: 'SUCCESS' }),
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const webhookSecret = encryptSecret('flp-hook-secret');
    const marketplace = {
      isSimulated: false,
      apiKey: 'flp-app-id',
      apiSecret: encryptSecret('flp-app-secret'),
      locationId: 'LOC_DEL_1',
      webhookSecret,
    };

    const invRes = await adapter.updateInventory('SKU-1', 18, {
      marketplace,
      listing: { externalSKU: 'FLP-SKU-1', externalProductId: 'FSN123' },
    });
    expect(invRes.isSimulated).toBe(false);
    expect(invRes.publishedStock).toBe(18);

    const payload = { orderId: 'FLP-999' };
    const validSig = crypto
      .createHmac('sha256', 'flp-hook-secret')
      .update(JSON.stringify(payload))
      .digest('hex');

    expect(await adapter.verifyWebhook(validSig, payload, marketplace)).toBe(true);
    expect(await adapter.verifyWebhook('invalid-sig', payload, marketplace)).toBe(false);
  });

  it('webhook router registers dynamic /:platform/orders route', () => {
    const paths = webhookRoutes.stack
      .filter((layer) => layer.route)
      .map((layer) => layer.route.path);
    expect(paths).toContain('/:platform/orders');
  });
});
