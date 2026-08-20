/**
 * 用户路由  挂载前缀：/api/users
 *
 * 公开：注册、登录、忘记/重置密码（带限流）
 * 登录用户：改自己的资料
 * 管理员：分页用户列表、按 id 查/改/删
 *
 * 静态路径 /admin、/profile、/signin 必须写在 /:id 前面。
 */

const express = require('express');
const bcrypt = require('bcryptjs');
const expressAsyncHandler = require('express-async-handler');
const jwt = require('jsonwebtoken');
const User = require('../models/userModel.js');
const {
  isAuth,
  isAdmin,
  generateToken,
  baseUrl,
  transporter,
} = require('../utils.js');
const rateLimit = require('express-rate-limit');

const userRouter = express.Router();

const PAGE_SIZE = 12;

/** 忘记密码：同一 IP 10 分钟内最多 5 次，防刷邮箱 */
const resetLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  message: 'Too many password reset attempts. Please try again later.',
});

/** 登录：15 分钟 10 次，减缓撞库 */
const signinLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many login attempts. Please try again in 15 minutes.',
});

/** 注册：1 小时 5 次 */
const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: 'Too many sign up attempts. Please try again later.',
});

/** GET /api/users/admin?page=  后台分页用户列表 */
userRouter.get(
  '/admin',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
    const { query } = req;
    const page = query.page || 1;
    const pageSize = query.pageSize || PAGE_SIZE;

    const users = await User.find()
      .skip(pageSize * (page - 1))
      .limit(pageSize);
    const countUsers = await User.countDocuments();
    res.send({
      users,
      totalUsers: countUsers,
      page,
      pages: Math.ceil(countUsers / PAGE_SIZE),
    });
  })
);

/** GET /api/users  管理员取全部用户（不分页） */
userRouter.get(
  '/',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
    const users = await User.find({});
    res.send(users);
  })
);

/** GET /api/users/:id  编辑用户页回填 */
userRouter.get(
  '/:id',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
    const user = await User.findById(req.params.id);
    if (user) {
      res.send(user);
    } else {
      res.status(404).send({ message: 'User Not Found' });
    }
  })
);

/**
 * PUT /api/users/profile
 * 当前登录用户改自己的姓名 / 邮箱 / 密码。
 * 密码有传才哈希更新；成功后重新签发 token，前端要覆盖 localStorage。
 */
userRouter.put(
  '/profile',
  isAuth,
  expressAsyncHandler(async (req, res) => {
    const user = await User.findById(req.user._id);
    if (user) {
      user.name = req.body.name || user.name;
      user.email = req.body.email || user.email;
      if (req.body.password) {
        user.password = bcrypt.hashSync(req.body.password, 8);
      }

      const updatedUser = await user.save();
      res.send({
        _id: updatedUser._id,
        name: updatedUser.name,
        email: updatedUser.email,
        isAdmin: updatedUser.isAdmin,
        token: generateToken(updatedUser),
      });
    } else {
      res.status(404).send({ message: 'User not found' });
    }
  })
);

/**
 * POST /api/users/forget-password
 * 按邮箱找到用户，签发 10 分钟有效的重置 token 存进 resetToken，再发邮件。
 * 链接指向前端 /reset-password/:token。
 */
userRouter.post(
  '/forget-password',
  resetLimiter,
  expressAsyncHandler(async (req, res) => {
    const user = await User.findOne({ email: req.body.email });

    if (user) {
      const token = jwt.sign({ _id: user._id }, process.env.JWT_SECRET, {
        expiresIn: '10m',
      });
      user.resetToken = token;
      await user.save();

      const emailContent = {
        from: 'gabudemy@gmail.com',
        to: `${user.name} <${user.email}>`,
        subject: 'Reset Password',
        html: `<p>Please click the link below to reset your password (valid for 10 minutes):</p>
              <a href="${baseUrl()}/reset-password/${token}">Reset Password</a>`,
      };

      try {
        await transporter.sendMail(emailContent);
        res.send({ message: 'We sent a reset password link to your email.' });
      } catch (error) {
        console.error('Error sending email:', error);
        res.status(500).send({ message: 'Error sending email.' });
      }
    } else {
      res.status(404).send({ message: 'Email Not Found' });
    }
  })
);

