/**
 * src 目录内的配置入口。
 * 真正的字段定义在上一级 config.js，这里只做转发，避免 src/server.js
 * 和 src/routes 里写一长串 ../../config.js。
 */
module.exports = require('../config.js');
