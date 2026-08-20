/**
 * 后端公共工具
 *
 * 提供：JWT 签发、登录鉴权中间件、管理员鉴权、邮件发送、订单邮件 HTML 模板。
 * src/routes 通过 require('../utils.js') 使用（实际转发到本文件）。
 */

const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');

/**
 * 把订单里每件商品的 quantity 加总，给邮件页脚展示「总件数」。
 */
const calculateTotalQuantity = (order) => {
  return order.orderItems.reduce((total, item) => total + item.quantity, 0);
};

/**
 * 前端站点根地址，用来拼重置密码链接。
 * 优先读 .env 的 BASE_URL；没配时开发环境用 localhost:3000，生产用域名。
 */
const baseUrl = () =>
  process.env.BASE_URL
    ? process.env.BASE_URL
    : process.env.NODE_ENV !== 'production'
    ? 'http://localhost:3000'
    : 'https://antiquepox.com';

/**
 * 登录 / 注册 / 改资料成功后签发 JWT。
 * payload 里放 _id、name、email、isAdmin，前端存 localStorage，之后请求带 Authorization: Bearer <token>。
 * 有效期 30 天，密钥来自 JWT_SECRET。
 */
const generateToken = (user) => {
  return jwt.sign(
    {
      _id: user._id,
      name: user.name,
      email: user.email,
      isAdmin: user.isAdmin,
    },
    process.env.JWT_SECRET,
    {
      expiresIn: '30d',
    }
  );
};

/**
 * 登录校验中间件。
 * 从请求头 Authorization 取出 Bearer 后面的 token，用 JWT_SECRET 验证。
 * 成功则把解码结果挂到 req.user，供后续路由使用；失败返回 401。
 */
const isAuth = (req, res, next) => {
  const authorization = req.headers.authorization;
  if (authorization) {
    // "Bearer xxxxx" 从第 7 个字符起才是真正的 token
    const token = authorization.slice(7);
    jwt.verify(token, process.env.JWT_SECRET, (err, decode) => {
      if (err) {
        res.status(401).send({ message: 'Invalid Token' });
      } else {
        req.user = decode;
        next();
      }
    });
  } else {
    res.status(401).send({ message: 'No Token' });
  }
};

/**
 * 管理员校验。必须先经过 isAuth，req.user 才存在。
 * isAdmin 为 false 的普通用户一律 401。
 */
const isAdmin = (req, res, next) => {
  if (req.user && req.user.isAdmin) {
    next();
  } else {
    res.status(401).send({ message: 'Invalid Admin Token' });
  }
};

/**
 * Gmail SMTP 发信。
 *
 * 不要写 service: 'Gmail'：它会强制 smtp.gmail.com:465（隐式 SSL），
 * 覆盖下面的 port，很多网络（防火墙 / ISP）会拦 465，表现为 connect ETIMEDOUT。
 * port 587 + secure:false + requireTLS 走 STARTTLS，和注释原先的意图一致。
 * auth.pass 必须是 Google 应用专用密码，不能用邮箱登录密码。
 */
const transporter = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 587,
  secure: false,
  requireTLS: true,
  connectionTimeout: 15000,
  greetingTimeout: 15000,
  socketTimeout: 20000,
  auth: {
    user: process.env.NODE_USER,
    pass: (process.env.NODE_PASSWORD || '').replace(/\s+/g, ''),
  },
});

/**
 * 付款成功后的收据邮件 HTML。
 * 依赖 order.user.name（调用前要对 order populate user）。
 */
const payOrderEmailTemplate = (order) => {
  const totalQuantity = calculateTotalQuantity(order);
  // 月份 getMonth() 从 0 开始，所以 +1；padStart 保证 01、02 这种两位格式
  const formattedDate = `${(order.createdAt.getMonth() + 1)
    .toString()
    .padStart(2, '0')}-${order.createdAt
    .getDate()
    .toString()
    .padStart(2, '0')}-${order.createdAt.getFullYear()}`;

  return `<h1>Thanks for shopping with antiquepox.com, we will send a confirmation when your order ships</h1>
    <p>Hi ${order.user.name},</p>
    <p>We are processing your order.</p>
    <h2>Purchase Order ${order._id} (${formattedDate})</h2>
    <table>
      <thead>
        <tr><td><strong align="right">Items and Price</strong></td></tr>
      </thead>
      <tbody>
        ${order.orderItems
          .map(
            (item) => `
              <tr>
                <td><img src="${item.image}" alt="${
              item.name
            }" width="50" height="50" /></td>
                <td>${item.name}</td>
                <td align="center">Qty: ${item.quantity}</td>
                <td align="right"> $${item.price.toFixed(2)}</td>
              </tr>`
          )
          .join('\n')}
      </tbody>
      <tfoot>
        <tr><td colspan="2">Total Quantity:</td><td align="right"> ${totalQuantity}</td></tr>
        <tr><td colspan="2">Items Price:</td><td align="right"> $${order.itemsPrice.toFixed(
          2
        )}</td></tr>
        <tr><td colspan="2">Tax Price:</td><td align="right"> $${order.taxPrice.toFixed(
          2
        )}</td></tr>
        <tr><td colspan="2">Shipping Price:</td><td align="right"> $${order.shippingPrice.toFixed(
          2
        )}</td></tr>
        <tr><td colspan="2"><strong>Total Price:</strong></td><td align="right"><strong> $${order.totalPrice.toFixed(
          2
        )}</strong></td></tr>
        <tr><td colspan="2">Payment Method:</td><td align="right">${
          order.paymentMethod
        }</td></tr>
      </tfoot>
    </table>
    <h2>Shipping address</h2>
    <p>
      ${order.shippingAddress.fullName},<br/>
      ${order.shippingAddress.address},<br/>
      ${order.shippingAddress.city},<br/>
      ${order.shippingAddress.country},<br/>
      ${order.shippingAddress.postalCode}<br/>
    </p>
    <hr/>
    <p>Thanks for shopping with us.</p>`;
};

