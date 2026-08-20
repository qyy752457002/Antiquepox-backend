/**
 * 订单路由  挂载前缀：/api/orders
 *
 * 登录用户：下单、查自己的订单、查单条、确认付款
 * 管理员：分页列表、仪表盘汇总、删单、标已发货
 *
 * /admin、/summary、/mine 必须写在 /:id 前面。
 */

const express = require('express');
const expressAsyncHandler = require('express-async-handler');
const Order = require('../models/orderModel.js');
const User = require('../models/userModel.js');
const Product = require('../models/productModel.js');
const {
  isAuth,
  isAdmin,
  payOrderEmailTemplate,
  shipOrderEmailTemplate,
  sendShippingConfirmationEmail,
  transporter,
} = require('../utils.js');

const orderRouter = express.Router();

const PAGE_SIZE = 12;

/** GET /api/orders/admin  后台订单分页 */
orderRouter.get(
  '/admin',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
    const { query } = req;
    const page = query.page || 1;
    const pageSize = query.pageSize || PAGE_SIZE;

    const orders = await Order.find()
      .populate('user', 'name email')
      .sort({ createdAt: -1 })
      .skip(pageSize * (page - 1))
      .limit(pageSize);
    const countOrders = await Order.countDocuments();
    res.send({
      orders,
      totalOrders: countOrders,
      page,
      pages: Math.ceil(countOrders / pageSize),
    });
  })
);

/** GET /api/orders  管理员取全部订单，并把 user 展开成 name/email */
orderRouter.get(
  '/',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
    const orders = await Order.find().populate('user', 'name email');
    res.send(orders);
  })
);

/**
 * POST /api/orders
 * 从购物车创建订单。orderItems 里把前端的商品 _id 写到 product 字段，供付款后扣库存。
 * 此时尚未付款，isPaid 仍为 false。
 */
orderRouter.post(
  '/',
  isAuth,
  expressAsyncHandler(async (req, res) => {
    const orderItems = req.body.orderItems || [];
    if (orderItems.length === 0) {
      res.status(400).send({ message: 'Cart is empty' });
      return;
    }

    for (const item of orderItems) {
      const product = await Product.findById(item._id);
      const quantity = Number(item.quantity) || 0;
      if (!product || product.countInStock < quantity) {
        res.status(400).send({
          message: `${item.name || 'Product'} is out of stock`,
        });
        return;
      }
    }

    const newOrder = new Order({
      orderItems: orderItems.map((x) => ({ ...x, product: x._id })),
      shippingAddress: req.body.shippingAddress,
      paymentMethod: req.body.paymentMethod,
      itemsPrice: req.body.itemsPrice,
      shippingPrice: req.body.shippingPrice,
      taxPrice: req.body.taxPrice,
      totalPrice: req.body.totalPrice,
      user: req.user._id,
    });

    const order = await newOrder.save();
    res.status(201).send({ message: 'New Order Created', order });
  })
);

/**
 * GET /api/orders/summary
 * 仪表盘数据：用聚合管道统计订单数/销售额、用户数、每日订单、商品分类分布。
 * $group _id:null 表示全表聚成一条。
 */
orderRouter.get(
  '/summary',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
    const orders = await Order.aggregate([
      {
        $group: {
          _id: null,
          numOrders: { $sum: 1 },
          totalSales: { $sum: '$totalPrice' },
        },
      },
    ]);
    const users = await User.aggregate([
      {
        $group: {
          _id: null,
          numUsers: { $sum: 1 },
        },
      },
    ]);
    const dailyOrders = await Order.aggregate([
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          orders: { $sum: 1 },
          sales: { $sum: '$totalPrice' },
        },
      },
      { $sort: { _id: 1 } },
    ]);
    const productCategories = await Product.aggregate([
      {
        $group: {
          _id: '$category',
          count: { $sum: 1 },
        },
      },
    ]);
    res.send({ users, orders, dailyOrders, productCategories });
  })
);

