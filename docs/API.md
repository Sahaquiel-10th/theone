# ONE MVP API

## 2026-11-10 外部成果交付语义

外部写入接口按[外部接口交付契约](EXTERNAL-DELIVERY-CONTRACT-20261110.md)分别表达原稿、交付与后台检查。可信业务成功回执及精确成果标识完成该写入步骤，完整性检查另行返回安全状态。仅受理、异步 pending 或无回执的请求继续查询原操作，不用 HTTP 状态或页面存在推断本次写入成功。

已交付任务的后台检查可以产生确切缺失或暂无法判断提醒，不把该写入回退为未完成。公开结果仅提供所有者有权访问的原稿与成果入口，继续采用服务端身份、字段白名单和通知版本去重。

## 2026-10-18 分派接收与失败反馈

- `delegate_task/delegate_tasks` 增加可选 `capabilityIds`，直接接受本轮授权能力目录的卡片编号。旧 `featureIds` 支持真实功能编号及本轮已授权卡片编号；内置生图按图片任务处理，不再误查普通功能。执行前重新校验发布版本、账号、设备与预算，不能通过去前缀获得权限。
- 能力发现返回 `invocation` 调用示例；图文依赖通过既有 `dependsOn` 传递真实成果。结构化网页直出继续校验对应已发布功能和受审渲染器，不增加任意执行入口。
- 普通网页任务可嵌入其明确前置任务回执中的私有图片，适用于模型执行和结构化直出。服务端只读取同一用户/空间、已完成且仍可访问的前置成果；不接受模型提供的任意图片网址或文件编号，不从其他任务猜配图，不因原图丢失而自动重画。
- 内部预览与网页导出复用相同的前置配图解析，并按文件绑定的任务回执重新校验访问。已保存网页可直接恢复配图，不重生成、不改历史或追加生成用量；图片或来源失效时返回受控不可用提示，不能改用其他图片。
- 仅参数适配错误、无回执的行动承诺允许当轮最多两次纠正（总模型轮次最多六轮，仍受原预算、授权和停止检查）。不是重跑用户任务；网络、供应商和不确定写入不得按此机制重放。
- 工具未就绪等可解释阻碍保存为 ONE 的普通回复，说明未开始和下一步；已落库子任务优先按原回执恢复关联，不再分派。客户端发送失败先核对原操作编号，避免已成功回复后又显示失败，技术原因留在当前用户的诊断记录。

## 2026-10-18 能力发现与固定流程

- 新增服务器提供给调度的 function `discover_capabilities({query,industry?,category?,outputKind?,offset?})`，不是公共 HTTP 执行入口。query 最多 300 字，每页最多 8 个；返回当前已授权能力的 name/description/真实调用标识/倍率与发现信息，以及 total/nextOffset。行业影响排序，不隔绝通用能力。返回不包含提示词、凭据、平台正文或执行结果。明确只回答、不执行的请求也允许只读查目录。
- 原官方功能草稿/认定/发布接口与执行 AI 草稿/发布接口增加可选 `discovery`：`industries/scenarios/aliases` 各最多 12 项，每项 60 字；`avoidWhen` 最多 500 字，`examples` 最多 3 项，`acceptance` 最多 4 项，后两者每项最多 100 字。描述不增加权限，草稿不影响已发布行为。
- `GET /api/admin/capabilities` 增加 `kind:workflow` 的个人使用说明卡片，展示固定阶段及触发入口；仍由超管 Key 保护。其策划模型/提示词复用 welcome_manual 配置，图片通道沿用 image_generation。
- 资料完成继续使用原引导接口，不新增浏览器可指定任意流程、用户、Workspace 或免费次数的接口。服务端记录固定流程版本并通过已有任务引擎生成；旧接收回执与未决尝试不重跑。

## 对话附件（2026-09-20）

以下接口均强制登录、精确用户/Workspace 及在线 Key 证明：

- `POST /api/attachments/uploads`：`filename,size,mimeType`，返回公开 attachment 摘要和 `chunkBytes`。
- `PUT /api/attachments/:id/chunks?offset=N`：application/octet-stream，每片最多 4 MiB，返回已提交的 `uploadedBytes`；顺序写入，不接受跨账号 ID 或错误偏移。
- `POST /api/attachments/:id/complete`：完整上传后进入后台解析队列。
- `GET /api/attachments/:id`：只返回状态和公开元数据，不包含路径、全文或分段数据。
- `POST /api/attachments/:id/retry`：仅重试解析失败的原件。
- `GET /api/attachments/:id/content`、`DELETE /api/attachments/:id` 沿用权限约束；只有已就绪附件允许下载，已绑定对话的附件不能单独删除。
- 旧 multipart `POST /api/attachments` 返回 409，请旧页面刷新。
- 长附件全文总结的 `POST /api/chat` 可以返回 202 `{pending:true,operationId}`；继续查询现有操作结果接口。分段调用与最终回答分别留下用量记录，不能重发代替轮询。

限制和维护说明见《对话附件升级计划》。

> 状态：2026-09-15 本地实现契约；本轮修改尚未上线或灌装，新接口不能视为生产已经可用。

## 通用规则

- 浏览器使用 HttpOnly Session Cookie；
- Workspace 从已认证身份和 Membership 解析；
- Provider 凭据永不返回浏览器；
- 错误响应包含稳定 `code` 和 `requestId`；
- Challenge、登录码和授权流全部有 TTL、Workspace/Device 绑定与重放保护。
- 本轮 Key Session/Launcher 还必须匹配当前电脑本地 `installationId`。浏览器附带预期账号 `X-One-User`，账号切换时拒绝旧页面请求并返回 `SESSION_CHANGED`，不得用该 Header 绕过服务端身份或 Membership。
- 除 `/api/me`、超管恢复登录和 OAuth 回调外，私人内容、知识连接、计费与管理接口都要求 ONE Key Session；超管接口同样要求超管自己的 Key 在场。

## ONE Key（当前）

### `POST /api/one-key/challenge`

Launcher 提交 `deviceId + installationId`，服务端返回短时 challenge。installationId 在当前电脑本地生成，不来自 U 盘。未知、挂失或停用设备拒绝；旧启动器缺失安装身份时要求升级，不签发可降级 Session。

### `POST /api/one-key/challenge/:challengeId/verify`

验证设备证明并签发一次性登录码。响应不直接返回长期浏览器 Session。

### `POST /api/auth/one-key/redeem`

Launcher 只把一次性码放在 URL Fragment（`#one-key=...`）中，因此 Web 服务器和代理日志不会收到它。浏览器立即兑换并清除 Fragment，服务端设置绑定用户/Workspace/设备/installationId 的 HttpOnly Session；重复兑换返回稳定错误。

### `GET /api/one-key/launcher`（WebSocket Upgrade）

