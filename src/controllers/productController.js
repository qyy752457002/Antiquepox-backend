/**
 * 商品控制器
 *
 * 接收 /api/products 的请求，调用 Product 模型，返回 JSON 给前端。
 */

const expressAsyncHandler = require('express-async-handler');
const Product = require('../models/productModel.js');
const { parsePagination } = require('../utils.js');

/** GET /api/products  画廊页用：返回全部商品，不分页 */
const listProducts = expressAsyncHandler(async (req, res) => {
  const products = await Product.find();
  res.send(products);
});

/**
 * POST /api/products
 * 管理员创建一件占位商品（名字带时间戳避免 unique 冲突），
 * 随后跳转到编辑页再填真实信息。
 */
const createProduct = expressAsyncHandler(async (req, res) => {
  const newProduct = new Product({
    name: 'name' + Date.now(),
    slug: 'name' + Date.now(),
    image: '/images/p1.jpg',
    price: 0,
    category: 'category',
    from: 'from',
    finish: 'finish',
    countInStock: 0,
    rating: 0,
    numReviews: 0,
    description: 'description',
  });
  const product = await newProduct.save();
  res.send({ message: 'Product Created', product });
});

/** PUT /api/products/:id  管理员保存编辑表单 */
const updateProduct = expressAsyncHandler(async (req, res) => {
  const productId = req.params.id;
  const product = await Product.findById(productId);
  if (product) {
    product.name = req.body.name;
    product.slug = req.body.slug;
    product.price = req.body.price;
    product.image = req.body.image;
    product.images = req.body.images;
    product.category = req.body.category;
    product.from = req.body.from;
    product.finish = req.body.finish;
    product.countInStock = req.body.countInStock;
    product.description = req.body.description;
    await product.save();
    res.send({ message: 'Product Updated' });
  } else {
    res.status(404).send({ message: 'Product Not Found' });
  }
});

/** DELETE /api/products/:id  管理员删除一件商品 */
const deleteProduct = expressAsyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (product) {
    await product.deleteOne();
    res.send({ message: 'Product Deleted' });
  } else {
    res.status(404).send({ message: 'Product Not Found' });
  }
});

/**
 * POST /api/products/:id/reviews
 * 登录用户给商品写评价。同一用户只能评一次（按用户 id 判断；
 * 以前按用户名判断，同名的两个人会互相挡住，改名后又能再评一次）。
 * 写入后重算平均分 rating 和条数 numReviews。
 */
const createReview = expressAsyncHandler(async (req, res) => {
  const rating = Number(req.body.rating);
  const comment =
    typeof req.body.comment === 'string' ? req.body.comment.trim() : '';
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).send({ message: 'Please choose a rating from 1 to 5' });
  }
  if (!comment) {
    return res.status(400).send({ message: 'Please write a comment' });
  }

  const productId = req.params.id;
  const product = await Product.findById(productId);
  if (product) {
    if (!product.reviews) product.reviews = [];
    const alreadyReviewed = product.reviews.some((x) =>
      x.user
        ? String(x.user) === String(req.user._id)
        : x.name === req.user.name
    );
    if (alreadyReviewed) {
      return res
        .status(400)
        .send({ message: 'You already submitted a review' });
    }

    const review = {
      name: req.user.name,
      user: req.user._id,
      rating,
      comment,
    };
    product.reviews.push(review);
    product.numReviews = product.reviews.length;
    product.rating =
      product.reviews.reduce((a, c) => c.rating + a, 0) /
      product.reviews.length;
    const updatedProduct = await product.save();
    res.status(201).send({
      message: 'Review Created',
      review: updatedProduct.reviews[updatedProduct.reviews.length - 1],
      numReviews: product.numReviews,
      rating: product.rating,
    });
  } else {
    res.status(404).send({ message: 'Product Not Found' });
  }
});

/**
 * GET /api/products/admin?page=1
 * 后台商品列表，带分页。skip = 每页条数 × (页码 - 1)
 */
