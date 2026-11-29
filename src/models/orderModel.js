/**
 * 订单模型 Order
 *
 * 对应集合 orders。下单时把购物车快照写进 orderItems，
 * 之后库存变化不影响这份历史记录。
 */

const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema(
  {
    // 下单瞬间的商品快照：名称、数量、价格、图片都冗余保存
    orderItems: [
      {
        slug: { type: String, required: true },
        name: { type: String, required: true },
        quantity: { type: Number, required: true },
        image: { type: String, required: true },
        price: { type: Number, required: true },
        // 指向原商品，付款成功后用它去扣库存
        product: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Product',
          required: true,
        },
      },
    ],
    // 收货地址。字段名是 states（不是 state），要和前端 ShippingAddress 一致
    shippingAddress: {
      fullName: { type: String, required: true },
      address: { type: String, required: true },
      city: { type: String, required: true },
      states: { type: String, required: true },
      postalCode: { type: String, required: true },
      country: { type: String, required: true },
    },
    paymentMethod: { type: String, required: true }, // 'PayPal' 或 'Stripe'
    // Stripe：为本订单创建的 PaymentIntent，重复点“支付”时复用，不再每次新建
    stripePaymentIntentId: { type: String },
    // 支付网关回传的结果，付款成功后写入
    paymentResult: {
      id: String,
      status: String,
      update_time: String,
      email_address: String,
    },
    itemsPrice: { type: Number, required: true }, // 商品小计
    shippingPrice: { type: Number, required: true }, // 运费
    taxPrice: { type: Number, required: true }, // 税
    totalPrice: { type: Number, required: true }, // 应付总额
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, // 下单用户
    isPaid: { type: Boolean, default: false },
    // 已付款但扣库存时发现商品已被别人买走：需要管理员联系买家退款
    stockConflict: { type: Boolean, default: false },
    paidAt: { type: Date },
    isCancelled: { type: Boolean, default: false },
    cancelledAt: { type: Date },
    hiddenFromHistory: { type: Boolean, default: false },
    hiddenFromHistoryAt: { type: Date },
    isShipped: { type: Boolean, default: false },
    shippedAt: { type: Date },
    deliveryDays: { type: String }, // 预计送达天数（管理员发货时填写）
    carrierName: { type: String }, // 承运商
    trackingNumber: { type: String }, // 运单号
  },
  {
    timestamps: true,
  }
);

// 「我的订单」按用户 + 时间倒序查询
orderSchema.index({ user: 1, createdAt: -1 });
// 核实付款时检查同一笔付款是否已被其他订单使用
orderSchema.index({ 'paymentResult.id': 1 }, { sparse: true });

const Order = mongoose.model('Order', orderSchema);

module.exports = Order;