Launcher 声明设备与 installationId 后完成签名认证。每次受保护请求匹配 Session 和当前 socket 的安装身份，再发一次性挑战；Launcher 必须当场读取 U 盘私钥签名。无通道或电脑不匹配直接拒绝，等待签名最多约 2 秒。Key 在别的电脑在线不算当前电脑在场。返回 428 的在场错误或 `ONE_KEY_UPGRADE_REQUIRED`，不允许先调用模型再拦截。

### `GET /api/admin/one-keys`

平台管理员须使用本人默认空间的完整管理员 Key。返回已绑定设备、原始序列号、稳定管理号、来源、当前使用标记、状态与时间。已返工放行的原绑定不再出现在管理员和用户设备清单中。普通挂失记录仍可查。历史管理号仅供查询，不替换签名或绑定使用的设备标识。响应不含密钥、可信电脑列表或卷标识。

### 个人手动开户与签发已停用

旧版 `POST /api/admin/one-keys` 和 `POST /api/admin/users` 在管理员鉴权后返回 410 和 `SCAN_ACTIVATION_REQUIRED`。首次微信扫码建立或关联个人账号。企业独立管理接口不在本次变更范围。

### `POST /api/admin/one-keys/:id/revoke`

挂失同时使未完成的挑战、一次性登录码失效。不能挂失当前使用的管理员 Key。重复请求保留第一次时间，设备记录不物理删除。

### 制盘码和设备查询

以下管理接口均为 POST。服务端验证完整管理员 Key、所属账号和个人空间，写操作须附加 `X-ONE-Factory-Confirm: yes`。不接受请求体覆盖授权范围。

- `/api/factory/inventory` 传空对象查本管理员制盘记录，传 `batchId` 只查该批次。空批次返回空列表，批次不存在或不属于当前操作者则拒绝。每项返回 `hardwareRecorded`（已记录硬件摘要）、`formatted`（记录中的前后卷 UUID 不同）、`canReissue` 和可选的 `reissueRevision`、`reissueStatus`、`replaces`、`replacedBy`。不返回 USB 序列号、硬件摘要、卷 UUID 或凭证明文。
- `/api/factory/reissue/create` 传 `{serial,expectedRevision}`，版本取当前记录的 `reissueRevision ?? 0`。仅原制盘管理员可为符合条件的已激活个人盘生成，排除当前登录盘、普通挂失盘及已返工完成的盘。首次确认在同一事务内挂失旧设备并创建单盘授权。原账号与已发权益保留。只在本次响应返回 `{code,serial,expiresAt}`，返工码有效 24 小时。旧号在复检前的 `reissueStatus` 为 `pending`（待返工）或 `reserved`（已领新号待复检）。复检完成前可重发，旧码与其工位授权失效，保留进度。版本冲突返回 409，刷新核对后再操作。
- `/api/factory/codes` 列出自己的批次与计数，包含归档和回收站。只有 `codes/create` 返回一次明文制盘码。
- `codes/update` 传 id、label、limit、expectedUpdatedAt（取 updatedAt 或初始 createdAt）及可选 extendDays。用量由已领号记录计算，改名和续期不会重置。过期后从当前时间起算延期。
- `codes/revoke` 永久停用。已结束且没有待复检记录时可 `codes/archive`。仅未领号的批次允许 `codes/delete`，同时停用。用 `codes/restore` 恢复归档或回收站记录，不能复活已停用的码。以上操作均按 id 定位并记录审计。

### 制作器 0.4.38 · 工位授权与制盘

以下工位接口均为 `POST /api/factory/…`，使用 JSON。工位会话最长 4 小时，不能超过对应授权码有效期。禁止把制盘码、返工码、会话密钥或盘内凭证写进 URL、日志或工单。

1. 工位以随机 `sessionSecret` 调用 `pair` 取得 `pairId` 和六位 `displayCode`。管理员在 5 分钟内通过带确认头的管理接口 `approve` 提交这两个值，单次授权最多新制 100 把。也可由工位调用 `redeem` 提交 `{code,sessionSecret}` 兑换限额制盘码或单盘返工码。后者额外返回 `reissueSerial`，仅限指定原盘，不消耗供应商批次额度。
2. `status` 以 `{pairId,sessionSecret}` 查授权。确认清空后、格式化前增加 `preflight: "the-one-v1"`、`sourceVolumeUUID` 和 `hardwareHash`（USB 序列号的 SHA-256 摘要）。返工加 `reissueDeviceId` 和 `reissueDigest` 核对原设备与资格摘要，服务端记录核验结果。格式化后再次预检，带上新的 `volumeUUID`。工位要求响应含 `status: "approved"`、匹配的 `profile` 及 `formatRequired: true`。预检不占名额。
3. `reserve` 和 `release` 用 `Authorization: Bearer <sessionSecret>`。新领号调用 `reserve` 提交 `requestId, sourceVolumeUUID, volumeUUID, hardwareHash, digest, profile, version`。其中 `digest` 是新激活资格摘要，`version` 是内置启动器版本 0.4.34。服务器核对授权、额度、介质与摘要，返回 `serial` 和 `reserved`。同一授权范围、相同申请及介质重试复用原号。旧版已领号的申请仍可按原回执完成，新申请缺格式化前后记录或硬件摘要会被拒绝。
4. 工位断电重插并回读通过后，`release` 提交 `requestId, volumeUUID, digest, serial`。服务端确认匹配后返回 `ready` 并开放微信激活。返工放行时旧号清除可信电脑记录并退出设备清单，保留审计历史。库存改为只列新号，状态 `ready`，未绑定。新号继承原批次归属，已用名额不变，激活数按新号状态统计。管理员可在授权范围内用 `replaces` 匹配原号，原号不能用于推断新买家归属或授予权限。新买家首次激活赠普通会员 1 个月（99 元档），原账号已领取过同一只盘的赠送时不重复发放，管理清单返回 `giftAlreadyGranted: true`。

#### 放行前误开启动器

- `POST /api/one-key/activation/start` 收到有效厂制票据，卷 UUID 匹配且未放行、未绑定时，返回 `409 INSPECTION_REQUIRED`，提示交回制盘人员复检。此时不创建扫码会话。未知票据或卷不符仍返回 `403 UNAUTHORIZED`，公开的 `/api/one-key/activation/check` 对未放行盘只返回 `{"status":"unavailable"}`。
- `POST /api/factory/inspection` 使用 `Authorization: Bearer <sessionSecret>`。仅提交原回执的 `requestId, volumeUUID, digest, serial, hardwareHash, version, profile, sourceVolumeUUID`。仅原记录没有 `sourceVolumeUUID` 时省略该字段。不得传入临时文件内容、密钥或额外字段。`version` 仍是启动器版本 0.4.34。
- 服务器核验当前管理员、工作区、授权 Key 和原制盘批次或返工权限。唯一匹配且尚未放行、未绑定的记录返回 `{"status":"reserved","serial":"<原设备号>"}`。即使剩余名额为零也可查。只读查询不续期、不领号、不扣额度、不放行。参数错误返回 400，授权无效或过期返回 401 或 403。记录不存在、有冲突、已放行或已绑定均返回 `409 CONFLICT`，不返回设备详情。
- 工位先验证原盘、回执、双端程序和凭证完整性，并要求操作员确认。仅查询成功且设备号一致时可清理本次 `activation-pending.json`，随后重新校验并用原号调用 `release`。查询失败或结果不确定时保留原盘和回执，不用 `reserve` 试探状态。

