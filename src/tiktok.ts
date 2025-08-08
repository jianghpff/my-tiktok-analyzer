import { Env } from './index'; // 引入 Env 类型定义

export interface Video {
	aweme_id: string;
	desc: string;
	create_time?: number;
	author: {
		unique_id: string;
		nickname?: string;
		signature?: string;
		follower_count?: number;
	};
	statistics: {
		play_count: number;    // 播放数 (▶️)
		digg_count: number;    // 点赞数 (❤️)
		comment_count: number; // 评论数 (💬)
		share_count: number;   // 分享数 (🔗)
		collect_count: number; // 收藏数 (⭐️)
	};
	video: {
		play_addr: {
			url_list: string[];
		};
		download_addr?: {
			url_list: string[];
		};
		cover?: {
			url_list: string[];
		};
		dynamic_cover?: {
			url_list: string[];
		};
		height?: number;
		width?: number;
		duration?: number;
	};
	music?: {
		play_url?: {
			url_list: string[];
		};
		title?: string;
		author?: string;
	};
	cha_list?: Array<{
		cha_name: string;
		desc?: string;
	}>;
	text_extra?: Array<{
		text: string;
		type: number;
	}>;
	risk_infos?: Array<{
		text: string;
	}>;
	status?: {
		is_private?: boolean;
		is_delete?: boolean;
		allow_comment?: boolean;
	};
}

/**
 * 通过服务绑定获取指定创作者的近期视频数据（最多100条）
 */
