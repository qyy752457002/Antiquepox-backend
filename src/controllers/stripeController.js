/**
 * Stripe 控制器
 *
 * /key     把可发布密钥给前端 loadStripe
 * /secret/:id  按订单金额创建 PaymentIntent，返回 client_secret 给 confirmCardPayment
 *
 * 拿到 client_secret 并不代表已经付款成功，真正标记 isPaid 在 /api/orders/:id/pay。
 */

const Stripe = require('stripe');
const config = require('../config.js');
const Order = require('../models/orderModel.js');

const stripe = Stripe(config.STRIPE_SECRET_KEY);

/**
 * GET /api/stripe/secret/:id
 * amount 单位是美分，所以美元总额要 ×100，并用 Math.round 避免 19.99*100 = 1998.999。
 */
const createPaymentIntent = async (req, res) => {
  try {
    const order = await Order.findById(req.params.id).populate(
      'user',
      '_id name email'
    );

    if (!order) {
      return res.status(404).send({ message: 'Order not found' });
    }

    if (order.isCancelled) {
      return res.status(400).send({ message: 'This order has been cancelled' });
    }

    if (order.isPaid) {
      return res.status(400).send({ message: 'This order is already paid' });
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
};

/** GET /api/stripe/key  前端 Stripe Elements 初始化用 */
const getPublishableKey = (req, res) => {
  res.send(config.STRIPE_PUBLISHABLE_KEY);
};

module.exports = {
  createPaymentIntent,
  getPublishableKey,
};
