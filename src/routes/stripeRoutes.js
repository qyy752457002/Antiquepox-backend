/**
 * Stripe 路由  挂载前缀：/api/stripe
 *
 * 只声明 URL 与对应的 controller。处理逻辑在 stripeController。
 */

const express = require('express');
const {
  createPaymentIntent,
  getPublishableKey,
} = require('../controllers/stripeController.js');

const stripeRouter = express.Router();

stripeRouter.get('/secret/:id', createPaymentIntent);
stripeRouter.get('/key', getPublishableKey);

module.exports = stripeRouter;