/**
 * 管理员点「已发货」后发给顾客的物流通知 HTML。
 * 使用 order.deliveryDays / carrierName / trackingNumber。
 */
const shipOrderEmailTemplate = (order) => {
  const totalQuantity = calculateTotalQuantity(order);
  const formattedDate = `${(order.createdAt.getMonth() + 1)
    .toString()
    .padStart(2, '0')}-${order.createdAt
    .getDate()
    .toString()
    .padStart(2, '0')}-${order.createdAt.getFullYear()}`;

  return `<h1>Your order is on the way!</h1>
    <p>Hi ${order.user.name}, thanks for shopping with antiquepox.com</p>
    <p>Great news — your order has been shipped and will arrive within <strong>${
      order.deliveryDays
    }</strong> days.</p>
    <p>Your package shipped via <strong>${order.carrierName}</strong>.</p>
    <p>Your tracking number is: <strong>${order.trackingNumber}</strong></p>
    <p>Email me at gabudemy@gmail.com if you have any questions.</p> 
    <h2>Shipped Order ${order._id} (${formattedDate})</h2>
    <table>
      <thead>
        <tr><td><strong align="right">Items and Price</strong></td></tr>
      </thead>
      <tbody>
        ${order.orderItems
          .map(
            (item) => `
              <tr>
                <td><img src="${item.image}" alt="${
              item.name
            }" width="50" height="50" /></td>
                <td>${item.name}</td>
                <td align="center">Qty: ${item.quantity}</td>
                <td align="right"> $${item.price.toFixed(2)}</td>
              </tr>`
          )
          .join('\n')}
      </tbody>
      <tfoot>
        <tr><td colspan="2">Total Quantity:</td><td align="right"> ${totalQuantity}</td></tr>
        <tr><td colspan="2">Items Price:</td><td align="right"> $${order.itemsPrice.toFixed(
          2
        )}</td></tr>
        <tr><td colspan="2">Tax Price:</td><td align="right"> $${order.taxPrice.toFixed(
          2
        )}</td></tr>
        <tr><td colspan="2">Shipping Price:</td><td align="right"> $${order.shippingPrice.toFixed(
          2
        )}</td></tr>
        <tr><td colspan="2"><strong>Total Price:</strong></td><td align="right"><strong> $${order.totalPrice.toFixed(
          2
        )}</strong></td></tr>
        <tr><td colspan="2">Payment Method:</td><td align="right">${
          order.paymentMethod
        }</td></tr>
      </tfoot>
    </table>
    <h2>Shipping address</h2>
    <p>
      ${order.shippingAddress.fullName},<br/>
      ${order.shippingAddress.address},<br/>
      ${order.shippingAddress.city},<br/>
      ${order.shippingAddress.country},<br/>
      ${order.shippingAddress.postalCode}<br/>
    </p>
    <hr/>
    <p>Thanks for shopping with us.</p>`;
};

/**
 * 真正发出「已发货」邮件。失败只打日志，不抛错，避免发货接口因邮箱挂掉而 500。
 * req 参数目前未使用，保留是为了和路由调用签名一致。
 */
const sendShippingConfirmationEmail = async (req, order) => {
  const customerEmail = order.user.email;
  const html = shipOrderEmailTemplate(order);

  const emailContent = {
    from: 'yiyuqianunitediting@gmail.com',
    to: customerEmail,
    subject: 'Shipping Confirmation from antiquepox.com',
    html,
  };

  try {
    await transporter.sendMail(emailContent);
  } catch (error) {
    console.error('Error sending shipping confirmation email:', error);
  }
};

module.exports = {
  baseUrl,
  generateToken,
  isAuth,
  isAdmin,
  transporter,
  payOrderEmailTemplate,
  shipOrderEmailTemplate,
  sendShippingConfirmationEmail,
};
