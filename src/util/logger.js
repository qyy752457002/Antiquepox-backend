/**
 * HTTP 访问日志
 *
 * 开发环境用 morgan('dev') 打到控制台；
 * combined 模式写入 backend/log/access.log，按天切割。
 * 当前 server.js 尚未挂载本模块，需要时在入口 app.use(logger.dev) 即可。
 *
 * 注意：本文件是 ESM（import / export），而项目其余部分是 CommonJS。
 * 未从 server.js require 进来之前不会影响启动。
 */

import morgan from 'morgan';
import rfs from 'rotating-file-stream';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

// ESM 没有 __dirname，用当前模块 URL 自己算出来
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const logDirectory = path.resolve(__dirname, '../../log');

// 没有 log 目录就创建，避免第一次写文件报 ENOENT
fs.existsSync(logDirectory) || fs.mkdirSync(logDirectory);

const accessLogStream = rfs('access.log', {
  interval: '1d', // 每天换一个文件
  path: logDirectory,
});

export default {
  dev: morgan('dev'),
  combined: morgan('combined', { stream: accessLogStream }),
};