## 账号资料与内测反馈（本轮）

- `GET /api/me/profile`：返回当前账号默认 Workspace 的称呼和持久化引导进度；
- `PATCH /api/me/profile`：接受 `displayName`（1–40 个可见字符）或 `onboardingAction=knowledge_connected|knowledge_skipped|complete`。不能修改登录用户名、角色或 Workspace；connected 步骤验证当前 Workspace 确有连接，完成之前需填写称呼并选择连接或跳过；
- `POST /api/me/feedback`：接受本人 assistant `messageId`、`rating=helped|not_solved`、可选 `comment` 与 `shareComment=true`。有说明而没有明确同意时拒绝；最多 500 字符，requestId 从原消息/本人上下文记录派生，不信任客户传入的关联；
- `GET /api/conversations/:id/feedback`：读取本人该对话的最新回答反馈；前端不为每条消息自动发独立查询；
- `GET /api/admin/users/:id/beta?offset=0&limit=20`：仅在场超管返回 `{engagement,feedback}`。有效完成问答/知识回答/有效使用天数与首次使用时间不含私人内容；反馈默认折叠、分页（上限 50），只有用户明确分享的说明可见，不附带原问题、答案、来源或附件。

以上均要求在场 Key 和 Membership，普通账号不能使用超管接口，超管也不能借反馈接口读取他人私人对话。

## 内部连接工厂 0.1（2026-09-08）

- `GET /api/connectors`：在已验证的当前 Workspace 下列出服务端登记的连接器、版本、能力和状态，不触发远端探测。
- `POST /api/connectors/:id/check`：显式检查已登记连接器。得到的有效存储授权使用检索接口检查；本机执行只确认通道，不启动任务或隐式授权。
- 两者沿用 Session、Membership 和 ONE Key 请求证明，服务层再次校验 Workspace；不接受请求体或查询参数覆盖账号、工作区、设备或目标地址。
- 返回 `health.state/code/message/evidence`，显式检查另含 `checkedAt`；原始错误、密钥、设备标识和个人内容不出现在结果中。
- 无任意注册/脚本/URL 执行接口。详见 [内部连接工厂](CONNECTOR-FACTORY.md)。

## 得到授权兼容接口

### `GET /api/knowledge/connections/getnote`

返回当前 Workspace 连接状态，不返回凭据。

### `POST /api/knowledge/connections/getnote/device-flow`

启动官方授权。用户前提是已经注册得到并开通会员。当前官方响应有效期为 600 秒；过期后必须重新发起，ONE 不延长或复用失效授权码。

### `POST /api/knowledge/connections/getnote/test-connect`（仅开发诊断）

仅用于开发诊断，默认关闭。正式用户路径始终使用官方设备 OAuth：Client ID 属于 ONE，用户只需在得到官方页面登录并授权，不需要打开开发者后台、创建应用或复制 API Key。

### `POST /api/knowledge/connections/getnote/device-flow/:flowId/poll`

等待或上游临时失败时返回 202；成功换取的 API Key 先写入加密授权事务，再执行真实召回检查，避免验证暂时失败后重复消费一次性授权码。成功后按 Workspace 加密保存 API Key。业务请求按得到官方 CLI 当前契约发送 `Authorization: Bearer <API Key>` 和 `X-Client-ID`。首版不创建或绑定专属知识库。
授权事务同时绑定 Workspace、发起用户和连接器；服务器重启后可以继续轮询，其他账户使用同一 `flowId` 只会得到不存在。`authorization_pending`、`slow_down`、拒绝、过期和已消费分别处理；轮询中的短租约阻止多个标签页并发消费同一授权码。

### `DELETE /api/knowledge/connections/getnote/device-flow/:flowId`

取消当前用户、当前 Workspace 的未完成授权。取消或断开会原子清除授权事务，已经在途的旧轮询不能随后恢复连接。

### `DELETE /api/knowledge/connections/getnote`

清除加密凭据并停止后续召回。

## Notion MCP 只读连接

- `GET /api/knowledge/connections/notion`：返回当前 Workspace 的公开连接状态，不返回 OAuth 客户端 secret、access token 或 refresh token。
- `POST /api/knowledge/connections/notion/oauth/start`：为当前 Workspace 启动带 PKCE 的 Notion 官方 OAuth；仅 Workspace 所有者可用，返回官方授权地址。
- `GET /api/knowledge/connections/notion/oauth/callback`：使用只存哈希的短时、单次 state 完成 code 交换，真实执行一次只读检查后，把加密凭据绑定到发起授权的 Workspace，再无感返回 ONE。应用重启不会丢失尚未完成的回调。
- `DELETE /api/knowledge/connections/notion`：清除当前 Workspace 的用户令牌并停止 Notion 召回。

知识检索只调用 `notion-fetch`、`notion-search`，搜索使用 `sort: last_edited` 的工作区检索，不调用 Notion AI。知识适配器仍为只读。用户于 2026-10-12 单独批准 Notion 草稿写入，写入通过下列独立权限和路径执行，不扩大其他知识连接器的权限。

### Notion 草稿写入

- `POST /api/knowledge/connections/notion/oauth/start`：原只读流程保持不变；请求 `{enableWriting:true, confirmed:true}` 才创建写入升级授权。OAuth 完成后验证官方创建和更新工具可用，授予绑定到连接、发起用户和新授权编号的写入许可。不静默沿用旧许可；升级失败或取消保留原连接。
- `GET /api/knowledge/connections/notion/writing`：返回本人是否可写、保存页面与参考文章编号，不返回令牌。未授权者只能看到连接状态。
- `PUT /api/knowledge/connections/notion/writing`：仅所有者可设置 `{parent:普通页面链接, references:参考文章链接数组}`。重新核对页面访问权限；最多五篇参考文章。第一版不支持数据库作为创建位置。
- `POST /api/coordinator/follow-ups/shelve` 收起当前用户在本空间指定轮次的待处理提醒。传入 `items` 数组，每项仅含 `taskId` 和 `receiptId`，每批最多 100 项。返回确认收起的配对和跳过数。轮次变化或已经结束跟进的条目不会被修改。收起同时标为已读，保留原任务及成果，可在任务记录放回。
- `POST /api/coordinator/messages` 和 `POST /api/coordinator/tasks/:id/messages`：支持 `outputDestination: notion`，由服务端选择实际授权目录；不接受客户端任意 MCP 工具或目标页编号。
- `POST /api/coordinator/tasks/:id/notion/verify` 对原任务的精确成果进行只读核对，记录内容覆盖结果。原稿、回执、目标与检查点证据完整时，可结算已证明的保存步骤并重新派生工作流状态。已确认交付保持完成，后台差异另行提示。取消、停止、跨账号和未知目标继续按原权限边界处理。

