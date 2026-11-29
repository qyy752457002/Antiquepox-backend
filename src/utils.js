/**
 * 后端公共工具
 *
 * 提供：JWT 签发、登录鉴权中间件、管理员鉴权、请求清洗、HTML 转义、
 * 邮件发送、订单邮件 HTML 模板。
 * src/routes 和 controllers 通过 require('../utils.js') 使用。
 */

const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const config = require('./config.js');
const User = require('./models/userModel.js');

/**
 * 把用户输入插进邮件 HTML 前先转义，防止有人在姓名 / 地址 / 留言里塞 <a>、<img> 之类的标签。
 */
const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * 统一解析分页参数：?page=&pageSize=
 * query 里的值都是字符串，这里转成正整数；page 最小 1，pageSize 限制在 1～100，
 * 避免 page=-1 让 skip 变负数报 500，或 pageSize=1000000 一次拉全表。
 */
const parsePagination = (query, defaultPageSize = 12, maxPageSize = 100) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const pageSize = Math.min(
    maxPageSize,
    Math.max(1, parseInt(query.pageSize, 10) || defaultPageSize)
  );
  return { page, pageSize, skip: (page - 1) * pageSize };
};

/** 金额保留两位小数（避免 0.1 + 0.2 这类浮点误差） */
const round2 = (num) => Math.round((Number(num) + Number.EPSILON) * 100) / 100;

/**
 * 去掉请求里以 $ 开头或含 . 的键，防止 NoSQL 注入。
 * 例如 body 传 { "email": { "$ne": null } } 时，mongoose 会把它当查询运算符执行。
 */
const stripMongoOperators = (value) => {
  if (Array.isArray(value)) {
    return value.map(stripMongoOperators);
  }
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (key.startsWith('$') || key.includes('.')) {
        delete value[key];
      } else {
        value[key] = stripMongoOperators(value[key]);
      }
    }
  }
  return value;
};

const sanitizeRequest = (req, res, next) => {
  stripMongoOperators(req.body);
  stripMongoOperators(req.query);
  stripMongoOperators(req.params);
  next();
};

/** 前端站点根地址，用来拼重置密码链接 */
const baseUrl = () => config.BASE_URL;

/**
 * 登录 / 注册 / 改资料成功后签发 JWT。
 * payload 里放 _id、name、email、isAdmin，前端存 localStorage，之后请求带 Authorization: Bearer <token>。
 * 有效期 30 天。
 */
const generateToken = (user) => {
  return jwt.sign(
    {
      _id: user._id,
      name: user.name,
      email: user.email,
      isAdmin: user.isAdmin,
    },
    config.JWT_SECRET,
    {
      expiresIn: '30d',
    }
  );
};

/**
 * 忘记密码用的短时 token。带 purpose: 'reset'，
 * isAuth 会拒绝这种 token，避免它被当成登录 token 使用。
 */
const generateResetToken = (user) =>
  jwt.sign({ _id: user._id, purpose: 'reset' }, config.JWT_SECRET, {
    expiresIn: '10m',
  });

/**
 * 登录校验中间件。
 * 从请求头 Authorization 取出 Bearer 后面的 token 并验证。
 * 成功则把解码结果挂到 req.user，供后续路由使用；失败返回 401。
 */
const isAuth = (req, res, next) => {
  const authorization = req.headers.authorization || '';
  const [scheme, token] = authorization.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).send({ message: 'No Token' });
  }
  try {
    const decoded = jwt.verify(token, config.JWT_SECRET);
    if (decoded.purpose) {
      // 重置密码 token 不能用来登录
      return res.status(401).send({ message: 'Invalid Token' });
    }
    req.user = decoded;
    next();
  } catch (err) {
    res.status(401).send({ message: 'Invalid Token' });
  }
};

/**
 * 管理员校验。必须先经过 isAuth。
 * 不只看 token 里的 isAdmin：token 有效期 30 天，管理员被撤销或账号被删后，
 * 旧 token 里仍写着 isAdmin: true。这里每次回数据库确认一次。
 * 已登录但不是管理员返回 403（没有权限），而不是 401（没登录）。
 */
const isAdmin = async (req, res, next) => {
  try {
    if (!req.user?._id) {
      return res.status(401).send({ message: 'No Token' });
    }
    const user = await User.findById(req.user._id).select('isAdmin').lean();
    if (user?.isAdmin) {
      return next();
    }
    res.status(403).send({ message: 'Admin access required' });
  } catch (err) {
    next(err);
  }
};

