/**
 * 订单路由  挂载前缀：/api/orders
 *
 * 只声明 URL、中间件、对应的 controller。处理逻辑在 orderController。
 * /admin、/summary、/mine 必须写在 /:id 前面。
 */

const express = require('express');
const { isAuth, isAdmin } = require('../utils.js');
const {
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
} = require('../controllers/orderController.js');

const orderRouter = express.Router();

orderRouter.get('/admin', isAuth, isAdmin, listOrdersAdmin);
orderRouter.post('/', isAuth, createOrder);
orderRouter.get('/summary', isAuth, isAdmin, getOrderSummary);
orderRouter.get('/mine', isAuth, listMyOrders);
orderRouter.put('/mine/hide', isAuth, hideAllMyOrders);
orderRouter.get('/:id', isAuth, getOrderById);
orderRouter.get('/:id/stock', isAuth, checkOrderStock);
orderRouter.put('/:id/pay', isAuth, payOrder);
orderRouter.put('/:id/cancel', isAuth, cancelOrder);
orderRouter.put('/:id/hide', isAuth, hideMyOrder);
orderRouter.put('/:id/shipped', isAuth, isAdmin, shipOrder);
orderRouter.delete('/:id', isAuth, isAdmin, deleteOrder);

module.exports = orderRouter;
