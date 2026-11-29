/**
 * 种子数据控制器
 *
 * 把 src/data.js 里的示例用户和商品一次性写入数据库。
 * 每次访问都会先清空 products、users 再插入，会覆盖已有数据。
 *
 * 安全措施：
 *   - 必须在 .env 设 ALLOW_SEED=true 才能调用（以前任何人访问 /api/seed 就能清空线上数据）
 *   - 管理员初始密码取自 .env 的 SEED_USER_PASSWORD，不再写死在源码里
 */

const bcrypt = require('bcryptjs');
const expressAsyncHandler = require('express-async-handler');
const config = require('../config.js');
const Product = require('../models/productModel.js');
const User = require('../models/userModel.js');
const data = require('../data.js');

const seedDatabase = expressAsyncHandler(async (req, res) => {
  if (!config.ALLOW_SEED) {
    res.status(403).send({ message: 'Seeding is disabled. Set ALLOW_SEED=true in .env to enable it.' });
    return;
  }
  if (!config.SEED_USER_PASSWORD) {
    res.status(400).send({ message: 'Set SEED_USER_PASSWORD in .env before seeding.' });
    return;
  }

  const password = await bcrypt.hash(config.SEED_USER_PASSWORD, 10);
  const users = data.users.map((user) => ({ ...user, password }));

  await Product.deleteMany({});
  const createdProducts = await Product.insertMany(data.products);

  await User.deleteMany({});
  const createdUsers = await User.insertMany(users);

  res.send({
    createdProducts: createdProducts.length,
    createdUsers: createdUsers.map((u) => u.email),
  });
});

module.exports = { seedDatabase };
