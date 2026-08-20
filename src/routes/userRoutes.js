/**
 * 用户路由  挂载前缀：/api/users
 *
 * 只声明 URL、中间件、对应的 controller。处理逻辑在 userController。
 * 静态路径 /admin、/profile、/signin 必须写在 /:id 前面。
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const { isAuth, isAdmin } = require('../utils.js');
const {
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
} = require('../controllers/userController.js');

const userRouter = express.Router();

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

userRouter.get('/admin', isAuth, isAdmin, listUsersAdmin);
userRouter.get('/', isAuth, isAdmin, listUsers);
userRouter.get('/:id', isAuth, isAdmin, getUserById);
userRouter.put('/profile', isAuth, updateProfile);
userRouter.post('/forget-password', resetLimiter, forgetPassword);
userRouter.post('/reset-password', resetPassword);
userRouter.put('/:id', isAuth, isAdmin, updateUserById);
userRouter.delete('/:id', isAuth, isAdmin, deleteUser);
userRouter.post('/signin', signinLimiter, signin);
userRouter.post('/signup', signupLimiter, signup);

module.exports = userRouter;
