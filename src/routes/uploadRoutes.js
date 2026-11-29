/**
 * 图片上传路由  挂载前缀：/api/upload
 *
 * 只声明鉴权、multer 中间件和 controller。上传到 Cloudinary 在 uploadController。
 */

const express = require('express');
const multer = require('multer');
const { isAdmin, isAuth } = require('../utils.js');
const { uploadImage } = require('../controllers/uploadController.js');

// 文件放内存里再转给 Cloudinary：限制 5MB、只收图片
const upload = multer({
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (/^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new multer.MulterError('LIMIT_UNEXPECTED_FILE', file.fieldname));
    }
  },
});
const uploadRouter = express.Router();

uploadRouter.post('/', isAuth, isAdmin, upload.single('file'), uploadImage);

module.exports = uploadRouter;
