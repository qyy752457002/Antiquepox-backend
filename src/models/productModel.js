/**
 * 商品模型 Product
 * 对应 MongoDB 集合 products（mongoose 会把模型名转成小写复数）。
 * 首页、搜索、详情、后台商品管理、评价都读写这份文档。
 */

const mongoose = require('mongoose');

/**
 * 嵌套 schema：一条用户评价。
 * timestamps 为 true 时会自动加 createdAt / updatedAt，详情页用 createdAt 显示日期。
 */
const reviewSchema = new mongoose.Schema(
  {
    name: { type: String, required: true }, // 评价人显示名，一般等于当时登录用户的 name
    // 评价人 id：按 id 判断“是否已评价过”。旧评价没有这个字段，只能按 name 兜底
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    comment: { type: String, required: true }, // 评价正文
    rating: { type: Number, required: true, min: 1, max: 5 }, // 1～5 星
  },
  {
    timestamps: true,
  }
);

/**
 * 商品字段定义。
 * Schema 第一个参数是字段，第二个参数是配置（例如自动时间戳）。
 * type 表示存什么类型；required 表示必填；unique 表示全库不能重复。
 */
const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true }, // 商品名，全库不能重复
    slug: { type: String, required: true, unique: true }, // URL 友好标识，详情页 /product/:slug
    category: { type: String, required: true }, // 分类，如 Asian、Art，侧边栏筛选用
    image: { type: String, required: true }, // 主图路径，如 /images/1a.jpg，对应 frontend/public
    images: [String], // 额外相册图，可空数组
    price: { type: Number, required: true }, // 美元标价
    countInStock: { type: Number, required: true }, // 当前库存
    sold: { type: Number, default: 0 }, // 累计售出，付款成功后累加
    from: { type: String, required: true }, // 产地 / 来源国家
    finish: { type: String, required: true }, // 材质或工艺，如 Wood、Ceramic
    rating: { type: Number, required: true, default: 0 }, // 平均分，按 reviews 实时计算
    numReviews: { type: Number, required: true, default: 0 }, // 评价条数，等于 reviews.length
    reviews: [reviewSchema], // 评价列表；没有评价时必须是空数组
    description: { type: String, required: true }, // 详情文案
  },
  {
    timestamps: true,
  }
);

/**
 * 接口返回前，用真实 reviews 覆盖可能过期的 rating 和 numReviews。
 * 种子数据曾把每件商品写成 5 星、1 条评价，但 reviews 是空的。
 */
function applyReviewStats(ret) {
  const reviews = Array.isArray(ret.reviews) ? ret.reviews : [];
  ret.numReviews = reviews.length;
  ret.rating = reviews.length
    ? reviews.reduce((sum, review) => sum + Number(review.rating || 0), 0) /
    reviews.length
    : 0;
  return ret;
}

productSchema.set('toJSON', {
  transform(_doc, ret) {
    return applyReviewStats(ret);
  },
});

productSchema.set('toObject', {
  transform(_doc, ret) {
    return applyReviewStats(ret);
  },
});

// 把没有真实评价、却有假评分的旧文档改回 0。
productSchema.statics.syncEmptyReviewStats = async function () {
  await this.updateMany(
    {
      $and: [
        { $or: [{ reviews: { $exists: false } }, { reviews: { $size: 0 } }] },
        { $or: [{ numReviews: { $ne: 0 } }, { rating: { $ne: 0 } }] },
      ],
    },
    { $set: { rating: 0, numReviews: 0, reviews: [] } }
  );
};

// 付款接口曾重复扣库存，把已卖光的商品写成负数；启动时钳回 0。
productSchema.statics.clampNegativeStock = async function () {
  await this.updateMany(
    { countInStock: { $lt: 0 } },
    { $set: { countInStock: 0 } }
  );
};

// 搜索页常用的筛选 / 排序字段
productSchema.index({ category: 1 });
productSchema.index({ price: 1 });
productSchema.index({ createdAt: -1 });

const Product = mongoose.model('Product', productSchema);

module.exports = Product; 