/**
 * Gmail SMTP 发信。
 *
 * 不要写 service: 'Gmail'：它会强制 smtp.gmail.com:465（隐式 SSL），
 * 覆盖下面的 port，很多网络（防火墙 / ISP）会拦 465，表现为 connect ETIMEDOUT。
 * port 587 + secure:false + requireTLS 走 STARTTLS。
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
    user: config.NODE_USER,
    pass: (config.NODE_PASSWORD || '').replace(/\s+/g, ''),
  },
});

/** MM-DD-YYYY */
const formatDate = (date) => {
  const d = new Date(date);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${mm}-${dd}-${d.getFullYear()}`;
};

const money = (value) => `$${Number(value || 0).toFixed(2)}`;

/**
 * 收据邮件和发货邮件共用的订单明细：商品表格 + 金额 + 收货地址。
 * 所有来自用户或数据库的字符串都经过 escapeHtml。
 */
const orderDetailsHtml = (order) => {
  const totalQuantity = order.orderItems.reduce(
    (total, item) => total + item.quantity,
    0
  );
  const rows = order.orderItems
    .map(
      (item) => `
              <tr>
                <td><img src="${escapeHtml(item.image)}" alt="${escapeHtml(
        item.name
      )}" width="50" height="50" /></td>
                <td>${escapeHtml(item.name)}</td>
                <td align="center">Qty: ${Number(item.quantity)}</td>
                <td align="right"> ${money(item.price)}</td>
              </tr>`
    )
    .join('\n');
  const address = order.shippingAddress || {};

  return `
    <table>
      <thead>
        <tr><td><strong align="right">Items and Price</strong></td></tr>
      </thead>
      <tbody>
        ${rows}
      </tbody>
      <tfoot>
        <tr><td colspan="2">Total Quantity:</td><td align="right"> ${totalQuantity}</td></tr>
        <tr><td colspan="2">Items Price:</td><td align="right"> ${money(order.itemsPrice)}</td></tr>
        <tr><td colspan="2">Tax Price:</td><td align="right"> ${money(order.taxPrice)}</td></tr>
        <tr><td colspan="2">Shipping Price:</td><td align="right"> ${money(order.shippingPrice)}</td></tr>
        <tr><td colspan="2"><strong>Total Price:</strong></td><td align="right"><strong> ${money(order.totalPrice)}</strong></td></tr>
        <tr><td colspan="2">Payment Method:</td><td align="right">${escapeHtml(order.paymentMethod)}</td></tr>
      </tfoot>
    </table>
    <h2>Shipping address</h2>
    <p>
      ${escapeHtml(address.fullName)},<br/>
      ${escapeHtml(address.address)},<br/>
      ${escapeHtml(address.city)},<br/>
      ${escapeHtml(address.country)},<br/>
      ${escapeHtml(address.postalCode)}<br/>
    </p>
    <hr/>
    <p>Thanks for shopping with us.</p>`;
};

/**
 * 付款成功后的收据邮件 HTML。
 * 依赖 order.user.name（调用前要对 order populate user）。
 */
const payOrderEmailTemplate = (order) =>
  `<h1>Thanks for shopping with antiquepox.com, we will send a confirmation when your order ships</h1>
    <p>Hi ${escapeHtml(order.user.name)},</p>
    <p>We are processing your order.</p>
    <h2>Purchase Order ${escapeHtml(order._id)} (${formatDate(order.createdAt)})</h2>
    ${orderDetailsHtml(order)}`;

/**
 * 管理员点「已发货」后发给顾客的物流通知 HTML。
 * 使用 order.deliveryDays / carrierName / trackingNumber。
 */
const shipOrderEmailTemplate = (order) =>
  `<h1>Your order is on the way!</h1>
    <p>Hi ${escapeHtml(order.user.name)}, thanks for shopping with antiquepox.com</p>
    <p>Great news — your order has been shipped and will arrive within <strong>${escapeHtml(
      order.deliveryDays
    )}</strong> days.</p>
    <p>Your package shipped via <strong>${escapeHtml(order.carrierName)}</strong>.</p>
    <p>Your tracking number is: <strong>${escapeHtml(order.trackingNumber)}</strong></p>
    <p>Email me at gabudemy@gmail.com if you have any questions.</p>
    <h2>Shipped Order ${escapeHtml(order._id)} (${formatDate(order.createdAt)})</h2>
    ${orderDetailsHtml(order)}`;

/**
 * 真正发出「已发货」邮件。失败只打日志，不抛错，避免发货接口因邮箱挂掉而 500。
 */
const sendShippingConfirmationEmail = async (order) => {
  try {
    await transporter.sendMail({
      from: config.EMAIL_FROM,
      to: order.user.email,
      subject: 'Shipping Confirmation from antiquepox.com',
      html: shipOrderEmailTemplate(order),
    });
  } catch (error) {
    console.error('Error sending shipping confirmation email:', error);
  }
};

module.exports = {
  baseUrl,
  escapeHtml,
  parsePagination,
  round2,
  sanitizeRequest,
  generateToken,
  generateResetToken,
  isAuth,
  isAdmin,
  transporter,
  payOrderEmailTemplate,
  shipOrderEmailTemplate,
  sendShippingConfirmationEmail,
};
