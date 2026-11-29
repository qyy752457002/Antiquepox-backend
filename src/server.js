/**
 * Antiquepox 后端入口文件
 *
 * 职责：
 * 1. 连接 MongoDB
 * 2. 创建 Express 应用并挂载中间件 / 路由
 * 3. 生产环境下托管前端打包后的静态文件
 * 4. 监听端口启动 HTTP 服务
 *
 * 启动方式（在 backend 目录）：npm start  →  node src/server.js
 */

const dns = require('dns');
const path = require('path');
const mongoose = require('mongoose');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const multer = require('multer');

// 读取 .env 里的配置（缺 JWT_SECRET 会在这里直接报错退出）
const config = require('./config.js');
const { sanitizeRequest } = require('./utils.js');

/**
 * 本地开发的 Windows 机器上，Node 默认 DNS 解析 mongodb+srv 的 SRV 记录会报：
 *   querySrv ECONNREFUSED _mongodb._tcp.xxx.mongodb.net
 * 系统用 8.8.8.8 能解析，所以在连 Atlas 之前把 Node DNS 改成公共 DNS。
 * 只在非生产环境这样做：线上平台（Render 等）有自己的 DNS，不应被覆盖。
 * 也可以用 USE_PUBLIC_DNS=true / false 强制开关。
 * ipv4first：优先走 IPv4，避免部分网络 IPv6 不通导致超时。
 */
const usePublicDns =
  process.env.USE_PUBLIC_DNS !== undefined
    ? process.env.USE_PUBLIC_DNS === 'true'
    : !config.isProduction;
if (usePublicDns) {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
}
dns.setDefaultResultOrder('ipv4first');

// ---------- 业务路由（routes 只分发，handlers 在 controllers） ----------
const Product = require('./models/productModel.js');
const seedRouter = require('./routes/seedRoutes.js'); // 写入示例商品 / 用户
const stripeRouter = require('./routes/stripeRoutes.js'); // Stripe 支付密钥
const productRouter = require('./routes/productRoutes.js'); // 商品 CRUD、搜索、评价
const userRouter = require('./routes/userRoutes.js'); // 注册登录、资料、管理员用户管理
const orderRouter = require('./routes/orderRoutes.js'); // 下单、支付、发货、统计
const uploadRouter = require('./routes/uploadRoutes.js'); // 后台上传图片到 Cloudinary
const messageRouter = require('./routes/messageRoutes.js'); // 联系表单 / 站内留言

/**
 * strictQuery: true
 * 查询条件里出现 schema 未定义的字段时，mongoose 会丢掉这些字段而不是原样发给 MongoDB。
 * 避免拼写错误的字段悄悄变成“永远匹配不到”。
 */
mongoose.set('strictQuery', true);

const app = express();

/**
 * Render / 类似 PaaS 会在应用前面加反向代理，并带上 X-Forwarded-For。
 * 不信任代理时，express-rate-limit 无法按真实客户端 IP 限流，会抛
 * ERR_ERL_UNEXPECTED_X_FORWARDED_FOR。
 * 设为 1：只信任最近一跳代理，避免客户端伪造整条 X-Forwarded-For。
 */
app.set('trust proxy', 1);

/**
 * helmet：加一组安全响应头（X-Content-Type-Options、X-Frame-Options、HSTS 等），
 * 并去掉暴露框架信息的 X-Powered-By。
 */
app.use(helmet());

/**
 * CORS：只放行白名单里的前端地址（config.CORS_ORIGINS，默认 BASE_URL + localhost:3000/3001）。
 * 鉴权用的是 Authorization 头而不是 cookie，所以不需要 credentials。
 * 没有 Origin 头的请求（同源、curl、服务器之间调用）不受 CORS 影响，直接放行。
 */
app.use(
  cors({
    origin(origin, callback) {
      callback(null, !origin || config.CORS_ORIGINS.includes(origin));
    },
  })
);

// 解析 JSON 请求体（前端 axios.post 的 JSON）
app.use(express.json());
// 解析 URL 编码表单（application/x-www-form-urlencoded）
app.use(express.urlencoded({ extended: true }));
// 去掉 body / query / params 里的 $ 运算符，防止 NoSQL 注入
app.use(sanitizeRequest);

/**
 * 前端 PayPal SDK 需要 Client ID。
 * 未配置时返回沙箱占位符 'sb'，页面能加载按钮但无法真实收款。
 */
app.get('/api/keys/paypal', (req, res) => {
  res.send(config.PAYPAL_CLIENT_ID || 'sb');
});

// 把各资源路由挂到统一的 /api 前缀下
app.use('/api/upload', uploadRouter);
app.use('/api/seed', seedRouter);
app.use('/api/products', productRouter);
app.use('/api/users', userRouter);
app.use('/api/orders', orderRouter);
app.use('/api/stripe', stripeRouter);
app.use('/api/messages', messageRouter);

/**
 * 生产环境：Express 同时当静态文件服务器，把 frontend/build 发出去。
 * 开发环境不走这里，前端由 react-scripts 在 3000 端口单独跑。
 * __dirname 是 backend/src，所以要回退两级到项目根，再进 frontend/build。
 */
if (config.isProduction) {
  const frontendBuild = path.join(__dirname, '../../frontend/build');
  app.use(express.static(frontendBuild));
  // SPA 回退：未匹配的 GET 都返回 index.html，交给 React Router
  app.get('*', (req, res) =>
    res.sendFile(path.join(frontendBuild, 'index.html'))
  );
}

/**
 * 全局错误处理（必须 4 个参数，Express 才认成 error middleware）。
 * express-async-handler 捕获的异步错误会传到这里。
 */
app.use((err, req, res, next) => {
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || err.keyValue || {})[0];
    if (field === 'email') {
      return res.status(409).send({
        message:
          'This email is already registered. Please sign in or use a different email.',
      });
    }
    return res.status(409).send({
      message: 'This value is already in use. Please try a different one.',
    });
  }
  // URL 里的 id 不是合法 ObjectId（如 /api/orders/abc）
  if (err.name === 'CastError') {
    return res.status(400).send({ message: 'Invalid id' });
  }
  // schema 校验失败（缺必填字段等）
  if (err.name === 'ValidationError') {
    return res.status(400).send({ message: 'Please check the information you entered and try again.' });
  }
  // 上传文件过大 / 类型不对
  if (err instanceof multer.MulterError) {
    return res.status(400).send({
      message:
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Image must be 5MB or smaller'
          : 'Please upload a JPG, PNG, WebP or GIF image',
    });
  }
  console.error(err);
  // 生产环境不把内部错误信息回传给浏览器
  res.status(500).send({
    message: config.isProduction
      ? 'Something went wrong on our side. Please try again.'
      : err.message,
  });
});

/**
 * 先连数据库，连上之后再开始监听端口。
 * 连接字符串来自 .env 的 MONGODB_URI（config 里映射为 MONGODB_URL）。
 * 连不上就退出进程（退出码 1），让 Render 等平台自动重启，
 * 而不是带着一个没有数据库的服务继续接请求、每个接口都报错。
 */
const start = async () => {
  try {
    await mongoose.connect(config.MONGODB_URL);
    console.log('connected to db');
    await Product.syncEmptyReviewStats();
    await Product.clampNegativeStock();
  } catch (err) {
    console.error('Failed to connect to MongoDB:', err.message);
    process.exit(1);
  }

  app.listen(config.PORT, () => {
    console.log(`serve at http://localhost:${config.PORT}`);
  });
};

start();
