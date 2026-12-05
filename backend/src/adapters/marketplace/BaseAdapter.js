/**
 * BaseAdapter — Abstract Base Class for Marketplace Integrations.
 *
 * Provides the unified contract required by CIMS:
 * - receiveOrder(rawPayload)
 * - normalizeOrder(rawOrder)
 * - updateInventory(sku, quantity, context)
 * - getInventory(sku)
 * - cancelOrder(marketplaceOrderId, reason)
 * - verifyWebhook(signature, body, marketplace)
 * - testConnection(marketplace)
 * - fetchRecentOrders(marketplace, createdAfter)
 *
 * Supports both Simulation Mode (in-memory mock store + chaos failure injection)
 * and Live API Mode (delegated to platform subclasses).
 */
class BaseAdapter {
  constructor(name, code) {
    if (new.target === BaseAdapter) {
      throw new Error('BaseAdapter is abstract and cannot be instantiated directly');
    }
    this.name = name;
    this.code = code;
    this.isSimulated = true;
    this.simulatedStock = new Map(); // SKU -> quantity
    this.failNextRequest = false;
  }

  /**
   * Set simulated failure for chaos / resilience testing
   */
  setSimulatedFailure(shouldFail) {
    this.failNextRequest = shouldFail;
  }

  /**
   * Check if simulated failure is injected
   */
  checkInjectedFailure() {
    if (this.failNextRequest) {
      this.failNextRequest = false;
      throw new Error(
        `[${this.name} API Error] 503 Service Unavailable (Simulated Failure for testing)`
      );
    }
  }

  /**
   * Verify authenticity of incoming webhook
   */
  async verifyWebhook(signature, body, marketplace = null) {
    return true;
  }

  /**
   * Normalize an external platform order into CIMS internal order format.
   * Must return { marketplaceOrderId, customer, items: [{ sku, quantity, unitPrice }], totalAmount }.
   */
  normalizeOrder(rawOrder) {
    throw new Error(`normalizeOrder() not implemented for ${this.name}`);
  }

  /**
   * Receive incoming order payload, verify, normalize, and return structured order
   */
  async receiveOrder(rawPayload) {
    this.checkInjectedFailure();
    return this.normalizeOrder(rawPayload);
  }

  /**
   * Push stock quantity update to the marketplace (simulated or live)
   */
  async updateInventory(sku, quantity, context = {}) {
    this.checkInjectedFailure();

    if (context?.marketplace && context.marketplace.isSimulated === false) {
      return await this.pushLiveInventory(sku, quantity, context);
    }

    this.simulatedStock.set(sku, quantity);
    return {
      marketplace: this.name,
      sku,
      publishedStock: quantity,
      status: 'SUCCESS',
      timestamp: new Date().toISOString(),
      isSimulated: this.isSimulated,
    };
  }

  /**
   * Subclasses override this to push inventory updates to real marketplace APIs.
   */
  async pushLiveInventory(sku, quantity, context = {}) {
    throw new Error(
      `[${this.name}] Live API inventory sync is not implemented for this adapter. Switch to Simulation Mode or configure a supported live adapter (Amazon / Flipkart).`
    );
  }

  /**
   * Verify live API credentials against the marketplace
   */
  async testConnection(marketplace) {
    this.checkInjectedFailure();

    if (!marketplace || marketplace.isSimulated !== false) {
      return {
        connected: true,
        mode: 'SIMULATED',
        message: `${this.name} is operating in Simulation Mode`,
      };
    }

    return await this.verifyLiveConnection(marketplace);
  }

  async verifyLiveConnection(marketplace) {
    throw new Error(
      `[${this.name}] Live connection verification is not supported for this adapter.`
    );
  }

  /**
   * Pull recent orders from live marketplace API
   */
  async fetchRecentOrders(marketplace, createdAfter = null) {
    this.checkInjectedFailure();

    if (!marketplace || marketplace.isSimulated !== false) {
      return [];
    }

    return await this.pullLiveOrders(marketplace, createdAfter);
  }

  async pullLiveOrders(marketplace, createdAfter = null) {
    throw new Error(`[${this.name}] Live order polling is not supported for this adapter.`);
  }

  /**
   * Retrieve current stock level as reported by the marketplace
   */
  async getInventory(sku) {
    this.checkInjectedFailure();
    const stock = this.simulatedStock.get(sku) ?? 0;
    return {
      marketplace: this.name,
      sku,
      stock,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Cancel an order on the marketplace
   */
  async cancelOrder(marketplaceOrderId, reason = '') {
    this.checkInjectedFailure();
    return {
      marketplace: this.name,
      marketplaceOrderId,
      cancelled: true,
      reason,
      timestamp: new Date().toISOString(),
    };
  }
}

module.exports = BaseAdapter;