/**
 * POST /api/users/reset-password
 * body: { password, token }
 * 先过复杂度校验，再 jwt.verify，并用 resetToken 找到用户后改密、清 token。
 */
userRouter.post(
  '/reset-password',
  expressAsyncHandler(async (req, res) => {
    const { password, token } = req.body;

    // 至少 8 位，含数字、小写、大写、特殊字符
    const passwordRegex =
      /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[^a-zA-Z\d]).{8,}$/;

    if (!passwordRegex.test(password)) {
      return res.status(400).send({
        message:
          'Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.',
      });
    }

    jwt.verify(token, process.env.JWT_SECRET, async (err, decode) => {
      if (err) {
        res.status(401).send({ message: 'Invalid Token' });
      } else {
        const user = await User.findOne({ resetToken: token });
        if (user) {
          user.password = bcrypt.hashSync(password, 8);
          user.resetToken = undefined;
          await user.save();
          res.send({ message: 'Password reset successfully' });
        } else {
          res.status(404).send({ message: 'User not found' });
        }
      }
    });
  })
);

/** PUT /api/users/:id  管理员改别人的姓名 / 邮箱 / 是否管理员 */
userRouter.put(
  '/:id',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
    const user = await User.findById(req.params.id);
    if (user) {
      user.name = req.body.name || user.name;
      user.email = req.body.email || user.email;
      user.isAdmin = Boolean(req.body.isAdmin);
      const updatedUser = await user.save();
      res.send({ message: 'User Updated', user: updatedUser });
    } else {
      res.status(404).send({ message: 'User Not Found' });
    }
  })
);

/** DELETE /api/users/:id  不允许删占位管理员 admin@example.com */
userRouter.delete(
  '/:id',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
    const user = await User.findById(req.params.id);
    if (user) {
      if (user.email === 'admin@example.com') {
        res.status(400).send({ message: 'Can Not Delete Admin User' });
        return;
      }
      await user.deleteOne();
      res.send({ message: 'User Deleted' });
    } else {
      res.status(404).send({ message: 'User Not Found' });
    }
  })
);

/**
 * POST /api/users/signin
 * 用 email 找用户，bcrypt.compareSync 比对明文和哈希。
 * 成功返回不含密码的用户信息 + JWT。
 */
userRouter.post(
  '/signin',
  signinLimiter,
  expressAsyncHandler(async (req, res) => {
    const user = await User.findOne({ email: req.body.email });
    if (user) {
      if (bcrypt.compareSync(req.body.password, user.password)) {
        res.send({
          _id: user._id,
          name: user.name,
          email: user.email,
          isAdmin: user.isAdmin,
          token: generateToken(user),
        });
        return;
      }
    }
    res.status(401).send({ message: 'Invalid email or password' });
  })
);

/**
 * POST /api/users/signup
 * 复杂度不通过直接 400；邮箱已存在返回 409；通过后哈希密码入库并立刻登录（返回 token）。
 */
userRouter.post(
  '/signup',
  signupLimiter,
  expressAsyncHandler(async (req, res) => {
    const { name, email, password } = req.body;

    const passwordRegex =
      /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[^a-zA-Z\d]).{8,}$/;

    if (!passwordRegex.test(password)) {
      return res.status(400).send({
        message:
          'Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.',
      });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(409).send({
        message:
          'This email is already registered. Please sign in or use a different email.',
      });
    }

    const hashedPassword = bcrypt.hashSync(password, 8);

    const newUser = new User({
      name,
      email,
      password: hashedPassword,
    });

    const user = await newUser.save();
    res.send({
      _id: user._id,
      name: user.name,
      email: user.email,
      isAdmin: user.isAdmin,
      token: generateToken(user),
    });
  })
);

module.exports = userRouter;
