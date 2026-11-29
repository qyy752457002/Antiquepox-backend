/**
 * 库存工具
 *
 * 库存在付款成功时才扣（见 orderController.payOrder）。
 * 为了尽量不向买家收“已经卖掉的古董”的钱，开始付款前用 findOutOfStockItem 再查一次：
 *   - Stripe：创建 PaymentIntent 前（stripeController）
 *   - PayPal：前端弹出 PayPal 窗口前调用 GET /api/orders/:id/stock
 */

const Product = require('../models/productModel.js');

/** 返回订单里第一件库存不足的商品；全部有货则返回 null */
const findOutOfStockItem = async (orderItems) => {
  const ids = orderItems.map((item) => item.product);
  const products = await Product.find({ _id: { $in: ids } })
    .select('countInStock')
    .lean();
  const stock = new Map(products.map((p) => [String(p._id), p.countInStock]));
  return (
    orderItems.find(
      (item) => (stock.get(String(item.product)) ?? 0) < item.quantity
    ) || null
  );
};

module.exports = { findOutOfStockItem };
