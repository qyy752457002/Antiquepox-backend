/**
 * 用户控制器
 *
 * 接收 /api/users 的请求，调用 User 模型，再把 JSON 交给前端（View 在 React）。
 * 路由文件只负责「哪个 URL + 哪些中间件」指向这里的函数。
 */

const bcrypt = require('bcryptjs');
const expressAsyncHandler = require('express-async-handler');
const jwt = require('jsonwebtoken');
const config = require('../config.js');
const User = require('../models/userModel.js');
const {
  generateToken,
  generateResetToken,
  baseUrl,
  transporter,
  escapeHtml,
  parsePagination,
} = require('../utils.js');

// bcrypt 计算强度；用异步版 hash/compare，不阻塞事件循环
const SALT_ROUNDS = 10;

const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== '';

const passwordRegex =
  /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[^a-zA-Z\d]).{8,}$/;

const passwordRuleMessage =
  'Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.';

function authPayload(user) {
  return {
    _id: user._id,
    name: user.name,
    email: user.email,
    isAdmin: user.isAdmin,
    token: generateToken(user),
  };
}

/** GET /api/users/admin?page=  后台分页用户列表 */
const listUsersAdmin = expressAsyncHandler(async (req, res) => {
  const { page, pageSize, skip } = parsePagination(req.query);

  const [users, countUsers] = await Promise.all([
    User.find().sort({ _id: 1 }).skip(skip).limit(pageSize),
    User.countDocuments(),
  ]);
  res.send({
    users,
    totalUsers: countUsers,
    page,
    pages: Math.ceil(countUsers / pageSize),
  });
});

/** GET /api/users/:id  编辑用户页回填 */
const getUserById = expressAsyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (user) {
    res.send(user);
  } else {
    res.status(404).send({ message: 'User Not Found' });
  }
});

/**
 * PUT /api/users/profile
 * 当前登录用户改自己的姓名 / 邮箱 / 密码。
 * 密码有传才哈希更新；成功后重新签发 token，前端要覆盖 localStorage。
 */
const updateProfile = expressAsyncHandler(async (req, res) => {
  const { password } = req.body;
  if (password && (typeof password !== 'string' || !passwordRegex.test(password))) {
    return res.status(400).send({ message: passwordRuleMessage });
  }

  const user = await User.findById(req.user._id);
  if (user) {
    if (isNonEmptyString(req.body.name)) user.name = req.body.name.trim();
    if (isNonEmptyString(req.body.email)) user.email = req.body.email.trim();
    if (password) {
      user.password = await bcrypt.hash(password, SALT_ROUNDS);
    }

    const updatedUser = await user.save();
    res.send(authPayload(updatedUser));
  } else {
    res.status(404).send({ message: 'User not found' });
  }
});

/**
 * POST /api/users/forget-password
 * 按邮箱找到用户，签发 10 分钟有效的重置 token 存进 resetToken，再发邮件。
 * 链接指向前端 /reset-password/:token。
 * 不管邮箱是否注册都返回同一句话，避免别人借此探测哪些邮箱是本站用户。
 */
const FORGET_PASSWORD_REPLY =
  'If that email is registered, we sent a reset password link to it.';

const forgetPassword = expressAsyncHandler(async (req, res) => {
  const { email } = req.body;
  if (!isNonEmptyString(email)) {
    return res.status(400).send({ message: 'Please enter your email' });
  }

  const user = await User.findOne({ email: email.trim() });
  if (!user) {
    return res.send({ message: FORGET_PASSWORD_REPLY });
  }

  const token = generateResetToken(user);
  user.resetToken = token;
  await user.save();

  try {
    await transporter.sendMail({
      from: config.EMAIL_FROM,
      to: user.email,
      subject: 'Reset Password',
      html: `<p>Hi ${escapeHtml(user.name)},</p>
            <p>Please click the link below to reset your password (valid for 10 minutes):</p>
            <a href="${baseUrl()}/reset-password/${token}">Reset Password</a>`,
    });
    res.send({ message: FORGET_PASSWORD_REPLY });
  } catch (error) {
    console.error('Error sending email:', error);
    res.status(500).send({ message: 'Error sending email.' });
  }
});

