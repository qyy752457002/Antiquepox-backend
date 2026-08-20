/**
 * 商品路由  挂载前缀：/api/products
 *
 * 只声明 URL、中间件、对应的 controller。处理逻辑在 productController。
 * /admin、/search、/categories、/slug/:slug 必须写在 /:id 前面。
 */

const express = require('express');
const { isAuth, isAdmin } = require('../utils.js');
const {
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
} = require('../controllers/productController.js');

const productRouter = express.Router();

productRouter.get('/', listProducts);
productRouter.post('/', isAuth, isAdmin, createProduct);
productRouter.put('/:id', isAuth, isAdmin, updateProduct);
productRouter.delete('/:id', isAuth, isAdmin, deleteProduct);
productRouter.post('/:id/reviews', isAuth, createReview);
productRouter.get('/admin', isAuth, isAdmin, listProductsAdmin);
productRouter.get('/search', searchProducts);
productRouter.get('/categories', listCategories);
productRouter.get('/slug/:slug', getProductBySlug);
productRouter.get('/:id', getProductById);

module.exports = productRouter;