写作模型与默认提示词在管理后台的「Notion 写作模型与提示词」配置。ONE 模型生成正文，Notion MCP 只保存数据；不调用 Notion AI、Custom Agent 或 AI Search，沿用 ONE 的模型实际用量计费。

首次写入仅在指定父页面下创建一篇草稿。对应任务绑定页面编号；同一任务排队的补充在真正执行时解析已创建的页面，不另建一篇。后续只允许精确替换本轮读取的原文；正文结构标签不能借机移动子页面、数据库或关联内容。

保存前持久化本轮意图与完整源成果，远端返回本次业务成功回执后立即绑定精确页面并完成该保存步骤。后台回读按源内容分段保序检查覆盖，允许平台附加内容和格式表示变化。无回执、超时或断连可能留下未知交付与已知页面位置，此时查询原结果并明确保存状态待确认。未确定结果的旧写入继续约束后续修改，重复请求复用原操作。参考文章按需读取，ONE 留存自己生成的成果，不执行知识平台整库同步。

## 分身编辑、关闭、重开与回收站（2026-10-27）

下列管理接口沿用 `keyAuth`，必须为当前 ONE Key 对应的已启用用户、有效 Workspace 及该空间的 owner；空间和用户来自服务端身份，不接受请求体覆盖。每个分身同时绑定 `workspaceId + userId`，猜测编号不能读取或修改别人的配置。企业空间沿用已有对外分享限制。本次不调整生产价格、余额、权益有效期或支付能力。

分身状态与删除标记分开：`status=draft|active|closed`；`deletedAt` 存在表示已移入可恢复的回收站。只有未删除、有效且授权仍可用的 `active` 分身可对外访问。关闭不是删除，恢复也不是开放。

### 管理列表与配置

- `GET /api/sharing/manage?page=1&q=关键词`：默认仅当前作者的非删除记录，每页 10 项，`q` 搜索名称和介绍。返回 `{ready,items,total,trashTotal,...}`；`trashTotal` 是本人全部回收站数量，不受 `q` 影响。
- `GET /api/sharing/manage?trash=1&page=1&q=关键词`：仅回收站；`trash=0` 等同默认，其他值返回 400。列表项包括 `id,status,version,deletedAt?` 及原有配置摘要、用量统计；未分享或已删除记录不返回 `slug`。不返回提示词正文、访客问题、服务码哈希、客户信息或凭据。
- `GET /api/sharing/manage/:id/config`：`draft`、`active`、`closed` 均可编辑回读；回收站返回 404。返回当前配置及每页最多 5 份历史配置，最多保留 20 份配置历史。历史不复制实际服务码、服务资格或客户信息列表；现行服务承诺保留在原分身记录。`legacyPrompt:true` 表示旧记录没有单独保存作者回答要求，客户端不得把旧混合系统提示词冒充可编辑正文。
- `POST /api/sharing/manage/:id/update`：提交完整配置、当前 `version` 与 `confirmed:true`，`intent` 只可省略或为 `draft`。`closed` 无论是否传 `intent:draft` 都保持关闭；`draft` 保持未分享；`active` 的正常更新保留同一链接并使旧访客会话失效，不能用 `intent:draft` 偷偷变为未分享。响应 `{id,status,version,slug?}`，只有 `active` 返回 `slug`。保存配置不调用模型、不新建访客，也不清零已有用量。

`days` 对未分享、关闭配置表示下次明确开放后的有效天数；显式开放时才开始计算。已有未保存这个配置值的记录按当时剩余天数有界推导。正常更新仍检查实际模型、已选择功能发布版本、知识来源绑定、历史已用与预留以及已发行服务承诺；不能通过编辑减少已承诺的总额度或服务期限。有访客问题运行时，修改配置和删除均拒绝，不在后台重跑。旧记录若 `legacyPrompt:true`，直接开放／重开返回 409 `PUBLICATION_LEGACY_PROMPT`，须先编辑、明确填写作者自己的回答要求并保存；不猜拆旧模型系统提示词，也不静默丢弃原文。

### 明确的状态操作

以下 POST 均需要 JSON `{version:当前版本, confirmed:true}`。不接收空 body 作为确认；旧版网页须刷新后操作。所有写入在 Store 事务内完成，记录不含正文或凭据的生命周期审计。

| 接口 | 成功响应 | 行为 |
| --- | --- | --- |
| `POST /api/sharing/manage/:id/close` | `{ok:true,id,status:"closed",version}` | 关闭当前分享，版本增加；停止新访问，保留配置、账单和既有交付历史。 |
| `POST /api/sharing/manage/:id/publish` | `{id,status:"active",slug,version,expiresAt}` | 明确开放 `draft` 或重新开放 `closed`，重新校验知识授权、模型和功能。重开保留同一分身 ID，但旋转新 `slug`、增加版本。 |
| `POST /api/sharing/manage/:id/delete` | `{id,status,version,deletedAt}` | 软删除。未分享记录保留 `draft`，其他记录转为 `closed`；不物理删除配置、访客历史、文件、账单或审计。 |
| `POST /api/sharing/manage/:id/restore` | `{id,status,version}` | 移出回收站。原未分享记录仍 `draft`；原分享记录恢复为 `closed`，不会自动开放，须另行确认发布。 |

关闭必须可用于退出公开分享，不因存在运行中访客、已兑换服务资格或未兑换服务码而禁止；不伪造在途模型终态，也不承诺撤销已经发生的费用。关闭不自动撤销、返还或延期这些服务承诺。删除不同：若有运行中访客，返回 409 `PUBLICATION_BUSY`；若有仍有效的未兑换服务码或服务资格，返回 409 `PUBLICATION_SERVICE_COMMITMENT`，要求作者先在原服务管理中明确处理，不能借删除悄悄取消客户权益。关闭仍然可用。

关闭、删除会撤销原分身的有效 API 授权；恢复或重开都不自动恢复它们。重开之后原分享 URL 不再解析到这个分身，旧访客会话与旧 API 令牌不能借同一分身 ID 再次有效；必须使用新链接创建新会话，需要 API 时重新明确签发。账号名下的已发行服务资格和未兑换码仍属于原分身，原额度、期限和不可变方案快照保留，访客通过新会话及原账号继续使用；不带入旧会话聊天内容。

### 版本冲突、回执与保留信息

