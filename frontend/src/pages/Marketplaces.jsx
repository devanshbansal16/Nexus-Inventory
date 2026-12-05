import React, { useState, useEffect } from 'react';
import {
  ShoppingCart,
  RefreshCw,
  AlertTriangle,
  CheckCircle,
  Zap,
  Bug,
  Cpu,
  Plus,
  Settings,
  PlugZap,
  Link2,
  Download,
  Save,
} from 'lucide-react';
import Card from '../components/common/Card';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import Modal from '../components/common/Modal';
import Badge from '../components/common/Badge';
import { useSocket } from '../hooks/useSocket';
import api from '../services/api';

const PRESET_MARKETPLACES = [
  { name: 'Amazon India', code: 'amazon-in', adapterType: 'amazon', region: 'eu', externalMarketplaceId: 'A21TJRUUN4KGV', defaultBuffer: 5 },
  { name: 'Amazon US', code: 'amazon-us', adapterType: 'amazon', region: 'na', externalMarketplaceId: 'ATVPDKIKX0DER', defaultBuffer: 5 },
  { name: 'Flipkart Seller', code: 'flipkart-live', adapterType: 'flipkart', region: 'eu', externalMarketplaceId: '', defaultBuffer: 5 },
  { name: 'Myntra', code: 'myntra', adapterType: 'generic', region: 'eu', externalMarketplaceId: '', defaultBuffer: 5 },
  { name: 'Tata CLiQ', code: 'tatacliq', adapterType: 'generic', region: 'eu', externalMarketplaceId: '', defaultBuffer: 5 },
  { name: 'WooCommerce Store', code: 'woocommerce', adapterType: 'generic', region: 'eu', externalMarketplaceId: '', defaultBuffer: 0 },
];

const AMAZON_MARKETPLACE_REGIONS = [
  { label: 'Amazon India (amazon.in — A21TJRUUN4KGV)', id: 'A21TJRUUN4KGV', region: 'eu' },
  { label: 'Amazon US (amazon.com — ATVPDKIKX0DER)', id: 'ATVPDKIKX0DER', region: 'na' },
  { label: 'Amazon UK (amazon.co.uk — A1F83G8C2ARO7P)', id: 'A1F83G8C2ARO7P', region: 'eu' },
  { label: 'Amazon UAE (amazon.ae — A2VIGQ35RCS4UG)', id: 'A2VIGQ35RCS4UG', region: 'eu' },
  { label: 'Amazon Singapore (amazon.sg — A19VAU5U5O7RUS)', id: 'A19VAU5U5O7RUS', region: 'fe' },
];

const emptyFormState = {
  id: null,
  name: '',
  code: '',
  adapterType: 'amazon',
  isSimulated: true,
  sellerId: '',
  externalMarketplaceId: 'A21TJRUUN4KGV',
  region: 'eu',
  locationId: '',
  apiKey: '',
  apiSecret: '',
  refreshToken: '',
  webhookSecret: '',
  safetyBufferPercentage: 5,
  hasApiSecret: false,
  hasRefreshToken: false,
  apiSecretPreview: '',
  refreshTokenPreview: '',
};

