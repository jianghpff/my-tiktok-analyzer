import { Env } from './index';

// ⬇️ getAccessToken 函数的逻辑被完全重构
export async function getAccessToken(env: Env): Promise<string> {
	console.log('Getting token via Service Binding...'); // 添加日志以确认

	// 使用服务绑定进行内部调用
	// env.TOKEN_PROXY_SERVICE 就像一个内置的 fetch 客户端
	const response = await env.TOKEN_PROXY_SERVICE.fetch('http://proxy/token'); // URL可以任意写，它只认服务本身

	if (!response.ok) {
		// 读取错误详情以供调试
		const errorText = await response.text();
		console.error("Service binding call failed:", response.status, errorText);
		throw new Error('Failed to get Feishu access token from proxy service via binding.');
	}

	const data: { tenant_access_token?: string } = await response.json();
	if (!data.tenant_access_token) {
		throw new Error('Invalid token response from proxy service.');
	}
	
	console.log('Successfully got token via Service Binding.');
	return data.tenant_access_token;
}


// ⬇️ 更新后的函数：找到首条需要处理的记录并立即标记为已发起
export async function findNextRecordToProcess(env: Env): Promise<{ record_id: string; fields: any } | null> {
	const accessToken = await getAccessToken(env);
	const url = `https://open.feishu.cn/open-apis/bitable/v1/apps/${env.FEISHU_APP_TOKEN}/tables/${env.FEISHU_TABLE_ID}/records/search`;

	// 查找条件：三个字段都为空
	const payload = {
		filter: {
			conjunction: 'and',
			conditions: [
				{
					field_name: '是否已经发起分析请求',
					operator: 'isEmpty',
					value: [],
				},
				{
					field_name: 'Gemini达人分析报告',
					operator: 'isEmpty',
					value: [],
				},
				{
					field_name: '审核意见',
					operator: 'isEmpty',
					value: [],
				},
			],
		},
		page_size: 1,
	};

	console.log('Searching for records with empty analysis fields...');

	const response = await fetch(url, {
		method: 'POST',
		headers: {
			'Authorization': `Bearer ${accessToken}`,
			'Content-Type': 'application/json; charset=utf-8',
		},
		body: JSON.stringify(payload),
	});

	if (!response.ok) {
		throw new Error(`Failed to search Feishu records: ${await response.text()}`);
	}

	const result = await response.json();
	console.log('Feishu 搜索返回数据 result:', result);
	if (result.code !== 0) {
		throw new Error(`Feishu API Error searching records: ${JSON.stringify(result)}`);
	}

	if (result.data && result.data.items && result.data.items.length > 0) {
		const record = result.data.items[0];
		console.log(`Found record ${record.record_id} to process`);
		
		// 立即更新该记录的"是否已经发起分析请求"为"是"
		await markRecordAsProcessing(record.record_id, env);
		
		return record;
	} else {
		console.log('No records found that need processing');
		return null;
	}
}

// 新增函数：标记记录为正在处理
export async function markRecordAsProcessing(recordId: string, env: Env): Promise<void> {
	const accessToken = await getAccessToken(env);
	const url = `https://open.feishu.cn/open-apis/bitable/v1/apps/${env.FEISHU_APP_TOKEN}/tables/${env.FEISHU_TABLE_ID}/records/batch_update`;
	
	const payload = {
		records: [
			{
				record_id: recordId,
				fields: {
					"是否已经发起分析请求": "是",
				},
			},
		],
	};

	console.log(`Marking record ${recordId} as processing...`);

	const response = await fetch(url, {
		method: 'POST',
		headers: {
			'Authorization': `Bearer ${accessToken}`,
			'Content-Type': 'application/json; charset=utf-8',
		},
		body: JSON.stringify(payload),
	});

	if (!response.ok) {
		const errorText = await response.text();
		console.error(`Failed to mark record as processing: ${errorText}`);
		throw new Error(`Failed to mark record as processing: ${errorText}`);
	}
	
	const result = await response.json();
	if (result.code !== 0) {
		console.error(`Feishu API Error marking record: ${result.msg}`);
		throw new Error(`Feishu API Error marking record: ${result.msg}`);
	}
	
	console.log(`Successfully marked record ${recordId} as processing`);
}