- 写操作必须携带读到的版本；过期版本返回 409 `PUBLICATION_VERSION_CHANGED` 或既有的开放冲突提示，不覆盖别处的新修改。缺少明确确认返回 400；未带有效 Key 沿用认证错误。
- `close`、`delete`、`restore`、`publish` 在紧邻相应状态转换后接受首次请求的原版本，返回该次已落盘结果而不再次增加版本、旋转链接或增加审计；这是有版本和最近状态约束的回执核对，不是无限期操作编号账本。其他修改已发生后，旧操作不能恢复旧状态。
- `GET /api/sharing/manage/:id/usage` 对回收站中的本人分身仍可用，只返回原有的无正文用量明细。回收站配置、再次保存、发布和服务管理默认不可操作，先恢复再处理；恢复后仍不公开。
- 公共链接、会话和 API 路径统一检查现行分身状态、删除标记、版本及来源授权。关闭或删除不提供隐蔽的公共历史入口；管理接口也不增加管理员读取作者或访客私人正文的能力。
- `deletedAt` 是可选持久字段，使用现有 JSON/记录存储保留；不执行物理清理、不回写历史账单。本轮只支持可恢复删除，没有永久删除接口。

## 分身私有试聊（2026-10-26）

### `POST /api/sharing/manage/preview`

仅用于作者在配置旁测试尚未保存的分身回答，不是公开分享、正式访客会话或功能验收入口。沿用 `keyAuth`，要求已启用账号、有效 Workspace、该空间的 owner Membership 与当前 ONE Key 在场；用户及 Workspace 由服务端身份确定，不能由请求体覆盖。企业空间仍沿用已有分身访问限制。

请求体：

```json
{
  "confirmed": true,
  "operationId": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  "content": "请按你的方法介绍这项服务",
  "config": {
    "prompt": "依据资料回答，不足时说明",
    "modelId": "已开放的问答模型编号",
    "sourceIds": [],
    "service": {
      "mode": "consultation",
      "welcome": "你好",
      "starterQuestions": [],
      "method": "先了解需求，再介绍适合的服务",
      "features": []
    }
  },
  "history": []
}
```

- `confirmed:true` 表示明确确认本次真实测试按作者本人电力计费；外观预览不调用此接口，也不消耗模型电力。试聊不走访客收费、分账或服务资格额度，不修改分身收费配置。
- `operationId` 为 16–128 位字母、数字、下划线或横线；`content` 必填，最多 2000 字符。客户端保留首次提交的完整请求，核对时重用原编号与原内容，不自动换编号重发。
- `config` 接受当前未保存的回答配置：`modelId`、`prompt`（最多 12000 字符）、`sourceIds`（最多 5 个当前 Workspace 已连接来源）及可选 `service`。方法资料最多 12000 字符；用途只允许 `consultation` 或 `knowledge`，与正式分身复用方法及目标提示。服务端重新校验来源与授权绑定，检索前、检索后、计费前均检查授权；未选来源时完全跳过知识检索，不默认读取全部来源。
- `history` 可省略；只接受 `user` / `assistant` 文本，最多 6 条、每条最多 4000 字符、总计最多 12000 字符。客户端仅提交同一分身及同一配置的试聊历史；改变资料、用途或模型后新开试聊，不自动读取作者的私人对话。
- 本接口不提供可执行工具。`service.features` 不参加试聊功能授权或执行，未填写完整的调用条件也不阻塞普通问答，但原始配置仍参与请求指纹。正式保存与发布继续完整校验功能与发布版本，试聊成功不代表功能交付已验收。附件、客户信息提交、访客收费、资格兑换、文件制作及公开分享均不执行；不创建正式 publication、guest session、public run 或作者聊天记录。
- 每次新测试最多取 4 条相关知识候选，注入参考文字最多 12000 字符；无匹配、全部来源不可用及部分失败分别提示，不宣称查全。单次模型输出上限 1200 Token，模型请求超时上限 60 秒，不自动续写或重试。每位作者同一 Workspace 最多一项待处理测试，每分钟最多新建 10 项，超过返回 429。

成功返回 HTTP 200：`{operationId,response,finishReason,warning?,limitations,chargedMicros,heldMicros}`。`response` 为实际模型回答；`chargedMicros`、`heldMicros` 分别为这一次模型调用完成时的实际扣费及仍待核对预留，单位为微电力。用量不确定时提示待核对，不能把预留当成新增已扣费用。回答正文（最多 12000 字符）、费用快照及完成状态在同一事务内写入本人私有回执。

同一用户、Workspace、`operationId` 与请求指纹：

- 已完成：重复 POST 返回持久保存的原回答及原费用；不重新检索、调用模型或扣费，即使之后模型停用，也只核对原回执。
- 问题、配置（包括本轮不执行的功能配置）或历史改变：409 `CHAT_OPERATION_CONFLICT`，不执行新请求。
- 处理中：409 `CHAT_OPERATION_PENDING`；客户端稍后使用原请求再次核对，不生成新编号。
- 已失败或重启后未确认：409 `CHAT_OPERATION_FAILED` / `CHAT_OPERATION_INTERRUPTED`，不重跑原测试。原完成状态缺少可恢复回执时返回 409 `AVATAR_PREVIEW_RESULT_UNAVAILABLE`，不能因此自动调用模型。首次未完成可返回 `AVATAR_PREVIEW_FAILED`；已发生的实际用量保留。

回执读取同样要求当前本人 owner 身份与 Workspace，停用账号或失效 Membership 不能借旧编号读取结果。响应禁止缓存，不包含供应商凭据、模型原始错误、知识连接凭证或其他空间资料。私有测试正文仅由该端点按精确 owner / Workspace 回放，不进入公共分身元数据、访客接口、管理员用量明细、健康统计或上下文日志；此更新不增加管理员查看私人试聊正文的入口。

## Chat（当前，已调整）

聊天请求由服务端使用当前 Workspace 已连接的知识来源执行实时搜索；多个 Provider 的结果公平合并后，将 Top K 作为不可信参考上下文注入模型，并在回答中附带来源。连接缺失时不执行第三方召回；单个 Provider 失败不允许回退到其他 Workspace 的连接。

- `POST /api/chat`：除现有 content/modelId/conversationId/attachmentIds 外，必须提供本次 `operationId`（16–128 位字母、数字、下划线或横线）。先验证 Key，再持久化去重状态，之后才写用户消息、召回与调用模型。
- 同一操作相同内容已完成则返回原结果；处理中返回 `CHAT_OPERATION_PENDING`；同一编号不同内容返回 `CHAT_OPERATION_CONFLICT`；同对话另有请求返回 `CHAT_CONVERSATION_BUSY`，不重复消费上游。
- `GET /api/chat/operations/:operationId`：按当前用户/Workspace 查询原结果；未决/中断/不可恢复结果使用明确错误，不自动重试模型。客户端网络错误应先查此接口，不能直接生成新编号重发。
- 每个回答保存 `requestId`、`knowledgeDiagnostics={status,failures}` 与可选 `attachmentWarning`。status 为 used/no_match/not_connected/partial/failed；部分来源失败也持续显示，不因其他来源成功而隐藏。
- 暂时知识故障允许下次请求或显式 check 重试；授权失效、权限不足明确要求处理，断开后不能由旧请求恢复连接。
- 附件后续上下文仅选择本对话、本用户/Workspace 的历史上传；显示截断/省略说明，不能重用另一对话的已绑定附件。重启保留附件摘要、诊断和原请求编号。

