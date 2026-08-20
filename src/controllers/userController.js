/**
 * 用户控制器
 *
 * 接收 /api/users 的请求，调用 User 模型，再把 JSON 交给前端（View 在 React）。
 * 路由文件只负责「哪个 URL + 哪些中间件」指向这里的函数。
 */

const bcrypt = require('bcryptjs');
const expressAsyncHandler = require('express-async-handler');
const jwt = require('jsonwebtoken');
const User = require('../models/userModel.js');
const { generateToken, baseUrl, transporter } = require('../utils.js');

const PAGE_SIZE = 12;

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
});

/** GET /api/users  管理员取全部用户（不分页） */
const listUsers = expressAsyncHandler(async (req, res) => {
  const users = await User.find({});
  res.send(users);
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
  const user = await User.findById(req.user._id);
  if (user) {
    user.name = req.body.name || user.name;
    user.email = req.body.email || user.email;
    if (req.body.password) {
      user.password = bcrypt.hashSync(req.body.password, 8);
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
 */
const forgetPassword = expressAsyncHandler(async (req, res) => {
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
});

/**
 * POST /api/users/reset-password
 * body: { password, token }
 * 先过复杂度校验，再 jwt.verify，并用 resetToken 找到用户后改密、清 token。
 */
const resetPassword = expressAsyncHandler(async (req, res) => {
  const { password, token } = req.body;

  if (!passwordRegex.test(password)) {
    return res.status(400).send({ message: passwordRuleMessage });
  }

  jwt.verify(token, process.env.JWT_SECRET, async (err) => {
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
});

/** PUT /api/users/:id  管理员改别人的姓名 / 邮箱 / 是否管理员 */
const updateUserById = expressAsyncHandler(async (req, res) => {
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
});

/** DELETE /api/users/:id  不允许删占位管理员 admin@example.com */
const deleteUser = expressAsyncHandler(async (req, res) => {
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
});

/**
 * POST /api/users/signin
 * 用 email 找用户，bcrypt.compareSync 比对明文和哈希。
 * 成功返回不含密码的用户信息 + JWT。
 */
const signin = expressAsyncHandler(async (req, res) => {
  const user = await User.findOne({ email: req.body.email });
  if (user) {
    if (bcrypt.compareSync(req.body.password, user.password)) {
      res.send(authPayload(user));
      return;
    }
  }
  res.status(401).send({ message: 'Invalid email or password' });
});

/**
 * POST /api/users/signup
 * 复杂度不通过直接 400；邮箱已存在返回 409；通过后哈希密码入库并立刻登录（返回 token）。
 */
const signup = expressAsyncHandler(async (req, res) => {
  const { name, email, password } = req.body;

  if (!passwordRegex.test(password)) {
    return res.status(400).send({ message: passwordRuleMessage });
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
  res.send(authPayload(user));
});

module.exports = {
  listUsersAdmin,
  listUsers,
  getUserById,
  updateProfile,
  forgetPassword,
  resetPassword,
  updateUserById,
  deleteUser,
  signin,
  signup,
};
