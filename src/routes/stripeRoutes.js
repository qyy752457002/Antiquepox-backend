/**
 * Stripe 路由  挂载前缀：/api/stripe
 *
 * 只声明 URL 与对应的 controller。处理逻辑在 stripeController。
 */

const express = require('express');
const { isAuth } = require('../utils.js');
const {
  createPaymentIntent,
  getPublishableKey,
} = require('../controllers/stripeController.js');

const stripeRouter = express.Router();

// 会新建 PaymentIntent（有副作用），所以用 POST，并且必须登录
stripeRouter.post('/secret/:id', isAuth, createPaymentIntent);
stripeRouter.get('/key', getPublishableKey);

module.exports = stripeRouter;
