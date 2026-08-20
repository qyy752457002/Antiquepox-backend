/**
 * 留言路由  挂载前缀：/api/messages
 *
 * 只声明 URL、中间件、对应的 controller。处理逻辑在 messageController。
 */

const express = require('express');
const { isAuth, isAdmin } = require('../utils.js');
const {
  listMessagesAdmin,
  createContactMessage,
  countMessages,
  listMessages,
  deleteMessage,
  replyMessage,
} = require('../controllers/messageController.js');

const messageRouter = express.Router();

messageRouter.get('/admin', isAuth, isAdmin, listMessagesAdmin);
messageRouter.post('/contact', createContactMessage);
messageRouter.get('/count', isAuth, isAdmin, countMessages);
messageRouter.get('/', isAuth, isAdmin, listMessages);
messageRouter.delete('/', deleteMessage);
messageRouter.post('/reply', replyMessage);

module.exports = messageRouter;
