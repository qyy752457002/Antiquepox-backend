/**
 * 后端全局配置
 *
 * 从 backend/.env 读取环境变量，提供给 server、路由、支付、邮件使用。
 * src 内用 require('./config.js') 或 require('../config.js') 引用。
 *
 * 注意：.env 里叫 MONGODB_URI，这里对外字段名是 MONGODB_URL，调用处不要混用。
 *
 * 密钥类配置一律不给“占位默认值”：
 * 以前 JWT_SECRET 默认 'asianantiques'，任何人看到源码就能伪造管理员 token；
 * Stripe 默认 'your_stripe_secret_key' 让“未配置”检查永远为假。
 */

const dotenv = require('dotenv');

// 读取当前工作目录（一般是 backend/）下的 .env，写入 process.env
dotenv.config();

const isProduction = process.env.NODE_ENV === 'production';

// 缺 JWT_SECRET 直接拒绝启动，避免用可猜到的密钥签发 token
if (!process.env.JWT_SECRET) {
  throw new Error(
    'JWT_SECRET is not set. Add a long random string to backend/.env before starting the server.'
  );
}

// 前端站点根地址：拼重置密码链接，也作为默认的 CORS 白名单
const BASE_URL = (
  process.env.BASE_URL ||
  (isProduction ? 'https://antiquepox.com' : 'http://localhost:3000')
).replace(/\/$/, '');

// 允许跨域访问 API 的前端地址，逗号分隔；不配则用 BASE_URL + 本地开发端口
const CORS_ORIGINS = (
  process.env.CORS_ORIGINS ||
  [BASE_URL, 'http://localhost:3000', 'http://localhost:3001'].join(',')
)
  .split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

module.exports = {
  isProduction,

  // HTTP 监听端口，默认 8000，前端 REACT_APP_API_URL 要与此一致
  PORT: process.env.PORT || 8000,

  // 签发 / 校验 JWT 的密钥（必填，见上方检查）
  JWT_SECRET: process.env.JWT_SECRET,

  // MongoDB 连接串。Atlas 示例：
  // mongodb+srv://用户:密码@集群.mongodb.net/库名?appName=Antiquepox
  // 斜杠后面必须写库名，否则会落到默认库 test
  MONGODB_URL: process.env.MONGODB_URI || 'mongodb://localhost/frontend',

  BASE_URL,
  CORS_ORIGINS,

  // PayPal：Client ID 给前端 SDK；Client Secret 只在后端用来核实付款
  // 空 Client ID 时返回沙箱占位 'sb'
  PAYPAL_CLIENT_ID: process.env.PAYPAL_CLIENT_ID || 'sb',
  PAYPAL_CLIENT_SECRET: process.env.PAYPAL_CLIENT_SECRET || '',
  // PAYPAL_MODE=live 走正式环境，否则走沙箱
  PAYPAL_API_BASE:
    process.env.PAYPAL_API_BASE ||
    (process.env.PAYPAL_MODE === 'live'
      ? 'https://api-m.paypal.com'
      : 'https://api-m.sandbox.paypal.com'),

  // Stripe：前端 Elements 用可发布密钥，后端创建 / 核实 PaymentIntent 用密钥
  STRIPE_PUBLISHABLE_KEY: process.env.STRIPE_PUBLISHABLE_KEY || '',
  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || '',

  // Cloudinary：后台上传商品图
  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME || '',
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY || '',
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET || '',

  // Nodemailer Gmail 账号。密码必须用 Google「应用专用密码」，不是登录密码
  NODE_USER: process.env.NODE_USER,
  NODE_PASSWORD: process.env.NODE_PASSWORD,
  // 发件人地址；不配就用 NODE_USER（Gmail 也只允许用登录账号发信）
  EMAIL_FROM: process.env.EMAIL_FROM || process.env.NODE_USER,
  // 需要管理员处理的通知（如付款后发现库存不足）发到这里
  ADMIN_EMAIL: process.env.EMAIL_TO || process.env.NODE_USER,

  // /api/seed 会清空 users 和 products，必须显式设 ALLOW_SEED=true 才能用
  ALLOW_SEED: process.env.ALLOW_SEED === 'true',
  // 种子管理员账号的初始密码（不再写死在 data.js 里）
  SEED_USER_PASSWORD: process.env.SEED_USER_PASSWORD || '',
};
