/**
 * 订单控制器
 *
 * 接收 /api/orders 的请求，调用 Order / User / Product 模型，返回 JSON。
 */

const mongoose = require('mongoose');
const expressAsyncHandler = require('express-async-handler');
const config = require('../config.js');
const Order = require('../models/orderModel.js');
const User = require('../models/userModel.js');
const Product = require('../models/productModel.js');
const {
  payOrderEmailTemplate,
  sendShippingConfirmationEmail,
  transporter,
  round2,
  escapeHtml,
  parsePagination,
} = require('../utils.js');
const {
  PaymentError,
  verifyStripePayment,
  verifyPaypalPayment,
} = require('../services/payments.js');
const { findOutOfStockItem } = require('../services/stock.js');

// 定价规则（必须只在后端计算，前端只做展示）
const FREE_SHIPPING_THRESHOLD = 100;
const SHIPPING_FEE = 10;
const TAX_RATE = 0.05;
const PAYMENT_METHODS = ['PayPal', 'Stripe'];

/** 订单本人或管理员才能查看 / 操作 */
const canAccessOrder = (order, user) =>
  String(order.user?._id || order.user) === String(user._id) || user.isAdmin;

/** GET /api/orders/admin  后台订单分页 */
const listOrdersAdmin = expressAsyncHandler(async (req, res) => {
  const { page, pageSize, skip } = parsePagination(req.query);

  const [orders, countOrders] = await Promise.all([
    Order.find()
      .populate('user', 'name email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize),
    Order.countDocuments(),
  ]);
  res.send({
    orders,
    totalOrders: countOrders,
    page,
    pages: Math.ceil(countOrders / pageSize),
  });
});

/**
 * GET /api/orders/:id/stock
 * 前端弹出 PayPal 付款窗口前调用：商品已卖掉就返回 400，避免先收钱再发现没货。
 */
const checkOrderStock = expressAsyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) {
    res.status(404).send({ message: 'Order Not Found' });
    return;
  }
  if (!canAccessOrder(order, req.user)) {
    res.status(403).send({ message: 'You cannot view this order' });
    return;
  }
  const missing = await findOutOfStockItem(order.orderItems);
  if (missing) {
    res.status(400).send({
      message: `${missing.name} is no longer in stock. Please cancel this order.`,
    });
    return;
  }
  res.send({ inStock: true });
});

/**
 * POST /api/orders
 * 从购物车创建订单。前端只需要传每件商品的 _id 和 quantity：
 * 名称、图片、单价都从数据库重新读取，运费 / 税 / 总价也在这里算。
 * 以前直接信任前端传来的价格，用户改 localStorage 就能 0.01 元下单。
 * 此时尚未付款，isPaid 仍为 false。
 */
const createOrder = expressAsyncHandler(async (req, res) => {
  const rawItems = Array.isArray(req.body.orderItems) ? req.body.orderItems : [];
  if (rawItems.length === 0) {
    res.status(400).send({ message: 'Cart is empty' });
    return;
  }

  const { paymentMethod } = req.body;
  if (!PAYMENT_METHODS.includes(paymentMethod)) {
    res.status(400).send({ message: 'Please choose a valid payment method' });
    return;
  }

  // 合并同一商品的多行（否则拆成两行可以绕过库存检查），并校验数量
  const quantities = new Map();
  for (const item of rawItems) {
    const id = String(item?._id || item?.product || '');
    const quantity = Number(item?.quantity);
    if (!mongoose.isValidObjectId(id) || !Number.isInteger(quantity) || quantity < 1) {
      res.status(400).send({ message: 'Your cart contains an invalid item' });
      return;
    }
    quantities.set(id, (quantities.get(id) || 0) + quantity);
  }

  const products = await Product.find({ _id: { $in: [...quantities.keys()] } });
  const productsById = new Map(products.map((p) => [String(p._id), p]));

  const orderItems = [];
  for (const [id, quantity] of quantities) {
    const product = productsById.get(id);
    if (!product) {
      res.status(400).send({ message: 'A product in your cart is no longer available' });
      return;
    }
    if (product.countInStock < quantity) {
      res.status(400).send({ message: `${product.name} is out of stock` });
      return;
    }
    orderItems.push({
      slug: product.slug,
      name: product.name,
      image: product.image,
      price: product.price,
      quantity,
      product: product._id,
    });
  }

  const itemsPrice = round2(
    orderItems.reduce((sum, item) => sum + item.price * item.quantity, 0)
  );
  const shippingPrice = itemsPrice > FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE;
  const taxPrice = round2(itemsPrice * TAX_RATE);
  const totalPrice = round2(itemsPrice + shippingPrice + taxPrice);

  const newOrder = new Order({
    orderItems,
    shippingAddress: req.body.shippingAddress,
    paymentMethod,
    itemsPrice,
    shippingPrice,
    taxPrice,
    totalPrice,
    user: req.user._id,
  });

  const order = await newOrder.save();
  res.status(201).send({ message: 'New Order Created', order });
});

