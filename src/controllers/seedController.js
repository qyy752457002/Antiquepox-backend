/**
 * 种子数据控制器
 *
 * 把 src/data.js 里的示例用户和商品一次性写入数据库。
 * 每次访问都会先清空 products、users 再插入，会覆盖已有数据，只适合开发环境。
 */

const Product = require('../models/productModel.js');
const data = require('../data.js');
const User = require('../models/userModel.js');

const seedDatabase = async (req, res) => {
  await Product.deleteMany({});
  const createdProducts = await Product.insertMany(data.products);

  await User.deleteMany({});
  const createdUsers = await User.insertMany(data.users);

  res.send({ createdProducts, createdUsers });
};

module.exports = { seedDatabase };
