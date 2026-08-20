/**
 * 图片上传路由  挂载前缀：/api/upload
 *
 * 只声明鉴权、multer 中间件和 controller。上传到 Cloudinary 在 uploadController。
 */

const express = require('express');
const multer = require('multer');
const { isAdmin, isAuth } = require('../utils.js');
const { uploadImage } = require('../controllers/uploadController.js');

const upload = multer();
const uploadRouter = express.Router();

uploadRouter.post('/', isAuth, isAdmin, upload.single('file'), uploadImage);

module.exports = uploadRouter;