export async function getTiktokData(uniqueId: string, env: Env): Promise<{ allVideos: Video[], topVideos: Video[] }> {
    const MAX_VIDEOS = 100; // 最大获取视频数量
    const BATCH_SIZE = 50; // 每次请求的视频数量
    let allVideos: Video[] = [];
    let hasMore = true;
    let maxCursor: string | null = null;
    let requestCount = 0;
    const MAX_REQUESTS = 10; // 最大请求次数，防止无限循环

    console.log(`开始获取用户 ${uniqueId} 的视频数据，目标最大数量: ${MAX_VIDEOS} 条`);

    while (hasMore && allVideos.length < MAX_VIDEOS && requestCount < MAX_REQUESTS) {
        requestCount++;
        console.log(`第 ${requestCount} 次请求，当前已获取 ${allVideos.length} 条视频`);

        // 构建请求URL
        const url = new URL(`https://tiktok-service/`); // 使用服务绑定时，域名可以是任意值
        url.searchParams.set('unique_id', uniqueId);
        url.searchParams.set('count', BATCH_SIZE.toString());

        // 如果有max_cursor，则添加到请求参数中
        if (maxCursor) {
            url.searchParams.set('max_cursor', maxCursor);
            console.log(`使用分页参数 max_cursor: ${maxCursor}`);
        }

        console.log(`正在调用TikTok数据服务，URL: ${url.toString()}`);

        try {
            // 使用服务绑定进行内部调用
            const response = await env.TIKTOK_DATA_SERVICE.fetch(url);

            console.log(`TikTok服务响应状态: ${response.status} ${response.statusText}`);

            if (!response.ok) {
                // 返回 404 是特殊情况，意味着用户不存在，这不应该是一个程序错误
                if (response.status === 404) {
                    console.warn(`TikTok proxy returned 404 for user: ${uniqueId}. User likely does not exist.`);
                    break; // 跳出循环，返回已获取的数据
                }

                // 获取错误详情
                const errorText = await response.text();
                console.error(`TikTok服务调用失败，状态码: ${response.status}, 错误信息: ${errorText}`);
                throw new Error(`Failed to fetch TikTok data for ${uniqueId} via binding. Status: ${response.status}, Response: ${errorText}`);
            }

            const responseText = await response.text();
            console.log(`TikTok服务响应数据: ${responseText.substring(0, 200)}...`);

            let data: any;
            try {
                data = JSON.parse(responseText);
            } catch (parseError) {
                console.error(`JSON解析失败:`, parseError);
                console.error(`原始响应数据:`, responseText);
                throw new Error(`Failed to parse TikTok service response: ${parseError instanceof Error ? parseError.message : 'Unknown error'}`);
            }

            console.log(`解析后的数据结构:`, Object.keys(data));

            // 根据你的服务实现，数据应该在 data 字段中
            if (data.data && Array.isArray(data.data.aweme_list)) {
                data = data.data;
                console.log(`使用嵌套的data字段，aweme_list长度: ${data.aweme_list.length}`);
            }

            if (!data.aweme_list || !Array.isArray(data.aweme_list) || data.aweme_list.length === 0) {
                console.log(`本次请求没有找到有效的视频数据，停止获取`);
                break;
            }

            // 将本次获取的视频添加到总列表中
            allVideos = allVideos.concat(data.aweme_list);
            console.log(`本次获取 ${data.aweme_list.length} 条视频，累计 ${allVideos.length} 条`);

            // 检查是否还有更多数据
            hasMore = data.has_more === 1;
            maxCursor = data.max_cursor || null;

            console.log(`分页信息 - has_more: ${data.has_more}, max_cursor: ${maxCursor}`);

            // 如果已经达到最大数量，停止获取
            if (allVideos.length >= MAX_VIDEOS) {
                console.log(`已达到最大视频数量 ${MAX_VIDEOS}，停止获取`);
                break;
            }

            // 如果没有更多数据，停止获取
            if (!hasMore) {
                console.log(`没有更多数据，停止获取`);
                break;
            }

            // 添加短暂延迟，避免请求过于频繁
            await new Promise(resolve => setTimeout(resolve, 100));

        } catch (error) {
            console.error(`第 ${requestCount} 次请求失败:`, error);
            // 如果请求失败，使用已获取的数据继续
            break;
        }
    }

    console.log(`总共获取到 ${allVideos.length} 条视频数据`);

    if (allVideos.length === 0) {
        console.log(`没有找到有效的视频数据，返回空结果`);
        return { allVideos: [], topVideos: [] };
    }

    // 按播放量排序，获取播放量最高的3条视频
    const sortedVideos = allVideos
        .sort((a: Video, b: Video) => (b.statistics.play_count || 0) - (a.statistics.play_count || 0));

    const topVideos = sortedVideos.slice(0, 3);

    console.log(`获取到 ${allVideos.length} 条视频，按播放量排序后返回前3条最高播放量视频用于视频分析`);

    // 打印视频统计数据
    console.log(`=== ${allVideos.length}个视频统计数据 ===`);
    allVideos.forEach((video: Video, index: number) => {
        console.log(`视频 ${index + 1}:`);
        console.log(`  - 视频ID: ${video.aweme_id}`);
        console.log(`  - 描述: ${video.desc.substring(0, 50)}...`);
        console.log(`  - 播放数 (▶️): ${video.statistics.play_count}`);
        console.log(`  - 点赞数 (❤️): ${video.statistics.digg_count}`);
        console.log(`  - 评论数 (💬): ${video.statistics.comment_count}`);
        console.log(`  - 分享数 (🔗): ${video.statistics.share_count}`);
        console.log(`  - 收藏数 (⭐️): ${video.statistics.collect_count}`);
        console.log(`  - 综合互动率: ${((video.statistics.digg_count + video.statistics.comment_count + video.statistics.share_count + video.statistics.collect_count) / video.statistics.play_count * 100).toFixed(2)}%`);
        if (index < 10 || index >= allVideos.length - 10) {
            console.log('---');
        } else if (index === 10) {
            console.log('... (省略中间数据) ...');
        }
    });

    // 打印统计摘要
    const totalPlayCount = allVideos.reduce((sum: number, video: Video) => sum + (video.statistics.play_count || 0), 0);
    const totalDiggCount = allVideos.reduce((sum: number, video: Video) => sum + (video.statistics.digg_count || 0), 0);
    const totalCommentCount = allVideos.reduce((sum: number, video: Video) => sum + (video.statistics.comment_count || 0), 0);
    const totalShareCount = allVideos.reduce((sum: number, video: Video) => sum + (video.statistics.share_count || 0), 0);
    const totalCollectCount = allVideos.reduce((sum: number, video: Video) => sum + (video.statistics.collect_count || 0), 0);

    console.log('=== 统计摘要 ===');
    console.log(`总视频数: ${allVideos.length}`);
    console.log(`总播放数: ${totalPlayCount.toLocaleString()}`);
    console.log(`总点赞数: ${totalDiggCount.toLocaleString()}`);
    console.log(`总评论数: ${totalCommentCount.toLocaleString()}`);
    console.log(`总分享数: ${totalShareCount.toLocaleString()}`);
    console.log(`总收藏数: ${totalCollectCount.toLocaleString()}`);
    console.log(`平均播放数: ${Math.round(totalPlayCount / allVideos.length).toLocaleString()}`);
    console.log(`平均互动率: ${((totalDiggCount + totalCommentCount + totalShareCount + totalCollectCount) / totalPlayCount * 100).toFixed(2)}%`);
    console.log(`请求次数: ${requestCount}`);
    console.log('================');

    return { allVideos, topVideos };
}