// 保持不变：上传文件到飞书
export async function uploadFileToFeishu(fileBuffer: ArrayBuffer, fileName: string, env: Env): Promise<string> {
    // ... 此函数代码与上一版完全相同，无需修改 ...
	const accessToken = await getAccessToken(env);
	const url = 'https://open.feishu.cn/open-apis/drive/v1/medias/upload_all';
	
	const formData = new FormData();
	formData.append('file', new Blob([fileBuffer]), fileName);
	formData.append('parent_type', 'bitable_image');
	formData.append('parent_node', env.FEISHU_APP_TOKEN);
	formData.append('size', String(fileBuffer.byteLength));

	const response = await fetch(url, {
		method: 'POST',
		headers: { 'Authorization': `Bearer ${accessToken}` },
		body: formData,
	});

	if (!response.ok) throw new Error(`Failed to upload file to Feishu: ${await response.text()}`);
	const result = await response.json();
	if (result.code !== 0) throw new Error(`Feishu API Error uploading file: ${result.msg}`);
	return result.data.file_token;
}

// 保持不变：更新飞书记录
export async function updateFeishuRecord(recordId: string, opinion: string, reportFileToken: string, env: Env): Promise<void> {
    // ... 此函数代码与上一版完全相同，无需修改 ...
	const accessToken = await getAccessToken(env);
	const url = `https://open.feishu.cn/open-apis/bitable/v1/apps/${env.FEISHU_APP_TOKEN}/tables/${env.FEISHU_TABLE_ID}/records/batch_update`;
	
	const payload = {
		records: [
			{
				record_id: recordId,
				fields: {
					"Gemini达人审核意见": opinion,
					"Gemini达人分析报告": [{ file_token: reportFileToken }],
				},
			},
		],
	};

	const response = await fetch(url, {
		method: 'POST',
		headers: {
			'Authorization': `Bearer ${accessToken}`,
			'Content-Type': 'application/json; charset=utf-8',
		},
		body: JSON.stringify(payload),
	});

	if (!response.ok) throw new Error(`Failed to update Feishu record: ${await response.text()}`);
	const result = await response.json();
	if (result.code !== 0) throw new Error(`Feishu API Error updating record: ${result.msg}`);
}

/**
 * 根据创作者Handle搜索飞书多维表格中的记录
 * @param creatorHandle 创作者Handle（不包含@前缀）
 * @param env 环境变量
 * @returns 找到的记录数组，如果没有找到则返回空数组
 */
export async function searchRecordsByHandle(creatorHandle: string, env: Env): Promise<{ record_id: string; fields: any }[]> {
	const accessToken = await getAccessToken(env);
	const url = `https://open.feishu.cn/open-apis/bitable/v1/apps/${env.FEISHU_APP_TOKEN}/tables/${env.FEISHU_TABLE_ID}/records/search`;

	// 构建搜索条件：查找创作者Handle字段等于指定值的记录
	// 注意：飞书多维表格中的handle值包含@前缀，所以需要添加@前缀进行搜索
	const searchValue = creatorHandle.startsWith('@') ? creatorHandle : `@${creatorHandle}`;
	
	const payload = {
		filter: {
			conjunction: 'and',
			conditions: [
				{
					field_name: '创作者 Handle',
					operator: 'is',
					value: [searchValue]
				}
			]
		},
		page_size: 100 // 设置较大的页面大小以获取所有记录
	};

	console.log(`Searching for records with creator handle: ${creatorHandle}`);
	console.log('Search payload:', JSON.stringify(payload, null, 2));

	const response = await fetch(url, {
		method: 'POST',
		headers: {
			'Authorization': `Bearer ${accessToken}`,
			'Content-Type': 'application/json; charset=utf-8',
		},
		body: JSON.stringify(payload),
	});

	if (!response.ok) {
		const errorText = await response.text();
		console.error('Search response error:', errorText);
		throw new Error(`Failed to search Feishu records: ${errorText}`);
	}

	const result = await response.json();
	console.log('Search result:', JSON.stringify(result, null, 2));
	
	if (result.code !== 0) {
		console.error('Feishu API search error:', result);
		throw new Error(`Feishu API error searching records: ${result.msg}`);
	}

	if (result.data && result.data.items && result.data.items.length > 0) {
		console.log(`Found ${result.data.items.length} records for creator handle: ${creatorHandle}`);
		return result.data.items;
	} else {
		console.log(`No records found for creator handle: ${creatorHandle}`);
		return [];
	}
}