上线前先执行数据库追加迁移 `002-chat-operations.sql`。单笔模型账单幂等和整次用户提交去重分别承担不同层级的保护；本轮仍使用单应用实例 Store，不支持直接横向扩容。

## 本机执行（当前）

- `POST /api/executions/from-message`：从指定对话消息创建任务。服务端只读取截至该消息的当前 Workspace 对话，隐藏整理执行说明，并发送给当前 ONE Key 连接的本机 Runtime。
- `GET /api/executions?conversationId=...`：读取当前用户在该对话下的任务摘要。
- `GET /api/executions/:id`：读取任务和可展示事件，不返回内部执行说明或设备 ID。
- `GET /api/executions/:id/stream`：在一次 ONE Key 请求证明后持续推送任务状态、模型消息、命令与文件变更摘要，任务结束时关闭。
- `POST /api/executions/:id/messages`：在同一本机任务中继续发指令。
- `POST /api/executions/:id/cancel`：停止本机进程。

支持 Local Agent 的 Windows Launcher 在认证响应中声明 `local_tools_v1`。服务端随后通过同一 WebSocket 使用 `local_prepare` 选择工作目录，以 `tool_request/tool_result` 执行受限工具；macOS 仍使用现有 Codex Runtime 协议。两端执行统一本轮暂缓，不保证没有 Codex 的新 Mac 可执行本机任务。

所有读取、继续、停止与 Launcher 回传都同时校验 `workspaceId + userId + deviceId`，不能靠猜测任务 ID 跨租户访问。

## 模型与电力（当前）

- `GET /api/models` 返回已开放模型的 ID、展示名、类型和默认标记。另含草稿回退模型 `defaultModelId`、主对话与通用任务的平台默认模型 `oneChatModelId`、`oneTaskModelId` 以及账号选择状态 `selection`（`one` 跟随默认、`chosen` 已指定、`unavailable` 原选择不可用）。不可用的默认模型以空字符串表示，不返回供应商配置、Key、系统提示词或采购成本。
- `GET /api/me/work-model` 返回当前空间可选的工作模型（只含公开 ID 与名称）、默认 ID、已选 ID、选择状态与 `revision`。只有已配置的工作默认路由，以及运维在 `ONE_CODEX_GATEWAY_APPROVED_MODEL_IDS` 中按逗号列出的 ONE 模型记录 ID，才可能出现在目录中。增补前须验证 Responses 流、工具调用及用量。普通聊天通道连通不能证明可用于工作形态。
- `PATCH /api/me/work-model` 只接收 `modelId` 和上次读取的 `revision`，用 null 恢复默认。保存时同时核验当前成员资格、空间、路由和计费配置，返回新目录。回执丢失只读回确认。工作形态在新一轮本机执行时生效，既有授权不换模型。选择失效时暂停，不会切换到聊天模型或其他渠道。已核对的本轮模型名称在用量明细 `roundModelNames` 中展示。
- `GET /api/me/model-quality` 返回本用户在当前空间的指南制作偏好 `enabled`、实际可用性 `active`、原因 `reason` 和可选的 `revision`。不返回网关、密钥或型号。仅限有效 Key 会话及空间成员。
- `PATCH /api/me/model-quality` 只接受布尔值 `enabled` 和版本 `revision`。开启时必须与当前可用配置匹配，关闭时不依赖候选可用性。只改变当前用户在当前空间的偏好。丢失回执后用 GET 核对。网页功能只有已发布版本明确声明 `allowGuideModelChoice` 且满足[实测条件](ONE-GOAL-QUALITY-20261217.md)时才可使用。
- `PATCH /api/me/model` 在验证当前用户和空间成员资格后按账号保存。传 `{"modelId":"已开放的对话模型 ID"}` 指定主对话和新建通用任务的模型，传 `{"modelId":null}` 恢复跟随 ONE 默认。返回 `modelId`、`user` 和同一事务中的 `catalogue`，回执丢失时仅重新读取目录核对。已接收的任务、分身与专用功能保留各自模型。
- `GET /api/me/billing`：只返回当前 Workspace 用户的余额、账单、充值订单和用量；
- `POST /api/me/recharge-orders` 已停用并返回 410。个人充值走下文的微信订单接口。
- `/api/admin/models*`：超管维护接口地址、API Key、模型 ID、售价和进价；
- `POST /api/admin/models/:id/sibling` 需要有效的超管 Key。校验原聊天模型与协议，只为同一已审核的通道创建停用的独立配置。密钥在服务端重新加密，原模型的定价、提示词、默认项及自动联网选择保持不变。轮换密钥时需分别更新。
- `POST /api/admin/models/:id/check` 需要有效的超管 Key 和明确确认。仅测试保存后尚未启用的聊天模型，每个模型每分钟最多一次。仅发送固定短句，使用通道额度，不从用户账户扣电力，操作日志只保留必要的状态与用量。
- `/api/admin/operations`：超管读取经营总览、计量账单和非内容审计日志；
- `GET /api/admin/users/:id/usage?period=7d&offset=0&limit=20`：按用户读取分页模型用量（period 支持 all/7d/30d，每页上限 100），以及最近 100 条非内容活动；只允许在场超管 Key；不返回对话标题、正文、附件名称或知识原文；
- `POST /api/admin/users/:id/usage/:usageId/resolve`：超管按上游实际 Token 核对（action=provider_usage），或明确免扣释放预占（action=waive）；绑定精确用户与 Workspace，重复结算不会再次扣款；
- `DELETE /api/admin/users/:id`：拒绝物理删除；请通过 PATCH enabled=false 停用归档。不能停用当前超管或通过开户接口新增/提升超管；
- `GET /api/admin/context-traces`：超管读取自己管理 Workspace 内、由自己发起的最近 100 次成功问答上下文摘要；
- `GET /api/admin/context-traces/:id`：超管按次查看自己的平台提示词、模型提示词、知识召回原文、附件、联网结果、历史对话和当前问题；不允许借超管身份读取其他内测用户的聊天内容，也不包含任何 Provider 或模型密钥；
- `POST /api/admin/users/:id/power`：赠送电力并原子写入账本；
- `POST /api/admin/recharge-orders/:id/approve`：人工确认充值入账；
- `PATCH /api/admin/settings/billing`：配置人民币购买电力的汇率。

