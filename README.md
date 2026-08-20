# Antiquepox Backend

Antiquepox 电商站的 REST API：商品目录、用户鉴权、订单与发货、PayPal / Stripe 收款、Cloudinary 图片上传、联系留言。默认监听 `http://localhost:8000`，供同仓库的 React 前端调用。

## 技术栈

| 用途 | 选型 |
| --- | --- |
| 运行时 | Node.js 18+、Express 4 |
| 数据库 | MongoDB（Mongoose 9） |
| 鉴权 | JWT（30 天）+ bcrypt |
| 支付 | PayPal Client ID、Stripe PaymentIntents |
| 媒体 | Cloudinary + Multer（内存 buffer 再上传） |
| 邮件 | Nodemailer（Gmail SMTP 587 / STARTTLS） |
| 限流 | express-rate-limit（登录 / 注册 / 忘记密码） |

## 目录结构

```
backend/
├── .env                 # 密钥与连接串（不要提交）
├── config.js            # 把 process.env 映射成应用配置
├── utils.js             # JWT、isAuth / isAdmin、邮件模板
├── package.json
└── src/
    ├── server.js        # 入口：连库、CORS、挂路由、生产静态托管
    ├── config.js        # 转发到根目录 config.js
    ├── utils.js         # 转发到根目录 utils.js
    ├── data.js          # GET /api/seed 用的示例用户和商品
    ├── models/          # Model：User、Product、Order、Message
    ├── controllers/     # Controller：接收 req/res，调用 Model，返回 JSON
    ├── routes/          # 只声明 URL + 中间件 + 对应 controller
    └── util/logger.js   # Morgan 访问日志（当前未挂到 server.js）
```

按 MVC 分层：`routes/` 只做分发（类似 Django 的 `urls.py`），`controllers/` 编排请求，`models/` 管数据和规则。本项目前后端分离，View 在 React 前端；后端 Controller 用 `res.send` / `res.json` 把数据交给前端渲染。

`src/config.js` 和 `src/utils.js` 只做 `require('../...')` 转发，方便路由写成 `require('../config.js')`。注意：`.env` 里是 `MONGODB_URI`，配置对象对外字段名是 `MONGODB_URL`。

## 环境要求

