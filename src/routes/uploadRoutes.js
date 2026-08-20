/**
 * 图片上传路由  挂载前缀：/api/upload
 *
 * 仅管理员。前端以 multipart/form-data 字段名 file 上传，
 * multer 把文件放进内存 buffer，再 pipe 到 Cloudinary。
 * 成功后返回 Cloudinary 的 result（含 secure_url），前端把它写进商品 image。
 */

const express = require('express');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const streamifier = require('streamifier');
const { isAdmin, isAuth } = require('../utils.js');

// 不指定 dest 时文件只存在内存，适合再转传到云存储
const upload = multer();
const uploadRouter = express.Router();

uploadRouter.post(
  '/',
  isAuth,
  isAdmin,
  upload.single('file'), // req.file.buffer 就是文件二进制
  async (req, res) => {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
    });

    /**
     * Cloudinary 的 upload_stream 是回调风格，包成 Promise 方便 await。
     * streamifier 把 Buffer 转成可读流再 pipe 进去。
     */
    const streamUpload = (req) => {
      return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream((error, result) => {
          if (result) {
            resolve(result);
          } else {
            reject(error);
          }
        });
        streamifier.createReadStream(req.file.buffer).pipe(stream);
      });
    };

    try {
      const result = await streamUpload(req);
      res.send(result);
    } catch (error) {
      console.error('Cloudinary Upload Error:', error);
      res.status(500).send({ message: 'Upload failed', error });
    }
  }
);

module.exports = uploadRouter;