/**
 * POST /api/users/reset-password
 * body: { password, token }
 * 先过复杂度校验，再验证 token（必须是重置用途的 token），
 * 并用 resetToken 找到用户后改密、清 token（一个链接只能用一次）。
 */
const resetPassword = expressAsyncHandler(async (req, res) => {
  const { password, token } = req.body;

  if (typeof password !== 'string' || !passwordRegex.test(password)) {
    return res.status(400).send({ message: passwordRuleMessage });
  }
  if (!isNonEmptyString(token)) {
    return res.status(401).send({ message: 'Invalid Token' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, config.JWT_SECRET);
  } catch (err) {
    return res.status(401).send({ message: 'Invalid Token' });
  }
  if (decoded.purpose !== 'reset') {
    return res.status(401).send({ message: 'Invalid Token' });
  }

  const user = await User.findOne({ _id: decoded._id, resetToken: token });
  if (!user) {
    return res.status(404).send({ message: 'This reset link has already been used' });
  }
  user.password = await bcrypt.hash(password, SALT_ROUNDS);
  user.resetToken = undefined;
  await user.save();
  res.send({ message: 'Password reset successfully' });
});

/** PUT /api/users/:id  管理员改别人的姓名 / 邮箱 / 是否管理员 */
const updateUserById = expressAsyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (user) {
    const isSelf = String(user._id) === String(req.user._id);
    if (isSelf && !req.body.isAdmin) {
      // 防止管理员误把自己降级，导致没人能进后台
      res.status(400).send({ message: 'You cannot remove your own admin access' });
      return;
    }
    if (isNonEmptyString(req.body.name)) user.name = req.body.name.trim();
    if (isNonEmptyString(req.body.email)) user.email = req.body.email.trim();
    user.isAdmin = Boolean(req.body.isAdmin);
    const updatedUser = await user.save();
    res.send({ message: 'User Updated', user: updatedUser });
  } else {
    res.status(404).send({ message: 'User Not Found' });
  }
});

/** DELETE /api/users/:id  不允许删占位管理员 admin@example.com */
const deleteUser = expressAsyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (user) {
    if (String(user._id) === String(req.user._id)) {
      res.status(400).send({ message: 'You cannot delete your own account here' });
      return;
    }
    if (user.email === 'admin@example.com') {
      res.status(400).send({ message: 'Can Not Delete Admin User' });
      return;
    }
    await user.deleteOne();
    res.send({ message: 'User Deleted' });
  } else {
    res.status(404).send({ message: 'User Not Found' });
  }
});

/**
 * POST /api/users/signin
 * 用 email 找用户，bcrypt.compareSync 比对明文和哈希。
 * 成功返回不含密码的用户信息 + JWT。
 */
const signin = expressAsyncHandler(async (req, res) => {
  const { email, password } = req.body;
  if (!isNonEmptyString(email) || typeof password !== 'string') {
    return res.status(401).send({ message: 'Invalid email or password' });
  }
  const user = await User.findOne({ email: email.trim() });
  if (user && (await bcrypt.compare(password, user.password))) {
    res.send(authPayload(user));
    return;
  }
  res.status(401).send({ message: 'Invalid email or password' });
});

/**
 * POST /api/users/signup
 * 复杂度不通过直接 400；邮箱已存在返回 409；通过后哈希密码入库并立刻登录（返回 token）。
 */
const signup = expressAsyncHandler(async (req, res) => {
  const { name, email, password } = req.body;

  if (!isNonEmptyString(name) || !isNonEmptyString(email)) {
    return res.status(400).send({ message: 'Please enter your name and email' });
  }
  if (typeof password !== 'string' || !passwordRegex.test(password)) {
    return res.status(400).send({ message: passwordRuleMessage });
  }

  const existingUser = await User.findOne({ email: email.trim() });
  if (existingUser) {
    return res.status(409).send({
      message:
        'This email is already registered. Please sign in or use a different email.',
    });
  }

  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

  const newUser = new User({
    name: name.trim(),
    email: email.trim(),
    password: hashedPassword,
  });

  const user = await newUser.save();
  res.send(authPayload(user));
});

module.exports = {
  listUsersAdmin,
  getUserById,
  updateProfile,
  forgetPassword,
  resetPassword,
  updateUserById,
  deleteUser,
  signin,
  signup,
};