/** GET /api/orders/mine  当前用户的历史订单 */
orderRouter.get(
  '/mine',
  isAuth,
  expressAsyncHandler(async (req, res) => {
    const orders = await Order.find({ user: req.user._id });
    res.send(orders);
  })
);

/** GET /api/orders/:id  订单详情（支付页会先调这个） */
orderRouter.get(
  '/:id',
  isAuth,
  expressAsyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (order) {
      res.send(order);
    } else {
      res.status(404).send({ message: 'Order Not Found' });
    }
  })
);

/**
 * PUT /api/orders/:id/pay
 * PayPal / Stripe 前端支付成功后回调这里：
 * 1. 仅当 isPaid 仍为 false 时才标记已付款并扣库存（防止重复回调把库存扣成负数）
 * 2. 库存用原子更新，最低钳在 0
 * 3. 收据邮件异步发，不阻塞响应（SMTP 超时曾导致前端重试 /pay）
 */
orderRouter.put(
  '/:id/pay',
  isAuth,
  expressAsyncHandler(async (req, res) => {
    const paymentResult = {
      id: req.body.id,
      status: req.body.status,
      update_time: req.body.update_time,
      email_address: req.body.email_address,
    };

    const updatedOrder = await Order.findOneAndUpdate(
      { _id: req.params.id, isPaid: false },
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
      res.send({ message: 'Order Paid', order: existing });
      return;
    }

    for (const item of updatedOrder.orderItems) {
      const qty = Number(item.quantity) || 0;
      if (qty <= 0) continue;

      const deducted = await Product.findOneAndUpdate(
        { _id: item.product, countInStock: { $gte: qty } },
        { $inc: { countInStock: -qty, sold: qty } },
        { returnDocument: 'after' }
      );

      if (!deducted) {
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

    res.send({ message: 'Order Paid', order: updatedOrder });

    if (
      updatedOrder.paymentMethod === 'PayPal' ||
      updatedOrder.paymentMethod === 'Stripe'
    ) {
      transporter
        .sendMail({
          from: process.env.EMAIL_FROM || process.env.NODE_USER,
          to: updatedOrder.user.email,
          subject: `${updatedOrder.paymentMethod} Purchase Receipt from antiquepox.com`,
          html: payOrderEmailTemplate(updatedOrder),
        })
        .then((info) => console.log('Email sent:', info.messageId))
        .catch((error) => console.error('Error sending email:', error));
    }
  })
);

/**
 * PUT /api/orders/:id/shipped
 * 管理员填写承运商、运单号、预计天数后标已发货，并给顾客发物流邮件。
 */
orderRouter.put(
  '/:id/shipped',
  isAuth,
  expressAsyncHandler(async (req, res) => {
    const orderId = req.params.id;
    const order = await Order.findById(orderId).populate('user', 'name email');

    if (!order) {
      res.status(404).send({ message: 'Order Not Found' });
      return;
    }

    order.isShipped = true;
    order.shippedAt = Date.now();
    order.deliveryDays = req.body.deliveryDays;
    order.carrierName = req.body.carrierName;
    order.trackingNumber = req.body.trackingNumber;

    const customerEmail = order.user.email;
    const shippingDetails = shipOrderEmailTemplate(order);

    const emailContent = {
      from: 'gabudemy@gmail.com',
      to: customerEmail,
      subject: 'Shipping notification from antiquepox.com',
      html: shippingDetails,
    };

    try {
      const updatedOrder = await order.save();
      await sendShippingConfirmationEmail(req, updatedOrder);
      res.send({ message: 'Order Shipped', order: updatedOrder });
    } catch (error) {
      console.error('Error updating order:', error);
      res.status(500).send({ message: 'Failed to ship order' });
    }
  })
);

/** DELETE /api/orders/:id  管理员删除订单记录 */
orderRouter.delete(
  '/:id',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (order) {
      await order.deleteOne();
      res.send({ message: 'Order Deleted' });
    } else {
      res.status(404).send({ message: 'Order Not Found' });
    }
  })
);

module.exports = orderRouter;
