/**
 * 支付核实服务
 *
 * 前端说“付款成功”不可信：任何人都能直接调用 PUT /api/orders/:id/pay。
 * 这里回到 Stripe / PayPal 服务器查询这笔付款，确认：
 *   1. 状态是已完成
 *   2. 金额、币种与订单一致
 *   3. 这笔付款属于这个订单
 * 全部通过才返回要写进 order.paymentResult 的数据，否则抛 PaymentError。
 */

const Stripe = require('stripe');
const config = require('../config.js');

const stripe = config.STRIPE_SECRET_KEY ? Stripe(config.STRIPE_SECRET_KEY) : null;

/** 面向用户的支付错误，status 会直接作为 HTTP 状态码返回 */
class PaymentError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** 美元 → 美分整数，用于和支付网关返回的金额精确比较 */
const toCents = (amount) => Math.round(Number(amount) * 100);

/**
 * Stripe：按 PaymentIntent id 查询。
 * createPaymentIntent 创建时会在 metadata.orderId 里写入订单号。
 */
const verifyStripePayment = async (order, paymentIntentId) => {
  if (!stripe) {
    throw new PaymentError('Card payments are not configured on the server.', 503);
  }

  let intent;
  try {
    intent = await stripe.paymentIntents.retrieve(paymentIntentId);
  } catch (err) {
    if (err.statusCode && err.statusCode < 500) {
      throw new PaymentError('Payment could not be found.');
    }
    throw err;
  }

  if (intent.status !== 'succeeded') {
    throw new PaymentError('Payment has not been completed.');
  }
  if (intent.metadata?.orderId !== String(order._id)) {
    throw new PaymentError('This payment does not belong to this order.');
  }
  if (
    intent.currency !== 'usd' ||
    intent.amount_received !== toCents(order.totalPrice)
  ) {
    throw new PaymentError('Payment amount does not match the order total.');
  }

  return {
    id: intent.id,
    status: intent.status,
    update_time: new Date(intent.created * 1000).toISOString(),
    email_address: intent.receipt_email || order.user?.email || '',
  };
};

/** PayPal REST：用 Client ID + Secret 换 access token */
const getPaypalAccessToken = async () => {
  const credentials = Buffer.from(
    `${config.PAYPAL_CLIENT_ID}:${config.PAYPAL_CLIENT_SECRET}`
  ).toString('base64');
  const response = await fetch(`${config.PAYPAL_API_BASE}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!response.ok) {
    throw new Error(`PayPal auth failed with status ${response.status}`);
  }
  const data = await response.json();
  return data.access_token;
};

/**
 * PayPal：按 PayPal 订单 id 查询（前端 onApprove 拿到的 details.id）。
 * 没配 PAYPAL_CLIENT_SECRET 时无法核实：
 *   - 生产环境直接拒绝，避免有人伪造付款
 *   - 开发环境放行并打印警告，方便本地用沙箱测试
 */
const verifyPaypalPayment = async (order, paypalOrderId, clientResult = {}) => {
  if (!config.PAYPAL_CLIENT_SECRET) {
    if (config.isProduction) {
      throw new PaymentError('PayPal payments are not configured on the server.', 503);
    }
    console.warn(
      '[payments] PAYPAL_CLIENT_SECRET is not set — skipping PayPal verification (development only).'
    );
    return {
      id: paypalOrderId,
      status: String(clientResult.status || ''),
      update_time: String(clientResult.update_time || ''),
      email_address: String(clientResult.payer?.email_address || ''),
    };
  }

  const accessToken = await getPaypalAccessToken();
  const response = await fetch(
    `${config.PAYPAL_API_BASE}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (response.status === 404) {
    throw new PaymentError('Payment could not be found.');
  }
  if (!response.ok) {
    throw new Error(`PayPal order lookup failed with status ${response.status}`);
  }
  const paypalOrder = await response.json();

  const unit = paypalOrder.purchase_units?.[0] || {};
  const capture = unit.payments?.captures?.[0];
  if (paypalOrder.status !== 'COMPLETED' || capture?.status !== 'COMPLETED') {
    throw new PaymentError('Payment has not been completed.');
  }
  if (unit.custom_id && unit.custom_id !== String(order._id)) {
    throw new PaymentError('This payment does not belong to this order.');
  }
  const amount = capture.amount || unit.amount || {};
  if (
    amount.currency_code !== 'USD' ||
    toCents(amount.value) !== toCents(order.totalPrice)
  ) {
    throw new PaymentError('Payment amount does not match the order total.');
  }

  return {
    id: paypalOrder.id,
    status: paypalOrder.status,
    update_time: paypalOrder.update_time || capture.update_time || '',
    email_address: paypalOrder.payer?.email_address || '',
  };
};

module.exports = {
  stripe,
  PaymentError,
  toCents,
  verifyStripePayment,
  verifyPaypalPayment,
};
