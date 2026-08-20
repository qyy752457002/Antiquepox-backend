/**
 * 图片上传控制器
 *
 * 仅管理员。multer 已把文件放进 req.file.buffer，这里再 pipe 到 Cloudinary。
 * 成功后返回 Cloudinary 的 result（含 secure_url），前端把它写进商品 image。
 */

const cloudinary = require('cloudinary').v2;
const streamifier = require('streamifier');

const uploadImage = async (req, res) => {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });

  /**
   * Cloudinary 的 upload_stream 是回调风格，包成 Promise 方便 await。
   * streamifier 把 Buffer 转成可读流再 pipe 进去。
   */
  const streamUpload = (request) => {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream((error, result) => {
        if (result) {
          resolve(result);
        } else {
          reject(error);
        }
      });
      streamifier.createReadStream(request.file.buffer).pipe(stream);
    });
  };

  try {
    const result = await streamUpload(req);
    res.send(result);
  } catch (error) {
    console.error('Cloudinary Upload Error:', error);
    res.status(500).send({ message: 'Upload failed', error });
  }
};

module.exports = { uploadImage };