export default function Marketplaces() {
  const [marketplaces, setMarketplaces] = useState([]);
  const [products, setProducts] = useState([]);
  const [selectedMarketplace, setSelectedMarketplace] = useState('amazon');
  const [loading, setLoading] = useState(true);
  const [simulatingOrder, setSimulatingOrder] = useState(false);

  // Simulation Order Form State
  const [simSku, setSimSku] = useState('');
  const [simQuantity, setSimQuantity] = useState(1);
  const [simCustomerCity, setSimCustomerCity] = useState('Delhi');
  const [simulationResult, setSimulationResult] = useState(null);

  // Create / Edit Marketplace Credentials Modal
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [mpForm, setMpForm] = useState(emptyFormState);
  const [savingMp, setSavingMp] = useState(false);
  const [configError, setConfigError] = useState('');

  // Per-card feedback & loading flags
  const [cardBusy, setCardBusy] = useState({});
  const [actionBanner, setActionBanner] = useState(null);

  // SKU Mapping Modal
  const [skuModalMp, setSkuModalMp] = useState(null);
  const [listings, setListings] = useState([]);
  const [loadingListings, setLoadingListings] = useState(false);
  const [skuEdits, setSkuEdits] = useState({});
  const [savingListingId, setSavingListingId] = useState(null);

  const socket = useSocket();

  const fetchData = async () => {
    try {
      setLoading(true);
      const [mpRes, prodRes] = await Promise.all([
        api.get('/marketplaces'),
        api.get('/products'),
      ]);
      if (mpRes.data?.data) {
        setMarketplaces(mpRes.data.data);
      }
      if (prodRes.data?.data?.products) {
        setProducts(prodRes.data.data.products);
        if (prodRes.data.data.products.length > 0 && !simSku) {
          setSimSku(prodRes.data.data.products[0].sku);
        }
      }
    } catch (err) {
      console.error('Failed to load marketplace data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    if (!socket || typeof socket.on !== 'function') return;
    const handleSyncCompleted = () => fetchData();
    socket.on('sync:completed', handleSyncCompleted);
    return () => {
      if (typeof socket.off === 'function') {
        socket.off('sync:completed', handleSyncCompleted);
      }
    };
  }, [socket]);

  // Open Modal to Add New Marketplace
  const openAddModal = () => {
    setConfigError('');
    setMpForm({ ...emptyFormState });
    setIsConfigModalOpen(true);
  };

  // Open Modal to Configure Existing Marketplace (e.g., enter real Amazon Seller ID & Tokens)
  const openEditModal = (mp) => {
    setConfigError('');
    setMpForm({
      id: mp._id,
      name: mp.name || '',
      code: mp.code || '',
      adapterType: mp.adapterType || 'generic',
      isSimulated: mp.isSimulated !== false,
      sellerId: mp.sellerId || '',
      externalMarketplaceId:
        mp.externalMarketplaceId || (mp.adapterType === 'amazon' ? 'A21TJRUUN4KGV' : ''),
      region: mp.region || 'eu',
      locationId: mp.locationId || '',
      apiKey: mp.apiKey || '',
      apiSecret: '',
      refreshToken: '',
      webhookSecret: '',
      safetyBufferPercentage: mp.settings?.safetyBufferPercentage ?? 5,
      hasApiSecret: Boolean(mp.hasApiSecret),
      hasRefreshToken: Boolean(mp.hasRefreshToken),
      apiSecretPreview: mp.apiSecretPreview || '',
      refreshTokenPreview: mp.refreshTokenPreview || '',
    });
    setIsConfigModalOpen(true);
  };

  const handleSelectPreset = (preset) => {
    setMpForm((prev) => ({
      ...prev,
      name: preset.name,
      code: preset.code,
      adapterType: preset.adapterType,
      region: preset.region,
      externalMarketplaceId: preset.externalMarketplaceId,
      safetyBufferPercentage: preset.defaultBuffer,
    }));
  };

  const handleSaveMarketplace = async (e) => {
    e.preventDefault();
    setSavingMp(true);
    setConfigError('');

    try {
      if (mpForm.id) {
        const payload = {
          name: mpForm.name.trim(),
          adapterType: mpForm.adapterType,
          isSimulated: mpForm.isSimulated,
          sellerId: mpForm.sellerId.trim(),
          externalMarketplaceId: mpForm.externalMarketplaceId.trim(),
          region: mpForm.region,
          locationId: mpForm.locationId.trim(),
          apiKey: mpForm.apiKey.trim(),
          safetyBufferPercentage: Number(mpForm.safetyBufferPercentage) || 0,
        };
        if (mpForm.apiSecret.trim()) payload.apiSecret = mpForm.apiSecret.trim();
        if (mpForm.refreshToken.trim()) payload.refreshToken = mpForm.refreshToken.trim();
        if (mpForm.webhookSecret.trim()) payload.webhookSecret = mpForm.webhookSecret.trim();

        const res = await api.put(`/marketplaces/${mpForm.id}/credentials`, payload);
        setActionBanner({
          type: 'success',
          text: res.data?.message || `${mpForm.name} configuration saved`,
        });
      } else {
        const res = await api.post('/marketplaces', {
          name: mpForm.name.trim(),
          code: mpForm.code.toLowerCase().trim(),
          adapterType: mpForm.adapterType,
          isSimulated: mpForm.isSimulated,
          sellerId: mpForm.sellerId.trim(),
          externalMarketplaceId: mpForm.externalMarketplaceId.trim(),
          region: mpForm.region,
          locationId: mpForm.locationId.trim(),
          apiKey: mpForm.apiKey.trim(),
          apiSecret: mpForm.apiSecret.trim(),
          refreshToken: mpForm.refreshToken.trim(),
          webhookSecret: mpForm.webhookSecret.trim(),
          settings: {
            safetyBufferPercentage: Number(mpForm.safetyBufferPercentage) || 0,
            autoSync: true,
          },
        });
        setActionBanner({
          type: 'success',
          text: res.data?.message || `${mpForm.name} registered`,
        });
      }

      setIsConfigModalOpen(false);
      await fetchData();
    } catch (err) {
      setConfigError(
        err.response?.data?.message || err.message || 'Failed to save marketplace configuration'
      );
    } finally {
      setSavingMp(false);
    }
  };

  const setBusy = (mpId, action) =>
    setCardBusy((prev) => ({ ...prev, [mpId]: action }));

  const handleTestConnection = async (mp) => {
    setBusy(mp._id, 'test');
    setActionBanner(null);
    try {
      const res = await api.post(`/marketplaces/${mp._id}/test-connection`);
      setActionBanner({
        type: 'success',
        text: `${mp.name}: ${res.data?.message || 'Connection verified'}`,
      });
      await fetchData();
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: `${mp.name}: ${err.response?.data?.message || err.message}`,
      });
      await fetchData();
    } finally {
      setBusy(mp._id, null);
    }
  };

  const handleSyncStock = async (mp) => {
    setBusy(mp._id, 'sync');
    setActionBanner(null);
    try {
      const res = await api.post(`/marketplaces/${mp._id}/sync`);
      setActionBanner({
        type: 'success',
        text: res.data?.message || `Stock synchronized to ${mp.name}`,
      });
      await fetchData();
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: `${mp.name} sync error: ${err.response?.data?.message || err.message}`,
      });
    } finally {
      setBusy(mp._id, null);
    }
  };

  const handlePullOrders = async (mp) => {
    setBusy(mp._id, 'pull');
    setActionBanner(null);
    try {
      const res = await api.post(`/marketplaces/${mp._id}/pull-orders`, {});
      setActionBanner({
        type: 'success',
        text: `${mp.name}: ${res.data?.message || 'Orders pulled'}`,
      });
      await fetchData();
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: `${mp.name} pull orders failed: ${err.response?.data?.message || err.message}`,
      });
    } finally {
      setBusy(mp._id, null);
    }
  };

  const handleToggleFailure = async (mpId) => {
    try {
      await api.post(`/marketplaces/${mpId}/simulate-failure`, { failNext: true });
      setActionBanner({
        type: 'success',
        text: 'Simulated 503 error primed. The next sync attempt to this channel will fail.',
      });
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: err.response?.data?.message || err.message,
      });
    }
  };

  // SKU Mapping Modal Handlers
  const openSkuMappingModal = async (mp) => {
    setSkuModalMp(mp);
    setLoadingListings(true);
    try {
      const res = await api.get(`/marketplaces/${mp._id}/listings`);
      const rows = res.data?.data || [];
      setListings(rows);
      const initialEdits = {};
      rows.forEach((r) => {
        initialEdits[r._id] = {
          externalSKU: r.externalSKU || '',
          externalProductId: r.externalProductId || '',
        };
      });
      setSkuEdits(initialEdits);
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: `Failed to load SKU mappings: ${err.response?.data?.message || err.message}`,
      });
      setSkuModalMp(null);
    } finally {
      setLoadingListings(false);
    }
  };

  const handleSaveListingMapping = async (listingId) => {
    if (!skuModalMp) return;
    setSavingListingId(listingId);
    try {
      const edit = skuEdits[listingId];
      const res = await api.patch(
        `/marketplaces/${skuModalMp._id}/listings/${listingId}`,
        edit
      );
      const updated = res.data?.data;
      if (updated) {
        setListings((prev) => prev.map((l) => (l._id === listingId ? updated : l)));
      }
      setActionBanner({
        type: 'success',
        text: `Updated external SKU mapping for ${updated?.internalSKU || 'product'}`,
      });
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: err.response?.data?.message || err.message,
      });
    } finally {
      setSavingListingId(null);
    }
  };

  // Handle Simulated Order Placement
  const handlePlaceSimulatedOrder = async (e) => {
    e.preventDefault();
    setSimulatingOrder(true);
    setSimulationResult(null);

    const targetProduct = products.find((p) => p.sku === simSku);
    if (!targetProduct) {
      setSimulationResult({ success: false, error: 'Selected product not found' });
      setSimulatingOrder(false);
      return;
    }

    const payload = {
      orderId: `${selectedMarketplace.toUpperCase()}-${Date.now().toString().slice(-6)}`,
      customer: {
        name: `Simulated Buyer (${selectedMarketplace.toUpperCase()})`,
        email: `buyer@${selectedMarketplace}-test.com`,
        phone: '9876543210',
        shippingAddress: {
          city: simCustomerCity,
          state:
            simCustomerCity === 'Mumbai'
              ? 'Maharashtra'
              : simCustomerCity === 'Bangalore'
              ? 'Karnataka'
              : 'Delhi',
          pincode: '110001',
        },
      },
      items: [
        {
          sku: simSku,
          quantity: Number(simQuantity),
          unitPrice: targetProduct.sellingPrice,
        },
      ],
      totalAmount: targetProduct.sellingPrice * Number(simQuantity),
    };

    try {
      const res = await api.post(`/webhooks/${selectedMarketplace}/orders`, payload);
      setSimulationResult({
        success: true,
        orderData: res.data?.data,
        message:
          res.data?.message || 'Order placed and stock synchronized across all channels!',
      });
      fetchData();
    } catch (err) {
      setSimulationResult({
        success: false,
        error: err.response?.data?.message || err.message,
      });
    } finally {
      setSimulatingOrder(false);
    }
  };

  const activePlatforms =
    marketplaces.length > 0
      ? marketplaces.map((m) => ({ code: m.code, name: m.name }))
      : [
          { code: 'amazon', name: 'Amazon India' },
          { code: 'flipkart', name: 'Flipkart' },
          { code: 'meesho', name: 'Meesho' },
          { code: 'shopify', name: 'Shopify Store' },
        ];

  const liveCount = marketplaces.filter((m) => m.isSimulated === false).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-800">
              Marketplace Integration & Simulator
            </h1>
            {liveCount > 0 ? (
              <Badge variant="success" size="sm">
                {liveCount} LIVE API CHANNEL{liveCount > 1 ? 'S' : ''}
              </Badge>
            ) : (
              <Badge variant="indigo" size="sm">
                SIMULATION MODE ACTIVE
              </Badge>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Connect real Amazon SP-API / Flipkart Seller credentials or test multi-warehouse inventory deduction in simulation mode.
          </p>
        </div>

        <Button
          onClick={openAddModal}
          className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-xs px-4 py-2.5 rounded-xl shadow-xs self-start sm:self-auto"
        >
          <Plus size={16} /> Connect Marketplace
        </Button>
      </div>

      {/* Feedback Banner */}
      {actionBanner && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            actionBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {actionBanner.type === 'success' ? (
              <CheckCircle size={16} className="text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle size={16} className="text-red-600 shrink-0" />
            )}
            <span>{actionBanner.text}</span>
          </div>
          <button
            onClick={() => setActionBanner(null)}
            className="text-[11px] font-semibold opacity-70 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Connected Marketplaces Overview Cards */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-base font-bold text-slate-800">
            Connected Channels & Sync Health ({marketplaces.length})
          </h3>
          <button
            onClick={fetchData}
            className="text-xs text-indigo-600 hover:text-indigo-800 font-semibold flex items-center gap-1"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh Status
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {marketplaces.map((mp) => {
            const isLive = mp.isSimulated === false;
            const busy = cardBusy[mp._id];

            return (
              <div
                key={mp._id}
                className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-bold text-slate-800 text-sm truncate" title={mp.name}>
                      {mp.name}
                    </h4>
                    <Badge
                      variant={
                        mp.status === 'CONNECTED'
                          ? 'success'
                          : mp.status === 'ERROR'
                          ? 'danger'
                          : 'warning'
                      }
                    >
                      {mp.status || 'CONNECTED'}
                    </Badge>
                  </div>

                  <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded font-semibold ${
                        isLive
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {isLive ? 'LIVE API' : 'SIMULATED'}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      <span className="font-mono">{mp.adapterType || mp.code}</span> • Buffer:{' '}
                      {mp.settings?.safetyBufferPercentage || 0}%
                    </span>
                  </div>

                  {mp.sellerId && (
                    <p className="text-[11px] text-slate-600 mt-2 font-mono truncate" title={mp.sellerId}>
                      Seller ID: <strong>{mp.sellerId}</strong>
                    </p>
                  )}

                  {mp.lastError && (
                    <p
                      className="mt-2 text-[11px] text-red-600 bg-red-50 border border-red-100 rounded-lg p-2 line-clamp-2"
                      title={mp.lastError}
                    >
                      {mp.lastError}
                    </p>
                  )}

                  <div className="mt-3 space-y-1.5 text-xs text-slate-600">
                    <div className="flex justify-between">
                      <span>Mapped Products:</span>
                      <strong className="text-slate-800">{mp.totalListings ?? products.length}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>In-Sync Listings:</span>
                      <strong className="text-emerald-600">{mp.inSyncCount ?? products.length}</strong>
                    </div>
                    {mp.failedCount > 0 && (
                      <div className="flex justify-between">
                        <span>Failed Listings:</span>
                        <strong className="text-red-600">{mp.failedCount}</strong>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      onClick={() => openEditModal(mp)}
                      className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg py-1.5 px-2 flex items-center justify-center gap-1 transition-colors"
                    >
                      <Settings size={12} /> Configure
                    </button>
                    <button
                      onClick={() => openSkuMappingModal(mp)}
                      className="text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg py-1.5 px-2 flex items-center justify-center gap-1 transition-colors"
                    >
                      <Link2 size={12} /> Map SKUs
                    </button>
                    <button
                      onClick={() => handleTestConnection(mp)}
                      disabled={Boolean(busy)}
                      className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg py-1.5 px-2 flex items-center justify-center gap-1 transition-colors disabled:opacity-50"
                    >
                      <PlugZap size={12} /> {busy === 'test' ? 'Testing...' : 'Test Auth'}
                    </button>
                    <button
                      onClick={() => handleSyncStock(mp)}
                      disabled={Boolean(busy)}
                      className="text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg py-1.5 px-2 flex items-center justify-center gap-1 transition-colors disabled:opacity-50"
                    >
                      <RefreshCw size={12} className={busy === 'sync' ? 'animate-spin' : ''} />{' '}
                      {busy === 'sync' ? 'Syncing...' : 'Push Stock'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    {isLive ? (
                      <button
                        onClick={() => handlePullOrders(mp)}
                        disabled={Boolean(busy)}
                        className="text-[11px] text-indigo-700 hover:text-indigo-900 font-semibold flex items-center gap-1 disabled:opacity-50"
                      >
                        <Download size={12} />{' '}
                        {busy === 'pull' ? 'Pulling Orders...' : 'Pull Live Orders'}
                      </button>
                    ) : (
                      <button
                        onClick={() => handleToggleFailure(mp._id)}
                        className="text-[11px] text-amber-700 hover:text-amber-900 font-medium flex items-center gap-1"
                        title="Simulate 503 Outage"
                      >
                        <Bug size={13} /> Inject Failure
                      </button>
                    )}
                    <span className="text-[10px] text-slate-400 font-mono">
                      {mp.code}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Simulator Hero Panel */}
      <Card
        title="Live Order Simulation Console"
        subtitle="Place a simulated order from any channel to test multi-warehouse deduction & cross-platform broadcast"
        className="border-indigo-200 bg-gradient-to-br from-indigo-50/60 via-white to-slate-50"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1.5">
                1. Select Ordering Channel
              </label>
              <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                {activePlatforms.map((p) => (
                  <button
                    key={p.code}
                    type="button"
                    onClick={() => setSelectedMarketplace(p.code)}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      selectedMarketplace === p.code
                        ? 'border-indigo-600 bg-white ring-2 ring-indigo-500/20 shadow-xs'
                        : 'border-slate-200 bg-slate-50/80 hover:bg-white text-slate-600'
                    }`}
                  >
                    <p className="text-xs font-bold text-slate-800 truncate">{p.name}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">{p.code.toUpperCase()} adapter</p>
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handlePlaceSimulatedOrder} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  2. Select Product SKU
                </label>
                <select
                  value={simSku}
                  onChange={(e) => setSimSku(e.target.value)}
                  className="w-full text-xs bg-white border border-slate-300 rounded-lg p-2.5 font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                >
                  {products.map((p) => (
                    <option key={p.sku} value={p.sku}>
                      {p.name} (SKU: {p.sku}) — Available: {p.stock?.availableStock ?? 0}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Purchase Quantity"
                  type="number"
                  min="1"
                  max="100"
                  value={simQuantity}
                  onChange={(e) => setSimQuantity(e.target.value)}
                  required
                />
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Customer City
                  </label>
                  <select
                    value={simCustomerCity}
                    onChange={(e) => setSimCustomerCity(e.target.value)}
                    className="w-full text-sm bg-white border border-slate-300 rounded-lg py-2 px-3 text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  >
                    <option value="Delhi">Delhi (Northern Hub)</option>
                    <option value="Mumbai">Mumbai (Western Hub)</option>
                    <option value="Bangalore">Bangalore (Southern Hub)</option>
                    <option value="Kolkata">Kolkata</option>
                    <option value="Hyderabad">Hyderabad</option>
                  </select>
                </div>
              </div>

              <Button
                type="submit"
                loading={simulatingOrder}
                className="w-full gap-2 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"
              >
                <Zap size={16} /> Emit Simulated {selectedMarketplace.toUpperCase()} Order Event
              </Button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200/80 p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Cpu size={14} className="text-indigo-600" /> CIMS Execution Pipeline
                </span>
                <span className="text-[10px] text-slate-400 font-mono">Socket.IO Live</span>
              </div>

              {simulationResult ? (
                <div className="mt-4 space-y-3">
                  <div
                    className={`p-3.5 rounded-xl border text-xs ${
                      simulationResult.success
                        ? 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                        : 'bg-red-50/60 border-red-200 text-red-900'
                    }`}
                  >
                    <p className="font-bold flex items-center gap-1.5">
                      {simulationResult.success ? (
                        <>
                          <CheckCircle size={16} className="text-emerald-600" />
                          {simulationResult.message}
                        </>
                      ) : (
                        <>
                          <AlertTriangle size={16} className="text-red-600" />
                          Simulation Rejected: {simulationResult.error}
                        </>
                      )}
                    </p>
                  </div>

                  {simulationResult.success && simulationResult.orderData && (
                    <div className="space-y-2 text-xs">
                      <div className="p-3 bg-slate-50 rounded-lg space-y-1 font-mono text-[11px]">
                        <p>
                          <strong>CIMS Internal Order ID:</strong> {simulationResult.orderData.orderId}
                        </p>
                        <p>
                          <strong>Channel Ext Order ID:</strong>{' '}
                          {simulationResult.orderData.marketplaceOrderId}
                        </p>
                        <p>
                          <strong>Status:</strong> {simulationResult.orderData.status}
                        </p>
                        <p>
                          <strong>Allocated Warehouse:</strong>{' '}
                          {simulationResult.orderData.allocatedItems?.[0]?.allocatedWarehouseId ||
                            'Delhi Hub'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-12 text-center text-slate-400">
                  <ShoppingCart size={36} className="mx-auto mb-2 opacity-30" />
                  <p className="text-xs">
                    Select a channel and product on the left, then click Emit to test the pipeline.
                  </p>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
              <span>Source of Truth: Centralized MongoDB</span>
              <span>Atomic Conditional Updates: Active</span>
            </div>
          </div>
        </div>
      </Card>

      {/* Connect / Configure Marketplace Modal */}
      <Modal
        isOpen={isConfigModalOpen}
        onClose={() => setIsConfigModalOpen(false)}
        title={
          mpForm.id
            ? `Configure ${mpForm.name} Credentials`
            : 'Connect New Marketplace Channel'
        }
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveMarketplace} className="space-y-4">
          {!mpForm.id && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                Quick Presets (Click to Auto-fill)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {PRESET_MARKETPLACES.map((preset) => (
                  <button
                    key={preset.code}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    className="px-2 py-1 text-[11px] font-medium bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-700 rounded-md border border-slate-200 transition-colors"
                  >
                    + {preset.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Mode Selector */}
          <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
            <label className="block text-xs font-bold text-slate-700 mb-2">
              Connection Mode
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMpForm((p) => ({ ...p, isSimulated: true }))}
                className={`p-2 rounded-lg border text-xs font-semibold text-left ${
                  mpForm.isSimulated
                    ? 'border-indigo-600 bg-white text-indigo-700 ring-1 ring-indigo-500/30'
                    : 'border-slate-200 bg-transparent text-slate-600'
                }`}
              >
                Simulation Mode
                <span className="block text-[10px] font-normal text-slate-400">
                  Local mock storage for demos
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMpForm((p) => ({ ...p, isSimulated: false }))}
                className={`p-2 rounded-lg border text-xs font-semibold text-left ${
                  !mpForm.isSimulated
                    ? 'border-emerald-600 bg-white text-emerald-700 ring-1 ring-emerald-500/30'
                    : 'border-slate-200 bg-transparent text-slate-600'
                }`}
              >
                Live Seller API
                <span className="block text-[10px] font-normal text-slate-400">
                  Real Amazon SP-API / Flipkart
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Marketplace Display Name"
              placeholder="e.g., Amazon India"
              value={mpForm.name}
              onChange={(e) => setMpForm((p) => ({ ...p, name: e.target.value }))}
              required
            />

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Platform Adapter
              </label>
              <select
                value={mpForm.adapterType}
                onChange={(e) =>
                  setMpForm((p) => ({ ...p, adapterType: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
              >
                <option value="amazon">Amazon SP-API</option>
                <option value="flipkart">Flipkart Seller API</option>
                <option value="meesho">Meesho</option>
                <option value="shopify">Shopify</option>
                <option value="generic">Generic</option>
              </select>
            </div>
          </div>

          {!mpForm.id && (
            <Input
              label="Unique Channel Code (Lowercase)"
              placeholder="e.g., amazon-in, flipkart-live, myntra"
              value={mpForm.code}
              onChange={(e) => setMpForm((p) => ({ ...p, code: e.target.value }))}
              required
            />
          )}

          {/* Amazon-specific Live Fields */}
          {mpForm.adapterType === 'amazon' && (
            <div className="space-y-3 p-3.5 rounded-xl border border-amber-200 bg-amber-50/40">
              <p className="text-xs font-bold text-amber-900">
                Amazon SP-API Credentials (Self-Authorized App)
              </p>

              <Input
                label="Amazon Seller ID (Merchant Token)"
                placeholder="e.g., A2XXXXXXXXXXXX"
                value={mpForm.sellerId}
                onChange={(e) => setMpForm((p) => ({ ...p, sellerId: e.target.value }))}
                required={!mpForm.isSimulated}
              />

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Amazon Marketplace Region & ID
                </label>
                <select
                  value={mpForm.externalMarketplaceId}
                  onChange={(e) => {
                    const selected = AMAZON_MARKETPLACE_REGIONS.find(
                      (r) => r.id === e.target.value
                    );
                    setMpForm((p) => ({
                      ...p,
                      externalMarketplaceId: e.target.value,
                      region: selected ? selected.region : p.region,
                    }));
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                >
                  {AMAZON_MARKETPLACE_REGIONS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="LWA Client ID"
                  placeholder="amzn1.application-oa2-client..."
                  value={mpForm.apiKey}
                  onChange={(e) => setMpForm((p) => ({ ...p, apiKey: e.target.value }))}
                  required={!mpForm.isSimulated}
                />
                <Input
                  label={
                    mpForm.hasApiSecret
                      ? `LWA Client Secret (${mpForm.apiSecretPreview})`
                      : 'LWA Client Secret'
                  }
                  type="password"
                  placeholder={
                    mpForm.hasApiSecret
                      ? 'Leave blank to keep saved secret'
                      : 'amzn1.oa2-cs.v1...'
                  }
                  value={mpForm.apiSecret}
                  onChange={(e) => setMpForm((p) => ({ ...p, apiSecret: e.target.value }))}
                  required={!mpForm.isSimulated && !mpForm.hasApiSecret}
                />
              </div>

              <Input
                label={
                  mpForm.hasRefreshToken
                    ? `LWA Refresh Token (${mpForm.refreshTokenPreview})`
                    : 'LWA Refresh Token'
                }
                type="password"
                placeholder={
                  mpForm.hasRefreshToken
                    ? 'Leave blank to keep saved refresh token'
                    : 'Atzr|IwEBIA...'
                }
                value={mpForm.refreshToken}
                onChange={(e) => setMpForm((p) => ({ ...p, refreshToken: e.target.value }))}
                required={!mpForm.isSimulated && !mpForm.hasRefreshToken}
              />
            </div>
          )}

          {/* Flipkart-specific Live Fields */}
          {mpForm.adapterType === 'flipkart' && (
            <div className="space-y-3 p-3.5 rounded-xl border border-blue-200 bg-blue-50/40">
              <p className="text-xs font-bold text-blue-900">
                Flipkart Seller API Credentials
              </p>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Flipkart App ID"
                  placeholder="Your Flipkart App ID"
                  value={mpForm.apiKey}
                  onChange={(e) => setMpForm((p) => ({ ...p, apiKey: e.target.value }))}
                  required={!mpForm.isSimulated}
                />
                <Input
                  label={
                    mpForm.hasApiSecret
                      ? `App Secret (${mpForm.apiSecretPreview})`
                      : 'Flipkart App Secret'
                  }
                  type="password"
                  placeholder={
                    mpForm.hasApiSecret ? 'Leave blank to keep saved' : '••••••••••••'
                  }
                  value={mpForm.apiSecret}
                  onChange={(e) => setMpForm((p) => ({ ...p, apiSecret: e.target.value }))}
                  required={!mpForm.isSimulated && !mpForm.hasApiSecret}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Seller ID (Optional)"
                  placeholder="Flipkart Seller ID"
                  value={mpForm.sellerId}
                  onChange={(e) => setMpForm((p) => ({ ...p, sellerId: e.target.value }))}
                />
                <Input
                  label="Warehouse Location ID"
                  placeholder="e.g., LOC1"
                  value={mpForm.locationId}
                  onChange={(e) => setMpForm((p) => ({ ...p, locationId: e.target.value }))}
                />
              </div>
            </div>
          )}

          {/* Generic / Other Adapter Credentials */}
          {mpForm.adapterType !== 'amazon' && mpForm.adapterType !== 'flipkart' && (
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="API Key / Client ID"
                placeholder="e.g., store_api_key..."
                value={mpForm.apiKey}
                onChange={(e) => setMpForm((p) => ({ ...p, apiKey: e.target.value }))}
              />
              <Input
                label="API Secret / Token"
                type="password"
                placeholder={mpForm.hasApiSecret ? 'Leave blank to keep saved' : '••••••••••••'}
                value={mpForm.apiSecret}
                onChange={(e) => setMpForm((p) => ({ ...p, apiSecret: e.target.value }))}
              />
            </div>
          )}

          <div>
            <Input
              label="Safety Buffer Percentage (%)"
              type="number"
              min="0"
              max="50"
              value={mpForm.safetyBufferPercentage}
              onChange={(e) =>
                setMpForm((p) => ({ ...p, safetyBufferPercentage: e.target.value }))
              }
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Withholds this buffer % of stock to eliminate overselling risk across channels.
            </p>
          </div>

          {configError && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs">
              {configError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsConfigModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              loading={savingMp}
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {mpForm.id ? 'Save Configuration' : 'Register & Connect'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* SKU Mapping Modal */}
      <Modal
        isOpen={Boolean(skuModalMp)}
        onClose={() => setSkuModalMp(null)}
        title={`SKU Mapping — ${skuModalMp?.name || ''}`}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            Map each internal CIMS SKU to the exact <strong>Seller SKU</strong> (Amazon) or{' '}
            <strong>SKU / FSN</strong> (Flipkart) in your live seller catalog. Both outgoing stock updates and incoming orders use this mapping.
          </p>

          {loadingListings ? (
            <div className="py-8 text-center text-xs text-slate-400">Loading product mappings...</div>
          ) : listings.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">No active products found.</div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[55vh] overflow-y-auto pr-1">
              {listings.map((l) => (
                <div
                  key={l._id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center gap-3 justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-800 truncate">
                      {l.productId?.name || l.internalSKU}
                    </p>
                    <p className="text-[11px] font-mono text-slate-400">
                      Internal SKU: {l.internalSKU} • Last Synced Stock: {l.lastPublishedStock}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={skuEdits[l._id]?.externalSKU ?? ''}
                      onChange={(e) =>
                        setSkuEdits((prev) => ({
                          ...prev,
                          [l._id]: { ...prev[l._id], externalSKU: e.target.value },
                        }))
                      }
                      placeholder="External Seller SKU"
                      className="text-xs font-mono border border-slate-300 rounded-lg px-2.5 py-1.5 w-44 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                    <Button
                      size="sm"
                      loading={savingListingId === l._id}
                      onClick={() => handleSaveListingMapping(l._id)}
                      className="gap-1 text-xs py-1.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white"
                    >
                      <Save size={12} /> Save
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
