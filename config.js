/**
 * 后端全局配置
 *
 * 从 backend/.env 读取环境变量，提供给 server、路由、支付、邮件使用。
 * src/config.js 只是把本文件再导出一次，方便 src 里用 require('./config.js')。
 *
 * 注意：.env 里叫 MONGODB_URI，这里对外字段名是 MONGODB_URL，调用处不要混用。
 */

const dotenv = require('dotenv');

// 读取当前工作目录（一般是 backend/）下的 .env，写入 process.env
dotenv.config();

module.exports = {
  // HTTP 监听端口，默认 8000，前端 REACT_APP_API_URL 要与此一致
  PORT: process.env.PORT || 8000,

  // 签发 / 校验 JWT 的密钥。生产环境务必换成足够长的随机字符串
  JWT_SECRET: process.env.JWT_SECRET || 'asianantiques',

  // MongoDB 连接串。Atlas 示例：
  // mongodb+srv://用户:密码@集群.mongodb.net/库名?appName=Antiquepox
  // 斜杠后面必须写库名，否则会落到默认库 test
  MONGODB_URL: process.env.MONGODB_URI || 'mongodb://localhost/frontend',

  // PayPal REST 应用的 Client ID；空则接口返回沙箱占位 'sb'
  PAYPAL_CLIENT_ID: process.env.PAYPAL_CLIENT_ID || 'sb',

  // Stripe：前端 Elements 用可发布密钥，后端创建 PaymentIntent 用密钥
  STRIPE_PUBLISHABLE_KEY:
    process.env.STRIPE_PUBLISHABLE_KEY || 'your_stripe_publishable_key',
  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || 'your_stripe_secret_key',

  // Cloudinary：后台上传商品图。CLOUDINARY_URL 备用，当前上传走下面三项
  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME || 'name',
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY || 'apiKey',
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET || 'secretAccessKey',
  CLOUDINARY_URL: process.env.CLOUDINARY_URL || 'secretKey',

  // Nodemailer Gmail 账号。密码必须用 Google「应用专用密码」，不是登录密码
  NODE_USER: process.env.NODE_USER,
  NODE_PASSWORD: process.env.NODE_PASSWORD,
};
