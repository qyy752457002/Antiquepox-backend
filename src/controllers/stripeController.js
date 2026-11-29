/**
 * Stripe 控制器
 *
 * GET  /key     把可发布密钥给前端 loadStripe
 * POST /secret/:id  按订单金额创建（或复用）PaymentIntent，返回 client_secret 给 confirmCardPayment
 *
 * 拿到 client_secret 并不代表已经付款成功，真正标记 isPaid 在 /api/orders/:id/pay，
 * 那里会回到 Stripe 核实这笔 PaymentIntent。
 */

const config = require('../config.js');
const Order = require('../models/orderModel.js');
const { stripe, toCents } = require('../services/payments.js');
const { findOutOfStockItem } = require('../services/stock.js');

// 还能继续用来付款的 PaymentIntent 状态
const REUSABLE_STATUSES = [
  'requires_payment_method',
  'requires_confirmation',
  'requires_action',
];

/**
 * POST /api/stripe/secret/:id  （需要登录，只能为自己的订单创建）
 * amount 单位是美分，toCents 会 Math.round，避免 19.99*100 = 1998.999。
 * metadata.orderId 用于付款后核实这笔钱属于哪个订单。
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

    if (String(order.user?._id) !== String(req.user._id)) {
      return res.status(403).send({ message: 'You cannot pay for this order' });
    }

    if (order.isCancelled) {
      return res.status(400).send({ message: 'This order has been cancelled' });
    }

    if (order.isPaid) {
      return res.status(400).send({ message: 'This order is already paid' });
    }

    if (!stripe) {
      return res.status(503).send({
        message:
          'Card payments are temporarily unavailable. Please try another payment method.',
      });
    }

    // 扣款前再确认一次库存，避免古董已被别人买走后还向用户收钱
    const missing = await findOutOfStockItem(order.orderItems);
    if (missing) {
      return res.status(400).send({
        message: `${missing.name} is no longer in stock. Please cancel this order.`,
      });
    }

    const amount = toCents(order.totalPrice);
    let paymentIntent = null;

    if (order.stripePaymentIntentId) {
      try {
        const existing = await stripe.paymentIntents.retrieve(
          order.stripePaymentIntentId
        );
        if (REUSABLE_STATUSES.includes(existing.status) && existing.amount === amount) {
          paymentIntent = existing;
        }
      } catch (err) {
        // 旧的 PaymentIntent 查不到就新建一个
      }
    }

    if (!paymentIntent) {
      paymentIntent = await stripe.paymentIntents.create({
        amount,
        currency: 'usd',
        metadata: { orderId: String(order._id) },
      });
      order.stripePaymentIntentId = paymentIntent.id;
      await order.save();
    }

    res.send({
      client_secret: paymentIntent.client_secret,
      billing: { name: order.user.name, email: order.user.email },
    });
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
