/**
 * 图片上传控制器
 *
 * 仅管理员。multer 已把文件放进 req.file.buffer，这里再 pipe 到 Cloudinary。
 * 成功后返回 Cloudinary 的 result（含 secure_url），前端把它写进商品 image。
 */

const cloudinary = require('cloudinary').v2;
const streamifier = require('streamifier');
const config = require('../config.js');

// 配置只需要在启动时做一次
cloudinary.config({
  cloud_name: config.CLOUDINARY_CLOUD_NAME,
  api_key: config.CLOUDINARY_API_KEY,
  api_secret: config.CLOUDINARY_API_SECRET,
});

/**
 * Cloudinary 的 upload_stream 是回调风格，包成 Promise 方便 await。
 * streamifier 把 Buffer 转成可读流再 pipe 进去。
 */
const streamUpload = (buffer) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream((error, result) => {
      if (result) {
        resolve(result);
      } else {
        reject(error);
      }
    });
    streamifier.createReadStream(buffer).pipe(stream);
  });

const uploadImage = async (req, res) => {
  if (!req.file) {
    return res.status(400).send({ message: 'Please choose an image to upload' });
  }

  try {
    const result = await streamUpload(req.file.buffer);
    res.send(result);
  } catch (error) {
    // 详细错误只写日志，不回传给浏览器
    console.error('Cloudinary Upload Error:', error);
    res.status(500).send({ message: 'Upload failed' });
  }
};

module.exports = { uploadImage };
