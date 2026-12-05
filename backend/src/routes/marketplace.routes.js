const express = require('express');
const router = express.Router();
const marketplaceController = require('../controllers/marketplace.controller');
const { protect } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');

router.get('/', protect, marketplaceController.getMarketplaces);
router.get('/:id', protect, marketplaceController.getMarketplaceById);
router.get('/:id/listings', protect, marketplaceController.getMarketplaceListings);

router.post(
  '/',
  protect,
  authorize('super_admin', 'inventory_manager'),
  marketplaceController.createMarketplace
);

router.put(
  '/:id/credentials',
  protect,
  authorize('super_admin', 'inventory_manager'),
  marketplaceController.updateMarketplaceCredentials
);

router.post(
  '/:id/test-connection',
  protect,
  authorize('super_admin', 'inventory_manager'),
  marketplaceController.testMarketplaceConnection
);

router.post(
  '/:id/pull-orders',
  protect,
  authorize('super_admin', 'inventory_manager'),
  marketplaceController.pullMarketplaceOrders
);

router.patch(
  '/:id/listings/:listingId',
  protect,
  authorize('super_admin', 'inventory_manager'),
  marketplaceController.updateListingMapping
);

router.patch(
  '/:id/status',
  protect,
  authorize('super_admin', 'inventory_manager'),
  marketplaceController.updateMarketplaceStatus
);

router.post(
  '/:id/connect',
  protect,
  authorize('super_admin', 'inventory_manager'),
  marketplaceController.connectMarketplace
);

router.post(
  '/:id/sync',
  protect,
  authorize('super_admin', 'inventory_manager'),
  marketplaceController.syncMarketplace
);

router.post(
  '/:id/simulate-failure',
  protect,
  authorize('super_admin'),
  marketplaceController.toggleSimulatedFailure
);

module.exports = router;
