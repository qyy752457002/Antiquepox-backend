/**
 * 留言控制器
 *
 * 接收 /api/messages 的请求，调用 Message 模型，返回 JSON。
 */

const mongoose = require('mongoose');
const expressAsyncHandler = require('express-async-handler');
const config = require('../config.js');
const Message = require('../models/messageModel.js');
const { transporter, escapeHtml, parsePagination } = require('../utils.js');

/** GET /api/messages/admin?page=  后台留言分页 */
const listMessagesAdmin = expressAsyncHandler(async (req, res) => {
  const { page, pageSize, skip } = parsePagination(req.query);

  const [messages, countMessages] = await Promise.all([
    Message.find().sort({ createdAt: -1 }).skip(skip).limit(pageSize),
    Message.countDocuments(),
  ]);
  res.send({
    messages,
    totalMessages: countMessages,
    page,
    pages: Math.ceil(countMessages / pageSize),
  });
});

/**
 * POST /api/messages/contact
 * 前台联系表单（公开接口）。只接收访客能填的字段；
 * replied / replyContent 等只能由管理员回复时写入，不能让访客伪造。
 */
const createContactMessage = expressAsyncHandler(async (req, res) => {
  const { update_time, fullName, email, subject, message } = req.body;

  const newMessage = new Message({
    update_time,
    fullName,
    email,
    subject,
    message,
  });

  try {
    const savedMessage = await newMessage.save();
    res.status(201).json(savedMessage);
  } catch (error) {
    res
      .status(500)
      .json({ message: 'Failed to save message', error: error.message });
  }
});

/** GET /api/messages/count  Header / Dashboard 角标，和后台列表用同一份 countDocuments */
const countMessages = expressAsyncHandler(async (req, res) => {
  const count = await Message.countDocuments();
  res.send({ count });
});

/** DELETE /api/messages/:id  管理员按 _id 删除一条留言 */
const deleteMessage = expressAsyncHandler(async (req, res) => {
  const deletedMessage = await Message.findByIdAndDelete(req.params.id);
  if (deletedMessage) {
    res.json({ message: 'Message deleted successfully' });
  } else {
    res.status(404).json({ message: 'Message not found' });
  }
});

/**
 * POST /api/messages/reply  （仅管理员）
 * body: { messageId, subject, message }
 * 收件人从数据库里的原留言取，不信任 body 里的 email；
 * 发送成功后把回复内容记到原留言上（replied / replyContent / replySentAt）。
 */
const replyMessage = expressAsyncHandler(async (req, res) => {
  const { messageId, subject, message } = req.body;

  if (!mongoose.isValidObjectId(messageId)) {
    res.status(400).json({ message: 'Invalid message id' });
    return;
  }
  if (typeof message !== 'string' || !message.trim()) {
    res.status(400).json({ message: 'Please write a reply before sending' });
    return;
  }

  const original = await Message.findById(messageId);
  if (!original) {
    res.status(404).json({ message: 'Message not found' });
    return;
  }

  const replySubject = String(subject || `Re: ${original.subject}`);
  // 转义后再把换行变成 <br>，保留管理员输入的段落
  const replyHtml = escapeHtml(message).replace(/\r?\n/g, '<br/>');

  try {
    await transporter.sendMail({
      from: config.EMAIL_FROM,
      to: original.email,
      subject: replySubject,
      html: `
        <h1>Reply to Your Message</h1>
        <p><strong>Subject:</strong> ${escapeHtml(replySubject)}</p>
        <p><strong>Message Reply:</strong><br/>${replyHtml}</p>
        <p>Thank you,</p>
        <p>antiquepox.com</p>
      `,
    });
  } catch (error) {
    console.error('Error sending reply:', error);
    res.status(500).json({ message: 'Failed to send reply' });
    return;
  }

  original.replied = true;
  original.replyContent = message;
  original.replyEmail = config.EMAIL_FROM;
  original.replySentAt = new Date();
  await original.save();

  res.json({ message: 'Reply sent successfully' });
});

module.exports = {
  listMessagesAdmin,
  createContactMessage,
  countMessages,
  deleteMessage,
  replyMessage,
};
