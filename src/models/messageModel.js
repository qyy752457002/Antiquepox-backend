/**
 * 联系留言模型 Message
 *
 * 对应集合 messages。前台 Contact 页提交，后台 Messages 页查看 / 回复 / 删除。
 */

const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    update_time: { type: String }, // 前端提交时带的时间字符串，删除时也用它做匹配条件之一
    fullName: { type: String, required: true }, // 留言人姓名
    email: { type: String, required: true }, // 回复邮件发到这个地址
    subject: { type: String, required: true }, // 主题
    message: { type: String, required: true }, // 正文
    replied: { type: Boolean, default: false }, // 管理员是否已回复
    replyContent: { type: String }, // 回复内容备份
    replyEmail: { type: String }, // 回复所用的发件邮箱
    replySentAt: { type: Date }, // 回复时间
  },
  {
    timestamps: true,
  }
);

const Message = mongoose.model('Message', messageSchema);

module.exports = Message;
