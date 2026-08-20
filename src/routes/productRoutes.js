/**
 * 商品路由  挂载前缀：/api/products
 *
 * 公开：列表、搜索、分类、按 slug/id 取详情、登录用户发评价
 * 管理员：创建占位商品、编辑、删除、分页后台列表
 *
 * 注意路由注册顺序：/admin、/search、/categories、/slug/:slug 必须写在 /:id 前面，
 * 否则 Express 会把 "admin" 当成 id。
 */

const express = require('express');
const expressAsyncHandler = require('express-async-handler');
const Product = require('../models/productModel.js');
const { isAuth, isAdmin } = require('../utils.js');

const productRouter = express.Router();

/** GET /api/products  画廊页用：返回全部商品，不分页 */
productRouter.get('/', async (req, res) => {
  const products = await Product.find();
  res.send(products);
});

/**
 * POST /api/products
 * 管理员创建一件占位商品（名字带时间戳避免 unique 冲突），
 * 随后跳转到编辑页再填真实信息。
 */
productRouter.post(
  '/',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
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
  })
);

/** PUT /api/products/:id  管理员保存编辑表单 */
productRouter.put(
  '/:id',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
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
  })
);

/** DELETE /api/products/:id  管理员删除一件商品 */
productRouter.delete(
  '/:id',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
    const product = await Product.findById(req.params.id);
    if (product) {
      await product.deleteOne();
      res.send({ message: 'Product Deleted' });
    } else {
      res.status(404).send({ message: 'Product Not Found' });
    }
  })
);

/**
 * POST /api/products/:id/reviews
 * 登录用户给商品写评价。同一用户名只能评一次。
 * 写入后重算平均分 rating 和条数 numReviews。
 */
productRouter.post(
  '/:id/reviews',
  isAuth,
  expressAsyncHandler(async (req, res) => {
    const productId = req.params.id;
    const product = await Product.findById(productId);
    if (product) {
      // 旧数据可能没有 reviews 字段，先保证是数组再 find
      if (!product.reviews) product.reviews = [];
      if (product.reviews.find((x) => x.name === req.user.name)) {
        return res
          .status(400)
          .send({ message: 'You already submitted a review' });
      }

      const review = {
        name: req.user.name,
        rating: Number(req.body.rating),
        comment: req.body.comment,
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
  })
);

const PAGE_SIZE = 12; // 首页 / 搜索 / 后台列表默认每页 12 条

/**
 * GET /api/products/admin?page=1
 * 后台商品列表，带分页。skip = 每页条数 × (页码 - 1)
 */
productRouter.get(
  '/admin',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
    const { query } = req;
    const page = query.page || 1;
    const pageSize = query.pageSize || PAGE_SIZE;

    const products = await Product.find()
      .skip(pageSize * (page - 1))
      .limit(pageSize);
    const countProducts = await Product.countDocuments();
    res.send({
      products,
      totalProducts: countProducts,
      page,
      pages: Math.ceil(countProducts / pageSize),
    });
  })
);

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
productRouter.get(
  '/search',
  expressAsyncHandler(async (req, res) => {
    const { query } = req;
    const pageSize = query.pageSize || PAGE_SIZE;
    const page = query.page || 1;
    const category = query.category || '';
    const price = query.price || '';
    const rating = query.rating || '';
    const order = query.order || '';
    const searchQuery = query.query || '';

    // $regex + i：名称模糊、不区分大小写
    const queryFilter =
      searchQuery && searchQuery !== 'all'
        ? {
            name: {
              $regex: searchQuery,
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
    // 1 升序便宜在前，-1 降序贵的/新的在前
    const sortOrder =
      order === 'featured'
        ? { featured: -1 }
        : order === 'lowest'
        ? { price: 1 }
        : order === 'highest'
        ? { price: -1 }
        : order === 'toprated'
        ? { rating: -1 }
        : order === 'newest'
        ? { createdAt: -1 }
        : { _id: -1 };

    const products = await Product.find({
      ...queryFilter,
      ...categoryFilter,
      ...priceFilter,
      ...ratingFilter,
    })
      .sort(sortOrder)
      .skip(pageSize * (page - 1))
      .limit(pageSize);

    const countProducts = await Product.countDocuments({
      ...queryFilter,
      ...categoryFilter,
      ...priceFilter,
      ...ratingFilter,
    });
    res.send({
      products,
      countProducts,
      page,
      pages: Math.ceil(countProducts / pageSize),
    });
  })
);

/** GET /api/products/categories  去重后的分类数组，给 Header / 侧边栏 */
productRouter.get(
  '/categories',
  expressAsyncHandler(async (req, res) => {
    const categories = await Product.find().distinct('category');
    res.send(categories);
  })
);

/** GET /api/products/slug/:slug  详情页按 SEO slug 取一件 */
productRouter.get('/slug/:slug', async (req, res) => {
  const product = await Product.findOne({ slug: req.params.slug });
  if (product) {
    res.send(product);
  } else {
    res.status(404).send({ message: 'Product Not Found' });
  }
});

/** GET /api/products/:id  购物车加购前按 MongoDB _id 再查一次库存 */
productRouter.get('/:id', async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (product) {
    res.send(product);
  } else {
    res.status(404).send({ message: 'Product Not Found' });
  }
});

module.exports = productRouter;
