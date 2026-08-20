/**
 * 用户模型 User
 *
 * 对应集合 users。登录、注册、改资料、忘记密码、后台用户管理都用这份文档。
 * 密码在写入前必须先 bcrypt 哈希，本 schema 只存哈希后的字符串。
 */

const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true }, // 显示名称，评价里也会用这个 name 去重
    email: { type: String, required: true, unique: true }, // 登录账号，全库唯一
    password: { type: String, required: true }, // bcrypt 哈希，不是明文
    isAdmin: { type: Boolean, default: false, required: true }, // true 才能进 /admin/*
    resetToken: { type: String }, // 忘记密码时写入的短时 JWT，用完后清空
  },
  {
    timestamps: true, // createdAt / updatedAt
  }
);

const User = mongoose.model('User', userSchema);

module.exports = User;
