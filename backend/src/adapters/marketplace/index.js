const BaseAdapter = require('./BaseAdapter');
const AmazonAdapter = require('./AmazonAdapter');
const FlipkartAdapter = require('./FlipkartAdapter');
const MeeshoAdapter = require('./MeeshoAdapter');
const ShopifyAdapter = require('./ShopifyAdapter');

class GenericMarketplaceAdapter extends BaseAdapter {
  constructor(name, code) {
    super(name || code.toUpperCase(), code);
  }

  normalizeOrder(rawOrder) {
    return {
      marketplaceOrderId: rawOrder.orderId || `${this.code.toUpperCase()}-${Date.now()}`,
      marketplaceName: this.name,
      marketplaceCode: this.code,
      customer: rawOrder.customer || {
        name: 'Marketplace Buyer',
        email: `buyer@${this.code}.com`,
        phone: '9876543210',
        shippingAddress: { city: 'Delhi', state: 'Delhi', pincode: '110001' },
      },
      items: rawOrder.items || [],
      totalAmount: rawOrder.totalAmount || 0,
      rawPayload: rawOrder,
    };
  }
}

const adapters = {
  amazon: new AmazonAdapter(),
  flipkart: new FlipkartAdapter(),
  meesho: new MeeshoAdapter(),
  shopify: new ShopifyAdapter(),
};

const inferAdapterType = (code) => {
  const lower = String(code || '').toLowerCase();
  if (lower.startsWith('amazon')) return 'amazon';
  if (lower.startsWith('flipkart')) return 'flipkart';
  if (lower.startsWith('meesho')) return 'meesho';
  if (lower.startsWith('shopify')) return 'shopify';
  return lower;
};

const getAdapter = (marketplaceCode, adapterType = null) => {
  const code = String(marketplaceCode || '').toLowerCase();
  const explicitType = adapterType ? String(adapterType).toLowerCase() : null;

  if (explicitType && explicitType !== 'generic' && adapters[explicitType]) {
    return adapters[explicitType];
  }

  const inferred = inferAdapterType(code);
  if (adapters[inferred]) {
    return adapters[inferred];
  }

  if (!adapters[code]) {
    adapters[code] = new GenericMarketplaceAdapter(code.toUpperCase(), code);
  }
  return adapters[code];
};

const getAllAdapters = () => Object.values(adapters);

module.exports = {
  adapters,
  getAdapter,
  getAllAdapters,
};
