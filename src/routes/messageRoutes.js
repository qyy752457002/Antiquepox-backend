/**
 * 留言路由  挂载前缀：/api/messages
 *
 * 公开：Contact 页 POST /contact 提交留言
 * 管理员：分页列表、查看全部、删除、邮件回复
 */

const express = require('express');
const expressAsyncHandler = require('express-async-handler');
const Message = require('../models/messageModel.js');
const { isAuth, isAdmin, transporter } = require('../utils.js');

const messageRouter = express.Router();

const PAGE_SIZE = 12;

/** GET /api/messages/admin?page=  后台留言分页 */
messageRouter.get(
  '/admin',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
    const { query } = req;
    const page = query.page || 1;
    const pageSize = query.pageSize || PAGE_SIZE;

    const messages = await Message.find()
      .sort({ createdAt: -1 })
      .skip(pageSize * (page - 1))
      .limit(pageSize);
    const countMessages = await Message.countDocuments();
    res.send({
      messages,
      totalMessages: countMessages,
      page,
      pages: Math.ceil(countMessages / pageSize),
    });
  })
);

/**
 * POST /api/messages/contact
 * 前台联系表单。字段与 Message schema 对应，未填的 replied 等走默认值。
 */
messageRouter.post('/contact', (req, res) => {
  const {
    update_time,
    fullName,
    email,
    subject,
    message,
    replied,
    replyContent,
    replyEmail,
    replySentAt,
  } = req.body;

  const newMessage = new Message({
    update_time,
    fullName,
    email,
    subject,
    message,
    replied,
    replyContent,
    replyEmail,
    replySentAt,
  });

  newMessage
    .save()
    .then((savedMessage) => {
      res.status(201).json(savedMessage);
    })
    .catch((error) => {
      res
        .status(500)
        .json({ message: 'Failed to save message', error: error.message });
    });
});

/** GET /api/messages/count  Header / Dashboard 角标，和后台列表用同一份 countDocuments */
messageRouter.get(
  '/count',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
    const count = await Message.countDocuments();
    res.send({ count });
  })
);

/** GET /api/messages  兼容旧调用：返回全部留言数组 */
messageRouter.get(
  '/',
  isAuth,
  isAdmin,
  expressAsyncHandler(async (req, res) => {
    const foundMessages = await Message.find().sort({ createdAt: -1 });
    res.send(foundMessages);
  })
);

/**
 * DELETE /api/messages
 * 没有用 _id，而是用正文几个字段组合匹配后删除。
 * 前端必须把当初提交的 update_time / fullName / email / subject / message 原样传回。
 */
messageRouter.delete('/', (req, res) => {
  const { update_time, fullName, email, subject, message } = req.body;

  Message.findOneAndDelete({ update_time, fullName, email, subject, message })
    .then((deletedMessage) => {
      if (deletedMessage) {
        res.json({ message: 'Message deleted successfully' });
      } else {
        res.status(404).json({ message: 'Message not found' });
      }
    })
    .catch((error) => {
      res
        .status(500)
        .json({ message: 'Failed to delete message', error: error.message });
    });
});

/**
 * POST /api/messages/reply
 * 给留言人发一封 Re: 原主题 的邮件。当前 HTML 里用的是 message 字段，replyContent 只打日志。
 */
messageRouter.post('/reply', async (req, res) => {
  const { email, subject, message, replyContent } = req.body;

  try {
    const emailContent = {
      from: 'gabudemy.com',
      to: email,
      subject: `Re: ${subject}`,
      html: `
        <h1>Reply to Your Message</h1>
        <p><strong>Subject:</strong> ${subject}</p>
        <p><strong>Message Reply:</strong> ${message}</p>
        <p>Thank you,</p>
        <p>antiquepox.com</p>
      `,
    };

    console.log('Reply Content:', replyContent);

    const info = await transporter.sendMail(emailContent);
    console.log('Email sent:', info);

    res.json({ message: 'Reply sent successfully' });
  } catch (error) {
    console.error('Error sending reply:', error);
    res
      .status(500)
      .json({ message: 'Failed to send reply', error: error.message });
  }
});

module.exports = messageRouter;