/**
 * GET /api/orders/summary
 * 仪表盘数据：订单数/销售额、用户数、每日订单、商品分类分布。
 * 订单数统计未取消的订单；销售额只算已付款的（未付款订单还没收到钱）。
 * 四个查询互不依赖，用 Promise.all 并行执行。
 */
const getOrderSummary = expressAsyncHandler(async (req, res) => {
  const notCancelled = { isCancelled: { $ne: true } };
  const paidTotal = { $cond: ['$isPaid', '$totalPrice', 0] };

  const [orders, numUsers, dailyOrders, productCategories] = await Promise.all([
    Order.aggregate([
      { $match: notCancelled },
      {
        $group: {
          _id: null,
          numOrders: { $sum: 1 },
          totalSales: { $sum: paidTotal },
        },
      },
    ]),
    User.countDocuments(),
    Order.aggregate([
      { $match: notCancelled },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          orders: { $sum: 1 },
          sales: { $sum: paidTotal },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Product.aggregate([
      {
        $group: {
          _id: '$category',
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  // users 保持原来的数组结构，前端读 users[0].numUsers
  const users = [{ _id: null, numUsers }];
  res.send({ users, orders, dailyOrders, productCategories });
});

/** GET /api/orders/mine  当前用户的历史订单（已从历史中移除的不返回） */
const listMyOrders = expressAsyncHandler(async (req, res) => {
  const orders = await Order.find({
    user: req.user._id,
    hiddenFromHistory: { $ne: true },
  }).sort({ createdAt: -1 });
  res.send(orders);
});

/** GET /api/orders/:id  订单详情（支付页会先调这个）。只有下单本人或管理员能看 */
const getOrderById = expressAsyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) {
    res.status(404).send({ message: 'Order Not Found' });
    return;
  }
  if (!canAccessOrder(order, req.user)) {
    res.status(403).send({ message: 'You cannot view this order' });
    return;
  }
  res.send(order);
});

/**
 * PUT /api/orders/:id/pay
 * PayPal / Stripe 前端支付成功后回调这里。body 里只用到 id（支付网关的付款 id）：
 * 1. 只有下单本人能确认付款
 * 2. 回到 Stripe / PayPal 服务器核实付款状态、金额、归属（见 services/payments.js）
 * 3. 同一笔付款不能给两个订单用
 * 4. 仅当 isPaid 仍为 false 时才标记已付款并扣库存（防止重复回调把库存扣成负数）
 * 5. 库存用原子更新，最低钳在 0
 * 6. 收据邮件异步发，不阻塞响应（SMTP 超时曾导致前端重试 /pay）
 */
const payOrder = expressAsyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id).populate('user', 'name email');
  if (!order) {
    res.status(404).send({ message: 'Order Not Found' });
    return;
  }
  if (String(order.user?._id) !== String(req.user._id)) {
    res.status(403).send({ message: 'You cannot pay for this order' });
    return;
  }
  if (order.isCancelled) {
    res.status(400).send({ message: 'This order has been cancelled' });
    return;
  }
  if (order.isPaid) {
    res.send({ message: 'Order Paid', order });
    return;
  }

  const paymentId = typeof req.body.id === 'string' ? req.body.id.trim() : '';
  if (!paymentId) {
    res.status(400).send({ message: 'Missing payment id' });
    return;
  }

  const alreadyUsed = await Order.exists({
    _id: { $ne: order._id },
    'paymentResult.id': paymentId,
  });
  if (alreadyUsed) {
    res.status(400).send({ message: 'This payment has already been used' });
    return;
  }

  let paymentResult;
  try {
    if (order.paymentMethod === 'Stripe') {
      paymentResult = await verifyStripePayment(order, paymentId);
    } else if (order.paymentMethod === 'PayPal') {
      paymentResult = await verifyPaypalPayment(order, paymentId, req.body);
    } else {
      throw new PaymentError('Unsupported payment method');
    }
  } catch (err) {
    if (err instanceof PaymentError) {
      res.status(err.status).send({ message: err.message });
      return;
    }
    console.error('Payment verification error:', err);
    res.status(502).send({
      message: 'We could not verify your payment. Please contact us before paying again.',
    });
    return;
  }

  const updatedOrder = await Order.findOneAndUpdate(
    { _id: order._id, isPaid: false, isCancelled: { $ne: true } },
    {
      $set: {
        isPaid: true,
        paidAt: Date.now(),
        paymentResult,
      },
    },
    { returnDocument: 'after' }
  ).populate('user', 'name email');

  if (!updatedOrder) {
    const existing = await Order.findById(req.params.id).populate(
      'user',
      'name email'
    );
    if (!existing) {
      res.status(404).send({ message: 'Order Not Found' });
      return;
    }
    if (existing.isCancelled) {
      res.status(400).send({ message: 'This order has been cancelled' });
      return;
    }
    res.send({ message: 'Order Paid', order: existing });
    return;
  }

  const conflictItems = [];
  for (const item of updatedOrder.orderItems) {
    const qty = Number(item.quantity) || 0;
    if (qty <= 0) continue;

    const deducted = await Product.findOneAndUpdate(
      { _id: item.product, countInStock: { $gte: qty } },
      { $inc: { countInStock: -qty, sold: qty } },
      { returnDocument: 'after' }
    );

    if (!deducted) {
      // 付款期间商品被别人买走了：库存钳在 0，记下来交给管理员处理（退款）
      conflictItems.push(item.name);
      await Product.findOneAndUpdate({ _id: item.product }, [
        {
          $set: {
            countInStock: {
              $max: [0, { $subtract: ['$countInStock', qty] }],
            },
            sold: { $add: [{ $ifNull: ['$sold', 0] }, qty] },
          },
        },
      ]);
    }
  }

  if (conflictItems.length) {
    updatedOrder.stockConflict = true;
    await updatedOrder.save();
    console.warn(`Order ${updatedOrder._id} paid but out of stock:`, conflictItems);
    transporter
      .sendMail({
        from: config.EMAIL_FROM,
        to: config.ADMIN_EMAIL,
        subject: `Action needed: order ${updatedOrder._id} paid but out of stock`,
        html: `<p>Order <strong>${escapeHtml(updatedOrder._id)}</strong> was paid
          (${escapeHtml(updatedOrder.paymentMethod)} ${escapeHtml(paymentResult.id)}),
          but these items were already sold out:</p>
          <ul>${conflictItems.map((name) => `<li>${escapeHtml(name)}</li>`).join('')}</ul>
          <p>Please contact the customer (${escapeHtml(updatedOrder.user.email)}) and issue a refund.</p>`,
      })
      .catch((error) => console.error('Error sending stock conflict email:', error));
  }

  res.send({ message: 'Order Paid', order: updatedOrder });

  if (
    updatedOrder.paymentMethod === 'PayPal' ||
    updatedOrder.paymentMethod === 'Stripe'
  ) {
    transporter
      .sendMail({
        from: config.EMAIL_FROM,
        to: updatedOrder.user.email,
        subject: `${updatedOrder.paymentMethod} Purchase Receipt from antiquepox.com`,
        html: payOrderEmailTemplate(updatedOrder),
      })
      .then((info) => console.log('Email sent:', info.messageId))
      .catch((error) => console.error('Error sending email:', error));
  }
});

/**
 * PUT /api/orders/:id/shipped  （路由上要求管理员）
 * 管理员填写承运商、运单号、预计天数后标已发货，并给顾客发物流邮件。
 */
const shipOrder = expressAsyncHandler(async (req, res) => {
  const orderId = req.params.id;
  const order = await Order.findById(orderId).populate('user', 'name email');

  if (!order) {
    res.status(404).send({ message: 'Order Not Found' });
    return;
  }

  if (order.isCancelled) {
    res.status(400).send({ message: 'Cancelled orders cannot be shipped' });
    return;
  }

  if (!order.isPaid) {
    res.status(400).send({ message: 'Unpaid orders cannot be shipped' });
    return;
  }

  order.isShipped = true;
  order.shippedAt = Date.now();
  order.deliveryDays = req.body.deliveryDays;
  order.carrierName = req.body.carrierName;
  order.trackingNumber = req.body.trackingNumber;

  try {
    const updatedOrder = await order.save();
    await sendShippingConfirmationEmail(updatedOrder);
    res.send({ message: 'Order Shipped', order: updatedOrder });
  } catch (error) {
    console.error('Error updating order:', error);
    res.status(500).send({ message: 'Failed to ship order' });
  }
});

/**
 * PUT /api/orders/:id/cancel
 * 付款前取消订单。库存是付款时才扣的，所以这里不回补库存。
 * 仅订单本人或管理员可取消；已付款 / 已发货 / 已取消的不能再取消。
 */
const cancelOrder = expressAsyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) {
    res.status(404).send({ message: 'Order Not Found' });
    return;
  }

  const isOwner = String(order.user) === String(req.user._id);
  if (!isOwner && !req.user.isAdmin) {
    res.status(403).send({ message: 'You cannot cancel this order' });
    return;
  }

  if (order.isCancelled) {
    res.send({ message: 'Order Cancelled', order });
    return;
  }

  if (order.isPaid) {
    res.status(400).send({ message: 'Paid orders cannot be cancelled' });
    return;
  }

  if (order.isShipped) {
    res.status(400).send({ message: 'Shipped orders cannot be cancelled' });
    return;
  }

  const updatedOrder = await Order.findOneAndUpdate(
    { _id: req.params.id, isPaid: false, isCancelled: { $ne: true } },
    {
      $set: {
        isCancelled: true,
        cancelledAt: Date.now(),
      },
    },
    { returnDocument: 'after' }
  );

  if (!updatedOrder) {
    const existing = await Order.findById(req.params.id);
    if (!existing) {
      res.status(404).send({ message: 'Order Not Found' });
      return;
    }
    if (existing.isPaid) {
      res.status(400).send({ message: 'Paid orders cannot be cancelled' });
      return;
    }
    res.send({ message: 'Order Cancelled', order: existing });
    return;
  }

  res.send({ message: 'Order Cancelled', order: updatedOrder });
});