账本使用微电力：`1 电力 = 1,000,000 微电力`。每次调用先持久化独立 pending 记录并预占余额，按发起时价格快照和有效的上游 usage 结算，释放剩余预占。失败记录耗时但不扣用户电力。用量缺失/非法时保留 needs_review 与预占，不猜测 Token 收费；该用户暂停后续模型调用，等待超管核对或免扣。进程重启把未决 pending 转为待核对。若真实用量超过预占，零售扣费不超过本次预占，记录 billingCapped 和按配置计算的完整成本。图片模型必须配置 imagePowerPerCall/costImagePowerPerCall，按一次生成一张的固定价格结算，未配置不调用上游。

`/api/admin/operations` 同时返回数据库探测、磁盘可用比例、本地/异地备份成功标记；36 小时未成功为 stale，没有标记为 unverified。页面刷新检查，尚无主动通知。`/api/health` 探测数据库失败时返回 503。

上下文调试按账号限额保存，仅供超管查看自己发起的问答；删除对话时同步清理。停用用户不删除账单、使用记录或用户资料。它不是查看内测用户私人内容的入口。

## 租户验收规则

每条身份、连接和聊天路径必须证明：

- Workspace A 不能读取或使用 Workspace B 的 Key、Session、连接和召回结果；
- 猜测 ID 不泄露资源是否存在；
- 挂失 Key、撤销 Session、断开 Provider 后立即停止对应能力；
- Provider 失败不能跨租户降级；
- 凭据不出现在响应、URL、日志和模型上下文中。
# 2026-10-10：官方功能 skill 导入

`POST /api/admin/official-features/imports/preview`：超管本人 Key 在场保护，multipart/form-data 的单个 `file` 字段，支持 `.md` 和 `.zip`，最大 2MB。仅返回当前请求的名称、用途、执行说明、许可与署名记录、文件列表和检查提示，不写数据库或文件，不自动保存、认定、上架或授予工具权限。

ZIP 必须只含一个 `SKILL.md`；Markdown 参考资料合并到执行说明，LICENSE/NOTICE 文本保存在可编辑的 `skillAttribution` 中，随草稿和认定版本保留，不进入模型的任务指令。说明与参考资料合计上限 12000 字，许可记录上限 30000 字；超限明确拒绝，不截断。最多 100 条目、单文件解压 128KB、合计解压 512KB；路径穿越、符号链接、非 UTF-8、脚本及非文本素材包拒绝导入并说明需适配。当前不支持 RAR、tar.gz、多技能整库 ZIP 或任意脚本执行。

skill 元信息仅提取简单顶层 name/description/license 字符串和折叠/字面多行文本，不从上传内容推导模型、工具、凭证或发布配置。上传者仍须核对作者、来源、商用授权和依赖；导入不构成许可审查或运行验收。该入口不新增用户数据存储路径；已有功能授权、workspace 隔离和版本上架流程保持独立验证。


## 2026-10-10 企业基础准备

新增持 Key 的平台公司接口 /api/admin/companies（开户、状态、成员、Key、功能交付、对公入账）及公司接口 /api/company（本公司成员、权限、Key、资源与费用摘要）。/api/me 和 Key 兑换增加 access。X-ONE-Workspace 为预期身份检查，不授予空间权限。详见企业准备文档。

详细边界见 [企业基础准备](./ENTERPRISE-PREPARATION.md)。

## 个人会员试行（2026-10-11）

- `GET /api/membership/plans`：公开在售套餐、金额（分）、月份及年付折扣，禁止缓存；不包含用户、余额、后台额度或采购价格。
- `GET /api/me/membership`：当前月额度百分比、更新时间、已购后续时间、待激活启动器套餐。使用认证绑定账号及空间，忽略浏览器提供的 userId/workspaceId。
- `POST /api/me/payments/wechat` 使用 `operationId` 幂等下单。购买会员、启动器套餐传 `productId` 和 `version`。个人充值只传 `topUpFen`（1 至 1,000,000 整数分），与套餐互斥。旧 `amountFen`、`power` 仅用于按原操作编号核对历史订单，不会与新单合并。
- 个人 ONE Key 账号从「设置 → 会员与额度 → 充值电力」自愿发起付款。公开目录的 `billingMode` 为 `membership-and-topup`，个人会员接口返回 `topUpCnyPerPower: 7`。企业和访客入口不提供个人充值。
- 服务端按 7 元兑 1 永久电力向下取整至微电力，将分、汇率与电力数量存入订单。微信回调或主动查单通过验签并匹配订单、交易和金额后，才给原账号和空间入账一次。充值计入永久钱包本金，会员月额度仍优先消费。充值不变更会员期限，不重放历史赠送。
- `POST /api/me/membership/activate`，`{orderId}`：仅激活当前账号已付款、已交付、有效绑定 Key 的套餐，重复请求不延长期限。对应 Key 首次兑换登录码亦自动激活。
- `GET /api/admin/membership`：配置、计算后的套餐价格、最近 100 笔套餐订单；不读取个人聊天。
- `PUT /api/admin/membership`：超管发布配置版本；价格为分、额度为微电力、折扣为基点，最多赠送 3 个月。2026-10 试行上线时一次性启用；后续后台保存开关生效，重启不覆盖；已购套餐保留快照。
- `POST /api/admin/membership/key-sales`：记录已核验到账的线下首购。operationId、userId、workspaceId、productId、paymentReference 必填；仅 Key 套餐，同一收款凭据只入账一次，不追加永久钱包余额。
- `POST /api/admin/membership/orders/:id/fulfill`，`{deviceId}`：记录交付。设备必须绑定订单账号及空间，一枚设备只用于一笔首购；不创建物流、不自动发货。

试行目录：普通 99 元/月、950.40 元/年，每月 20 电力；高级 299 元/月、2870.40 元/年，每月 70 电力。年付 20% OFF，12 次按月发放。999/1299 元 Key 套餐分别附赠 3 个月普通/高级会员，激活后开始。补发设备继续独立处理，149 元并非已发布套餐。

旧充值入口已撤下；POST /api/me/recharge-orders 返回410。此前电力作为不限期额外额度保留，先用会员月额度再用旧额外额度。现有个人账号一次性赠送3个月普通会员，有已购会员则接在已购周期之后；不修改已有会员剩余额度或钱包。以后新注册账号不自动参加此次老用户赠送。分身访客通过自己的登录态访问 /api/visitors/membership 及会员付款，共用同一套餐与钱包规则。月额度不累计，按激活日的日历月更新；1 月 31 日对应 2 月末、3 月 31 日。高级会员暂停普通会员剩余时间；恢复时保留原已用额度，不补满。当前 ×0.6 仍通过已有模型定价发布功能配置，本模块不会把已优惠模型价格再次乘 0.6；图片沿用单次价格。企业费用独立。


## 行业工作台（2026-11-04）

所有接口沿用 ONE Key 会话与服务端 Workspace membership 校验，记录和文件均限定当前空间及本人。客户端不能指定他人所有权或模型凭据。

课程工作台沿用 `/api/teaching/courses` 课程管理、课程内活动、`/learn/:slug` 学生入口与提交接口。学生身份接口包含 `participantClass`；学生提交仅使用服务端绑定的本人名字、班级与会话，不允许凭请求指定他人的提交者。

