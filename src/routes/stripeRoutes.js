/**
 * Stripe 路由  挂载前缀：/api/stripe
 *
 * /key     把可发布密钥给前端 loadStripe
 * /secret/:id  按订单金额创建 PaymentIntent，返回 client_secret 给 confirmCardPayment
 *
 * 注意：拿到 client_secret 并不代表已经付款成功，真正标记 isPaid 在 /api/orders/:id/pay。
 */

const express = require('express');
const Stripe = require('stripe');
const config = require('../config.js');
const Order = require('../models/orderModel.js');

// Stripe SDK 用密钥初始化；.env 未填真实密钥时创建 Intent 会失败
const stripe = Stripe(config.STRIPE_SECRET_KEY);

const stripeRouter = express.Router();

/**
 * GET /api/stripe/secret/:id
 * amount 单位是美分，所以美元总额要 ×100，并用 Math.round 避免 19.99*100 = 1998.999。
 */
stripeRouter.get('/secret/:id', async (req, res) => {
  try {
    const order = await Order.findById(req.params.id).populate(
      'user',
      '_id name email'
    );

    if (!order) {
      return res.status(404).send({ message: 'Order not found' });
    }

    if (!config.STRIPE_SECRET_KEY) {
      return res.status(503).send({
        message:
          'Card payments are temporarily unavailable. Please try another payment method.',
      });
    }

    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(order.totalPrice * 100),
      currency: 'usd',
      metadata: { integration_check: 'accept_a_payment' },
    });

    res.send({ order, client_secret: paymentIntent.client_secret });
  } catch (err) {
    console.error('Stripe PaymentIntent error:', err.message);
    res.status(500).send({
      message: 'Payment could not be started. Please try again.',
    });
  }
});

/** GET /api/stripe/key  前端 Stripe Elements 初始化用 */
stripeRouter.get('/key', (req, res) => {
  res.send(config.STRIPE_PUBLISHABLE_KEY);
});

module.exports = stripeRouter;
