/**
 * src 目录内的工具入口。
 * 鉴权中间件、JWT、邮件模板的实现都在上一级 utils.js。
 * 路由里写 require('../utils.js') 就会解析到本文件，再转到根目录实现。
 */
module.exports = require('../utils.js');
