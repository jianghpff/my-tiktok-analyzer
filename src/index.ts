import { findNextRecordToProcess, getAccessToken, searchRecordsByHandle, markRecordAsProcessing } from './feishu';

/**
 * 创建带有CORS头的响应
 */
function createCorsResponse(data: any, status: number = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			'Content-Type': 'application/json',
			'Access-Control-Allow-Origin': '*',
			'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
			'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
		},
	});
}

/**
 * 提取飞书表格字段值的辅助函数
 */
function extractFeishuFieldValue(fieldData: any): string {
	if (!fieldData) return '';
	
	// 如果是数组格式（如 [{"text":"value","type":"text"}]）
	if (Array.isArray(fieldData) && fieldData.length > 0) {
		return fieldData[0].text || fieldData[0].name || '';
	}
	
	// 如果是对象格式
	if (typeof fieldData === 'object' && fieldData !== null) {
		return fieldData.text || fieldData.name || '';
	}
	
	// 如果是字符串
	if (typeof fieldData === 'string') {
		return fieldData;
	}
	
	return '';
}

/**
 * 定义环境变量和绑定的类型
 */
export interface Env {
	FEISHU_APP_TOKEN: string;
	FEISHU_TABLE_ID: string;
	TOKEN_PROXY_SERVICE: Fetcher;
	ANALYSIS_QUEUE: Queue;
	VERCEL_CONSUMER_URL: string;
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		// 处理CORS预检请求
		if (request.method === 'OPTIONS') {
			return new Response(null, {
				status: 200,
				headers: {
					'Access-Control-Allow-Origin': '*',
					'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
					'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
					'Access-Control-Max-Age': '86400',
				},
			});
		}

		// 只允许POST请求
		if (request.method !== 'POST') {
			return createCorsResponse({ error: 'Expected POST request' }, 405);
		}