const hideHistoryFields = (order) => {
  const updates = {
    hiddenFromHistory: true,
    hiddenFromHistoryAt: Date.now(),
  };
  if (!order.isPaid && !order.isCancelled) {
    updates.isCancelled = true;
    updates.cancelledAt = Date.now();
  }
  return updates;
};

/**
 * PUT /api/orders/:id/hide
 * 用户从自己的 Order History 移除一条记录。后台订单列表仍保留。
 * 未付款订单会一并取消，避免留下看不见却仍待支付的订单。
 */
const hideMyOrder = expressAsyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) {
    res.status(404).send({ message: 'Order Not Found' });
    return;
  }

  if (String(order.user) !== String(req.user._id)) {
    res.status(403).send({ message: 'You cannot remove this order from history' });
    return;
  }

  if (order.hiddenFromHistory) {
    res.send({ message: 'Order removed from history', order });
    return;
  }

  const updatedOrder = await Order.findOneAndUpdate(
    { _id: order._id, user: req.user._id },
    { $set: hideHistoryFields(order) },
    { returnDocument: 'after' }
  );

  res.send({
    message: 'Order removed from history',
    order: updatedOrder || order,
  });
});

/**
 * PUT /api/orders/mine/hide
 * 清空当前用户的 Order History。未付款订单会一并取消。
 */