const listProductsAdmin = expressAsyncHandler(async (req, res) => {
  const { page, pageSize, skip } = parsePagination(req.query);

  const [products, countProducts] = await Promise.all([
    Product.find().sort({ _id: 1 }).skip(skip).limit(pageSize),
    Product.countDocuments(),
  ]);
  res.send({
    products,
    totalProducts: countProducts,
    page,
    pages: Math.ceil(countProducts / pageSize),
  });
});

/**
 * GET /api/products/search
 * 首页和搜索页共用。查询参数：
 *   query     名称关键字，all 表示不限
 *   category  分类
 *   price     区间，格式 "min-max"，如 1-50
 *   rating    最低星级
 *   order     featured | lowest | highest | toprated | newest
 *   page / pageSize
 */
const searchProducts = expressAsyncHandler(async (req, res) => {
  const { query } = req;
  const { page, pageSize, skip } = parsePagination(query);
  const category = query.category || '';
  const price = query.price || '';
  const rating = query.rating || '';
  const order = query.order || '';
  const searchQuery = typeof query.query === 'string' ? query.query.slice(0, 100) : '';

  // 转义正则特殊字符：否则用户输入 "(a+)+$" 之类会让 MongoDB 回溯卡死（ReDoS），
  // 输入 "." 或 "*" 也会得到意外结果
  const escapedQuery = searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const queryFilter =
    searchQuery && searchQuery !== 'all'
      ? {
          name: {
            $regex: escapedQuery,
            $options: 'i',
          },
        }
      : {};
  const categoryFilter = category && category !== 'all' ? { category } : {};
  const ratingFilter =
    rating && rating !== 'all'
      ? {
          rating: {
            $gte: Number(rating),
          },
        }
      : {};
  const priceFilter =
    price && price !== 'all'
      ? {
          price: {
            $gte: Number(price.split('-')[0]),
            $lte: Number(price.split('-')[1]),
          },
        }
      : {};
  // featured：没有单独的“推荐”字段，按销量排序（卖得多的排前面），销量相同按新到旧
  const sortOrder =
    order === 'featured'
      ? { sold: -1, _id: -1 }
      : order === 'lowest'
        ? { price: 1 }
        : order === 'highest'
          ? { price: -1 }
          : order === 'toprated'
            ? { rating: -1 }
            : order === 'newest'
              ? { createdAt: -1 }
              : { _id: -1 };

  const filter = {
    ...queryFilter,
    ...categoryFilter,
    ...priceFilter,
    ...ratingFilter,
  };

  const [products, countProducts] = await Promise.all([
    Product.find(filter).sort(sortOrder).skip(skip).limit(pageSize),
    Product.countDocuments(filter),
  ]);
  res.send({
    products,
    countProducts,
    page,
    pages: Math.ceil(countProducts / pageSize),
  });
});

/** GET /api/products/categories  去重后的分类数组，给 Header / 侧边栏 */
const listCategories = expressAsyncHandler(async (req, res) => {
  const categories = await Product.find().distinct('category');
  res.send(categories);
});

/** GET /api/products/slug/:slug  详情页按 SEO slug 取一件 */
const getProductBySlug = expressAsyncHandler(async (req, res) => {
  const product = await Product.findOne({ slug: req.params.slug });
  if (product) {
    res.send(product);
  } else {
    res.status(404).send({ message: 'Product Not Found' });
  }
});

/** GET /api/products/:id  购物车加购前按 MongoDB _id 再查一次库存 */
const getProductById = expressAsyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (product) {
    res.send(product);
  } else {
    res.status(404).send({ message: 'Product Not Found' });
  }
});

module.exports = {
  listProducts,
  createProduct,
  updateProduct,
  deleteProduct,
  createReview,
  listProductsAdmin,
  searchProducts,
  listCategories,
  getProductBySlug,
  getProductById,
};