- Node.js 18+ 与 npm
- MongoDB（本地或 [Atlas](https://www.mongodb.com/atlas)）
- 完整流程还需要：PayPal 沙箱应用、Stripe 测试密钥、Cloudinary、Gmail 应用专用密码

## 快速开始

```bash
cd backend
npm install
```

在 `backend/.env` 填好变量（见下节），然后：

```bash
npm start
```

控制台出现 `connected to db` 和 `serve at http://localhost:8000` 即启动成功。连库失败不会立刻退出进程，但后续接口会报错。

前端开发服务器默认 `http://localhost:3000`，CORS 已放行 `3000` 和 `3001`（CRA 端口被占用时的回退）。前端 `.env` 需设置：

```env
REACT_APP_API_URL=http://localhost:8000
```

### 脚本

| 命令 | 说明 |
| --- | --- |
| `npm start` | `node src/server.js` |
| `npm run setup` | `npm install && npm update` |

## 环境变量

不要提交真实密钥。复制下面的形状后自行填写。

```env
BASE_URL=http://localhost:3000
PORT=8000
JWT_SECRET=replace-with-a-long-random-string

# 斜杠后必须带库名，否则会落到默认库 test
# Atlas: mongodb+srv://USER:PASS@cluster.mongodb.net/antiquepox
MONGODB_URI=mongodb://127.0.0.1:27017/antiquepox

PAYPAL_CLIENT_ID=

STRIPE_PUBLISHABLE_KEY=pk_test_...
STRIPE_SECRET_KEY=sk_test_...

CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=

# Gmail：NODE_PASSWORD 必须是应用专用密码，不是登录密码
NODE_USER=you@gmail.com
NODE_PASSWORD=gmail-app-password
EMAIL_FROM=you@gmail.com
EMAIL_TO=you@gmail.com
```

说明：

- `BASE_URL` 用于拼接忘记密码邮件里的前端链接；未配置时开发环境回退 `http://localhost:3000`。
- `PAYPAL_CLIENT_ID` 为空时，`GET /api/keys/paypal` 返回沙箱占位符 `sb`，按钮能渲染但不能真实收款。
- `JWT_SECRET` 生产环境必须换成足够长的随机串。
- 部分 Windows 网络解析 Atlas `mongodb+srv` 会失败，`server.js` 会把 Node DNS 设为 `8.8.8.8` / `1.1.1.1` 并优先 IPv4。

## 鉴权

受保护接口需要：

```http
Authorization: Bearer <jwt>
```

| 中间件 | 行为 |
| --- | --- |
| `isAuth` | 校验 JWT，解码结果挂到 `req.user`；无 token → `401 No Token`，无效 → `401 Invalid Token` |
| `isAdmin` | 必须先过 `isAuth`；`req.user.isAdmin !== true` → `401 Invalid Admin Token` |

登录、注册、改资料成功后都会签发新 token。密码规则：至少 8 位，且同时包含大写、小写、数字、特殊字符。

### 限流（按 IP）

| 接口 | 窗口 | 次数 |
| --- | --- | --- |
| `POST /api/users/signin` | 15 分钟 | 10 |
| `POST /api/users/signup` | 1 小时 | 5 |
| `POST /api/users/forget-password` | 10 分钟 | 5 |

## 种子数据

仅开发使用。每次调用都会 **清空** `products` 和 `users` 再插入 `src/data.js`：

```text
GET http://localhost:8000/api/seed
```

示例管理员账号见 `src/data.js`（例如 `gabudemy@gmail.com` / `Gabe1234`）。上线前务必改掉，生产环境不要暴露此接口。

启动时还会对商品做一次数据修补：空评价却带假评分的文档会清零；负数库存钳回 `0`。

## API

开发环境基址：`http://localhost:8000`。错误体一般为 `{ "message": "..." }`。邮箱重复写入会走全局 11000 处理，返回 `409`。

### Seed / Keys

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/seed` | 无 | 清空并写入示例用户、商品 |
| GET | `/api/keys/paypal` | 无 | 返回 PayPal Client ID 或 `sb` |

### 商品 `/api/products`

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| GET | `/` | 无 | 全部商品（画廊，不分页） |
| GET | `/search` | 无 | 搜索与分页，见下方查询参数 |
| GET | `/categories` | 无 | 去重后的分类数组 |
| GET | `/slug/:slug` | 无 | 按 SEO slug 取详情 |
| GET | `/:id` | 无 | 按 MongoDB `_id` 取一件 |
| GET | `/admin` | 管理员 | 后台分页列表 |
| POST | `/` | 管理员 | 创建带时间戳占位名的商品，随后再编辑 |
| PUT | `/:id` | 管理员 | 保存编辑表单 |
| DELETE | `/:id` | 管理员 | 删除商品 |
| POST | `/:id/reviews` | 登录 | 写评价；同一用户名只能评一次 |

`GET /search` 查询参数：

| 参数 | 说明 |
| --- | --- |
| `query` | 名称关键字，`all` 表示不限 |
| `category` | 分类，`all` 表示不限 |
| `price` | 区间 `"min-max"`，如 `1-50` |
| `rating` | 最低星级 |
| `order` | `featured` / `lowest` / `highest` / `toprated` / `newest` |
| `page` / `pageSize` | 分页，默认每页 12 |

后台列表同样支持 `page`、`pageSize`。

### 用户 `/api/users`

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| POST | `/signin` | 无（限流） | `{ email, password }` → 用户信息 + token |
| POST | `/signup` | 无（限流） | `{ name, email, password }`；邮箱已存在 `409` |
| POST | `/forget-password` | 无（限流） | `{ email }`，发 10 分钟有效的重置链接 |
| POST | `/reset-password` | 无 | `{ password, token }` |
| PUT | `/profile` | 登录 | 改自己的姓名 / 邮箱 / 密码，返回新 token |
| GET | `/` | 管理员 | 全部用户（不分页） |
| GET | `/admin` | 管理员 | 分页用户列表 |
| GET | `/:id` | 管理员 | 按 id 取用户 |
| PUT | `/:id` | 管理员 | 改姓名 / 邮箱 / `isAdmin` |
| DELETE | `/:id` | 管理员 | 删除；`admin@example.com` 不可删 |

静态路径（`/admin`、`/profile`、`/signin` 等）必须注册在 `/:id` 前面，否则会被当成 id。

### 订单 `/api/orders`

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| POST | `/` | 登录 | 从购物车下单；库存不足 `400` |
| GET | `/mine` | 登录 | 当前用户的历史订单 |
| GET | `/:id` | 登录 | 订单详情（支付页会先调） |
| PUT | `/:id/pay` | 登录 | 标记已付款、原子扣库存、累加 `sold`、异步发收据 |
| PUT | `/:id/shipped` | 登录 | 填承运商 / 运单号 / 预计天数后标已发货并发邮件 |
| GET | `/` | 管理员 | 全部订单（populate 用户 name/email） |
| GET | `/admin` | 管理员 | 后台分页 |
| GET | `/summary` | 管理员 | 仪表盘：订单数、销售额、用户数、每日订单、分类分布 |
| DELETE | `/:id` | 管理员 | 删除订单记录 |

`POST /` 请求体要点：`orderItems`、`shippingAddress`、`paymentMethod`（`PayPal` 或 `Stripe`）、`itemsPrice` / `shippingPrice` / `taxPrice` / `totalPrice`。`orderItems` 里的商品 `_id` 会写入 `product`，供付款后扣库存。

`PUT /:id/pay` 用 `findOneAndUpdate({ isPaid: false })`，重复回调不会再次扣库存。拿到 Stripe `client_secret` **不代表**已付款，真正改 `isPaid` 在本接口。

### Stripe `/api/stripe`

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| GET | `/key` | 无 | 可发布密钥，给前端 `loadStripe` |
| GET | `/secret/:id` | 无 | 按订单金额（美元 × 100 美分）创建 PaymentIntent，返回 `client_secret` |

### 上传 `/api/upload`

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| POST | `/` | 管理员 | `multipart/form-data` 字段名 `file`，上传到 Cloudinary，返回含 `secure_url` 的 result |

### 留言 `/api/messages`

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| POST | `/contact` | 无 | Contact 页提交：`fullName`、`email`、`subject`、`message` 等 |
| GET | `/` | 管理员 | 全部留言 |
| GET | `/admin` | 管理员 | 分页列表 |
| GET | `/count` | 管理员 | `{ count }`，给角标 |
| DELETE | `/` | 无 | 用 `update_time` + `fullName` + `email` + `subject` + `message` 组合匹配删除 |
| POST | `/reply` | 无 | 给留言人发 `Re: 原主题` 邮件 |

## 数据模型

集合名由 Mongoose 模型名转成小写复数。

**User** — `name`、`email`（唯一）、`password`（bcrypt 哈希）、`isAdmin`、`resetToken`

**Product** — `name` / `slug`（均唯一）、`category`、`image`、`images[]`、`price`、`countInStock`、`sold`、`from`、`finish`、`rating`、`numReviews`、`reviews[]`、`description`。序列化时用真实 `reviews` 覆盖可能过期的评分字段。

**Order** — `orderItems`（下单快照，含 `product` 引用）、`shippingAddress`（注意字段是 `states` 不是 `state`）、`paymentMethod`、`paymentResult`、价格拆分、`user`、`isPaid` / `paidAt`、`isShipped` / `shippedAt`、`deliveryDays`、`carrierName`、`trackingNumber`

**Message** — `fullName`、`email`、`subject`、`message`、`replied`、`replyContent`、`replyEmail`、`replySentAt`、`update_time`

## 结账流程

1. 前端按库存限制加入购物车。
2. 登录后提交收货地址，选择 PayPal 或 Stripe。
3. `POST /api/orders` 写入未付款订单。
4. PayPal 前端 SDK 收款，或 Stripe Elements 用 `client_secret` 确认卡支付。
5. 成功后调用 `PUT /api/orders/:id/pay`：标已付款、扣库存、`sold += qty`、异步发收据。
6. 管理员 `PUT /api/orders/:id/shipped`，顾客收到承运商与运单号邮件。

## 生产环境

1. `NODE_ENV=production`，使用强 `JWT_SECRET` 和独立数据库。
2. 不要对外暴露 `GET /api/seed`。
3. 先构建前端：`cd frontend && npm run build`。
4. 启动本服务。生产模式下 Express 托管 `frontend/build`，未匹配的 GET 回退 `index.html` 给 React Router。
5. 若站点不是 `localhost:3000/3001`，更新 CORS `origin`。

## 许可证

UNLICENSED — 私有项目，未作为 npm 包发布。