const hideAllMyOrders = expressAsyncHandler(async (req, res) => {
  const now = Date.now();
  const owner = { user: req.user._id, hiddenFromHistory: { $ne: true } };

  await Order.updateMany(
    { ...owner, isPaid: false, isCancelled: { $ne: true } },
    {
      $set: {
        isCancelled: true,
        cancelledAt: now,
        hiddenFromHistory: true,
        hiddenFromHistoryAt: now,
      },
    }
  );

  const result = await Order.updateMany(owner, {
    $set: {
      hiddenFromHistory: true,
      hiddenFromHistoryAt: now,
    },
  });

  res.send({
    message: 'Order history cleared',
    hidden: result.modifiedCount,
  });
});

/** DELETE /api/orders/:id  管理员删除订单记录 */
const deleteOrder = expressAsyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (order) {
    await order.deleteOne();
    res.send({ message: 'Order Deleted' });
  } else {
    res.status(404).send({ message: 'Order Not Found' });
  }
});

module.exports = {
  listOrdersAdmin,
  checkOrderStock,
  createOrder,
  getOrderSummary,
  listMyOrders,
  getOrderById,
  payOrder,
  shipOrder,
  cancelOrder,
  hideMyOrder,
  hideAllMyOrders,
  deleteOrder,
};