| 教学新增接口 | 用途 |
|---|---|
| `POST /api/teaching/courses/:courseId/activities` | 保存为私有条目；稳定 `clientRequestId` 核对原创建回执，不自动开放 |
| `POST /api/teaching/courses/:courseId/activities/:activityId/open`、`/close` | `confirmed`、课程及活动版本确认后，只改变当前条目入口 |
| `GET /api/teaching/trash` | 当前空间本人课程与活动回收站，不向普通列表返回软删除项 |
| `POST /api/teaching/trash`、`/restore` | `confirmed:true` 及 1–50 个确切记录/版本，全部校验通过后原子软删除或恢复；恢复保持关闭 |
| `GET /api/teaching/courses/:courseId/uploads` | 教师查看自己上传到该课程的文件摘要 |
| `GET /api/teaching/public/:slug/uploads` | 学生凭自己的 Bearer 会话只查看自己上传的摘要 |
| `DELETE /api/teaching/courses/:courseId/uploads/:id` | 教师清理本人未被课程、活动、提交或操作引用的上传 |
| `DELETE /api/teaching/public/:slug/uploads/:id` | 学生清理本人尚未被记录引用的上传 |
| `GET /api/teaching/courses/:courseId/uploads/:id/content` | 教师下载本人该课程原件；学生提交原件沿用已提交作业附件下载接口 |
| `PATCH /api/teaching/courses/:courseId/activities/:activityId/grading` | 只改作业评分项、教师参考与评阅引导，允许在学生入口开放时保存；校验课程/活动版本，不改题目、学生作业要求、分享链接或会话撤销水印 |
| `POST /api/teaching/courses/:courseId/submissions/:submissionId/grading-basis` | 教师明确 `confirmed`、原提交活动版本、当前活动版本和 `expectedGradingRevision` 后，为未发布成绩的作业采用当前评分标准；保留原提交快照 |

新条目分享使用独立 `/learn/:activitySlug`，参与身份只能访问该活动；旧课程分享链接兼容 `?activityId=…` 定位已开放活动，该参数不赋予访问权。取消上传停止本地后续分片与轮询，不自动提交；已提交原件受引用保护。通用 `/api/attachments/:id*` 路径不接受教学附件，需走课程专用路径。

教师试问与试玩沿用受预算及 ONE Key 约束的课程 AI 接口：`kind:answer,preview:true,conversationId`。历史必须属于当前课程、活动、本人及同一教师对话；不伪造学生参与，不纳入学生学情。

| 接口 | 用途 |
|---|---|
| `GET /api/industry/config` | 当前已发布零售计价与能力可用性，不返回供应商成本或凭据 |
| `GET /api/industry/favorites` | 读取本人当前空间收藏的工作台 ID，不返回归属或私人任务数据 |
| `PUT /api/industry/favorites/:workbenchId` | `{favorite:true|false}` 幂等设置收藏，校验现有目录 ID、Workspace membership 与 ONE Key，不调用模型、不计费 |
| `POST /api/industry/usage-sessions` | 明确 `confirmed`、工具、稳定 `requestKey` 与本轮 `budgetMicros`，创建绑定 ONE Key 的 24 小时上限 |
| `GET /api/industry/usage-sessions/:id` | 本轮上限、实际已用与临时预留 |
| `GET /api/industry/operations/:id` | 本人辅助操作原回执与已完成结果；查询不触发模型 |
| `GET /api/industry/receipts/:requestKey?tool=…&path=…` | 精确核对本人的辅助或领域任务回执；处理中、已完成和无法精确确认时不开放另开操作 |
| `POST /api/industry/files/uploads` | 创建私有素材上传，返回 chunk 大小和公开附件摘要 |
| `PUT /api/industry/files/:id/chunks?offset=N` | 原上传偏移校验与分片写入 |
| `POST /api/industry/files/:id/complete` | 完成上传并解析 |
| `GET /api/industry/files/:id` | 读取解析状态 |
| `GET /api/industry/files/:id/content` | 精确所有者鉴权后读取文件，可带 `download=1` |
| `DELETE /api/industry/files/:id` | 删除未被记录引用的本人附件 |

业务流程使用 `/api/commerce/*` 与 `/api/review-replies/*`，保留源工具路径以复用业务界面。所有付费动作携带 `usageSessionId` 和稳定 `requestKey`；服务端冻结材料、规则和任务，固定每个模型步骤的账单编号。原请求重放读取原记录，未知结果不得自动重发。客户端预览、ZIP、规则导出均使用带当前身份的私有 blob 请求。详见 `INDUSTRY-WORKSPACES-20261104.md`。

### ONE 账号展示号与本人设备

已认证的本人资料和超管账号列表可返回 `user.oneNumber`。它是九位数字字符串，显示为 `ONE 203 718 001`。只作为查找与显示信息，所有授权仍核验原用户、成员关系、工作空间及设备。个人设置只在 `access.personalKeySession` 为真时显示设备入口。登录和后续读取均以服务端会话为准，显示开关不授予权限。

`GET /api/me/one-keys` 需要当前个人空间所有者的有效 Key 和在场验证。按会话中的本人 ID 和工作空间同时筛选。返回 `devices`，每项仅含 `id`、`serialNumber`、`status`、`current`、`createdAt` 和可选的 `lastUsedAt`、`revokedAt`。当前设备排首位，挂失的设备保留历史状态。禁止缓存，禁止通过请求参数指定查阅对象。此入口只读，挂失操作仍限现有管理入口。

`POST /api/admin/one-keys` 只接受去掉首尾空白后长度为 1～80 的新序列号。所有账号共用唯一序列号范围，英文字母大小写、全角半角变体以及已挂失的号码均不能绕过重号检查。凭证下载失败时先挂失，再用新序列号签发。

## 项目中的 Codex 对话

- `POST /api/executions/project` 使用已验证的 ONE Key 会话。请求提供 `conversationId`、`expectedProjectId`、`operationId`、`content`、`expectedExecutionId`、`expectedRound`。首轮使用 null 和 0，续接使用原执行编号和当前轮次。可带 `attachmentIds` 和同对话内的 `referenceMessageId`。项目、工作空间、用户、设备、安装实例、目录和执行状态由服务端重新核对。
- 首次接收返回 202，相同请求已接收时返回 200。核对 `accepted`、`acceptedRound`、`task` 和 `events`。已接收仅表示本轮已登记，完成状态和交付物以该轮结果为准。
- 断线后通过 `GET /api/executions/project/:operationId?conversationId=...&projectId=...` 核对当前账号和设备的回执。404 或未知结果不表示可以重做写入。相同操作编号不能替换输入。
- `POST /api/coordinator/messages` 可用 `assistantOnly: true` 限制首页普通文字只读问答。绑定工作、专业功能、本机执行和外部交付分别使用原有的授权路径。
