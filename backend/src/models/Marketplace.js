const mongoose = require('mongoose');

const marketplaceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    code: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    adapterType: {
      type: String,
      enum: ['amazon', 'flipkart', 'meesho', 'shopify', 'generic'],
      default: 'generic',
      lowercase: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ['CONNECTED', 'DISCONNECTED', 'ERROR'],
      default: 'CONNECTED',
    },
    isSimulated: {
      type: Boolean,
      default: true,
    },
    sellerId: {
      type: String,
      default: '',
      trim: true,
    },
    externalMarketplaceId: {
      type: String,
      default: '',
      trim: true,
    },
    region: {
      type: String,
      enum: ['eu', 'na', 'fe'],
      default: 'eu',
      lowercase: true,
    },
    locationId: {
      type: String,
      default: '',
      trim: true,
    },
    apiKey: {
      type: String,
      default: '',
    },
    apiSecret: {
      type: String,
      default: '',
    },
    refreshToken: {
      type: String,
      default: '',
    },
    webhookSecret: {
      type: String,
      default: '',
    },
    lastError: {
      type: String,
      default: '',
    },
    settings: {
      safetyBufferPercentage: {
        type: Number,
        default: 5, // Reserve 5% buffer from being published
        min: 0,
        max: 50,
      },
      autoSync: {
        type: Boolean,
        default: true,
      },
      lastSyncAt: {
        type: Date,
      },
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('Marketplace', marketplaceSchema);
