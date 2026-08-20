/**
 * 种子数据路由  GET /api/seed
 *
 * 只声明 URL。写入示例数据在 seedController。
 */

const express = require('express');
const { seedDatabase } = require('../controllers/seedController.js');

const seedRouter = express.Router();

seedRouter.get('/', seedDatabase);

module.exports = seedRouter;