		try {
			// 解析请求体，检查是否携带了创作者handle参数
			let requestBody: any = {};
			try {
				const requestText = await request.text();
				if (requestText) {
					requestBody = JSON.parse(requestText);
				}
			} catch (parseError) {
				console.log('No valid JSON body in request, proceeding with default logic');
			}

			let recordData: { record_id: string; fields: any } | null = null;
			let feishuRecordId: string;
			let commercialData: any;

			// 检查是否携带了创作者handle参数
			if (requestBody.creatorHandle) {
				console.log(`Step 1: Processing request with specified creator handle: ${requestBody.creatorHandle}`);
				
				// 根据handle搜索记录
				const foundRecords = await searchRecordsByHandle(requestBody.creatorHandle, env);
				
				if (foundRecords.length === 0) {
					console.log(`No records found for creator handle: ${requestBody.creatorHandle}`);
					return createCorsResponse({ 
						success: false, 
						message: `请先新增此达人"${requestBody.creatorHandle}"至多维表格` 
					}, 404);
				}

				// 若有多行，则随机取一行
				const randomIndex = Math.floor(Math.random() * foundRecords.length);
				recordData = foundRecords[randomIndex];
				
				console.log(`Selected record ${recordData.record_id} from ${foundRecords.length} found records`);
				
				// 检查是否需要发起分析请求
				const geminiReport = extractFeishuFieldValue(recordData.fields['Gemini达人分析报告']);
				const reviewOpinion = extractFeishuFieldValue(recordData.fields['审核意见']);
				
				console.log(`检查分析状态 - Gemini达人分析报告: "${geminiReport}", 审核意见: "${reviewOpinion}"`);
				
				// 只有当两个字段都为空时才发起分析请求
				if (geminiReport || reviewOpinion) {
					console.log(`记录 ${recordData.record_id} 已经完成分析，跳过处理`);
					return createCorsResponse({ 
						success: true, 
						message: `记录 ${recordData.record_id} 已经完成分析，无需重复处理`,
						recordId: recordData.record_id,
						status: 'already_processed'
					});
				}
				
				console.log(`记录 ${recordData.record_id} 符合分析条件，开始处理`);
				
				// 立即标记该记录为"已发起分析请求"
				await markRecordAsProcessing(recordData.record_id, env);
				
				feishuRecordId = recordData.record_id;
				commercialData = recordData.fields;
			} else {
				// 原有的逻辑：查找下一条需要处理的记录
				console.log('Step 1: Finding next record to process...');
				recordData = await findNextRecordToProcess(env);

				// 如果找不到需要处理的记录，则直接返回成功信息
				if (!recordData) {
					console.log('No records to process. All tasks are done.');
					return new Response(JSON.stringify({ success: true, message: 'No pending records found to process.' }), {
						headers: { 'Content-Type': 'application/json' },
					});
				}

				feishuRecordId = recordData.record_id;
				commercialData = recordData.fields;
			}

			// === 打印商业数据详情 ===
			console.log('\n=== 飞书记录商业数据详情 ===');
			console.log(`记录ID: ${feishuRecordId}`);
			console.log('\n=== 完整字段数据 ===');
			Object.entries(commercialData).forEach(([key, value]) => {
				console.log(`${key}: ${JSON.stringify(value)}`);
			});
			
			console.log('\n=== 关键商业数据 ===');
			// 创作者信息
			console.log(`创作者Handle: ${JSON.stringify(commercialData['创作者 Handle'])}`);
			console.log(`创作者名称: ${JSON.stringify(commercialData['创作者名称'])}`);
			
			// 数据指标
			console.log(`粉丝数: ${JSON.stringify(commercialData['粉丝数'])}`);
			console.log(`预计发布率: ${JSON.stringify(commercialData['预计发布率'])}`);
			console.log(`销售额: ${JSON.stringify(commercialData['销售额'])}`);
			console.log(`视频平均观看量: ${JSON.stringify(commercialData['视频平均观看量'])}`);
			
			// 产品信息
			console.log(`产品图片: ${JSON.stringify(commercialData['产品图片'])}`);
			console.log(`产品名称: ${JSON.stringify(commercialData['产品名称'])}`);
			console.log(`产品ID: ${JSON.stringify(commercialData['产品ID'])}`);
			console.log(`SKU: ${JSON.stringify(commercialData['SKU'])}`);
			
			// 商业指标
			console.log(`佣金: ${JSON.stringify(commercialData['佣金'])}`);
			console.log(`剩余天数: ${JSON.stringify(commercialData['剩余天数'])}`);
			console.log(`剩余样品数: ${JSON.stringify(commercialData['剩余样品数'])}`);
			
			// 处理状态
			console.log(`是否已经发起分析请求: ${JSON.stringify(commercialData['是否已经发起分析请求'])}`);
			console.log(`审核意见: ${JSON.stringify(commercialData['审核意见'])}`);
			console.log('=== 商业数据打印完成 ===\n');

			// --- 使用辅助函数解析"创作者 Handle" ---
			const rawCreatorHandle = extractFeishuFieldValue(commercialData['创作者 Handle']);

			// 如果解析后仍然没有 Handle，则报错停止
			if (!rawCreatorHandle) {
				throw new Error(`Record ${feishuRecordId} is missing a valid "创作者 Handle" or the format is incorrect. Data received: ${JSON.stringify(commercialData['创作者 Handle'])}`);
			}
    
			// --- 清洗 Handle 数据 ---
			// 1. 去除前后可能存在的空格
			let creatorHandle = rawCreatorHandle.trim(); 
			
			// 2. 如果以 @ 开头，则去掉它
			if (creatorHandle.startsWith('@')) {
				console.log(`Original handle "${rawCreatorHandle}" contains '@', stripping it.`);
				creatorHandle = creatorHandle.substring(1);
			}

			// 处理商业数据，提取字段值
			const processedCommercialData = {
				'创作者 Handle': extractFeishuFieldValue(commercialData['创作者 Handle']),
				'创作者名称': extractFeishuFieldValue(commercialData['创作者名称']),
				'粉丝数': extractFeishuFieldValue(commercialData['粉丝数']),
				'预计发布率': extractFeishuFieldValue(commercialData['预计发布率']),
				'销售额': extractFeishuFieldValue(commercialData['销售额']),
				'视频平均观看量': extractFeishuFieldValue(commercialData['视频平均观看量']),
				'产品图片': extractFeishuFieldValue(commercialData['产品图片']),
				'产品名称': extractFeishuFieldValue(commercialData['产品名称']),
				'产品ID': extractFeishuFieldValue(commercialData['产品ID']),
				'SKU': extractFeishuFieldValue(commercialData['SKU']),
				'佣金': extractFeishuFieldValue(commercialData['佣金']),
				'剩余天数': extractFeishuFieldValue(commercialData['剩余天数']),
				'剩余样品数': extractFeishuFieldValue(commercialData['剩余样品数']),
				'是否已经发起分析请求': extractFeishuFieldValue(commercialData['是否已经发起分析请求']),
				'审核意见': extractFeishuFieldValue(commercialData['审核意见'])
			};

			// 使用清洗后的 Handle 继续后续流程
			console.log(`Processing record ${feishuRecordId} for cleaned creator handle: ${creatorHandle}...`);

			// 步骤 2: 获取飞书 accessToken
			console.log('Step 2: Getting Feishu access token...');
			const accessToken = await getAccessToken(env);
			console.log('Access token obtained successfully');

			// 步骤 3: 将任务发送到队列
			console.log('Step 3: Preparing task payload...');
			const taskPayload = {
				feishuRecordId,
				commercialData: processedCommercialData,
				creatorHandle,
				accessToken, // 传递已经获取的 accessToken
				env: {
					FEISHU_APP_TOKEN: env.FEISHU_APP_TOKEN,
					FEISHU_TABLE_ID: env.FEISHU_TABLE_ID,
				},
			};

			console.log(`Sending task for record ${feishuRecordId} to ANALYSIS_QUEUE.`);
			ctx.waitUntil(env.ANALYSIS_QUEUE.send(taskPayload, { contentType: 'json' }));

			console.log(`Task for record ${feishuRecordId} has been successfully queued.`);
			return createCorsResponse({
				success: true,
				message: `Analysis request for record ${feishuRecordId} has been successfully queued.`,
				recordId: feishuRecordId,
			});

		} catch (error: any) {
			console.error('An error occurred:', error.stack);
			return createCorsResponse({ success: false, error: error.message }, 500);
		}
	},

	async queue(batch: MessageBatch<any>, env: Env, ctx: ExecutionContext): Promise<void> {
		// 作为队列消费者：遍历批次，以受控速率调用 Vercel 的 queue-consumer
		for (const message of batch.messages) {
			try {
				const payload = message.body;
				console.log(`Consuming message id: ${message.id}, attempt: ${message.attempts}`);
				
				// 转发到 Vercel
				const resp = await fetch(env.VERCEL_CONSUMER_URL, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ messages: [{ id: message.id, body: payload, timestamp: message.timestamp }] })
				});

				console.log(`Forwarded message ${message.id} to Vercel. Status: ${resp.status}`);

				if (!resp.ok) {
					// 如果 Vercel 返回错误（如超时），只记录错误，不抛出异常，防止队列重试
					const errorText = await resp.text();
					console.error(`Vercel consumer failed for message ${message.id}. Status: ${resp.status} ${resp.statusText}. Response: ${errorText}`);
				}
			} catch (e: any) {
				// 捕获 fetch 本身的网络错误
				console.error(`Failed to forward message ${message.id} to Vercel due to a network error:`, e.stack);
			} finally {
				// 无论上游处理成功还是失败，都将消息确认，以打破重试循环
				console.log(`Acking message ${message.id} to prevent it from being redelivered.`);
				message.ack();
			}
		}
	}
};