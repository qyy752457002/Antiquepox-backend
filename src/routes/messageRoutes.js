/**
 * 留言路由  挂载前缀：/api/messages
 *
 * 只声明 URL、中间件、对应的 controller。处理逻辑在 messageController。
 * 除了前台联系表单，其余接口都只给管理员用。
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const { isAuth, isAdmin } = require('../utils.js');
const {
  listMessagesAdmin,
  createContactMessage,
  countMessages,
  deleteMessage,
  replyMessage,
} = require('../controllers/messageController.js');

const messageRouter = express.Router();

/** 联系表单：同一 IP 10 分钟最多 5 条，防刷 */
const contactLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  message: { message: 'Too many messages. Please try again later.' },
});

messageRouter.get('/admin', isAuth, isAdmin, listMessagesAdmin);
messageRouter.post('/contact', contactLimiter, createContactMessage);
messageRouter.get('/count', isAuth, isAdmin, countMessages);
messageRouter.post('/reply', isAuth, isAdmin, replyMessage);
messageRouter.delete('/:id', isAuth, isAdmin, deleteMessage);

module.exports = messageRouter;
