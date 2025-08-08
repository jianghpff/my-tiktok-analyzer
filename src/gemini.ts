import { Env } from './index';
import { Video } from './tiktok';

const VERCEL_PROXY_URL = 'https://multi-gemini-proxy-8hbqk65r8-jianghpffs-projects.vercel.app/api';

export async function getAiAnalysis(
	commercialData: any,
	tiktokVideos: Video[],
	env: Env
): Promise<{ reportMarkdown: string; reviewOpinion: string }> {

    if (!tiktokVideos || tiktokVideos.length === 0) {
        return {
            reportMarkdown: "### 分析报告\n* 未找到该创作者的公开视频，无法进行分析。",
            reviewOpinion: "未找到公开视频，建议观望。"
        }
    }

	// --- 1. “终极版” Prompt：专为多视频、多维度分析和双任务输出设计 ---
	const prompt = `
    你是一位顶级的短视频与品牌合作策略总监。你的任务是基于以下三类关于一位TikTok创作者的信息，完成两项任务：
    1.  **商业合作数据**：来自品牌方的表格，包含粉丝数、历史销售额等。
    2.  **近期10个视频的元数据**：包含每个视频的描述、播放、点赞、评论等统计数据。
    3.  **这10个视频的实际文件**：我已将视频文件作为输入提供给你，你可以直接“观看”并分析其内容。

    请你整合所有信息，完成以下两个任务，并在两个任务的输出之间，使用 \`---SEPARATOR---\` 作为唯一的分隔符。

    ---
    ### 商业与元数据
    - **创作者:** ${commercialData['创作者名称'] || 'N/A'} (@${commercialData['创作者 Handle'] || 'N/A'})
    - **粉丝数:** ${commercialData['粉丝数'] || 'N/A'}
    - **合作产品:** ${commercialData['产品名称'] || 'N/A'}
    - **近30天销售额:** ¥${commercialData['销售额'] || 'N/A'}
    - **近期10个视频的元数据:** ${JSON.stringify(tiktokVideos.map(v => v.statistics), null, 2)}
    ---

    ### 任务一：生成详细评估报告 (Markdown)
    请按以下结构生成一份深度分析报告:

    ## 创作者合作价值综合评估报告
    ### 一、创作者风格与定位
    * **整体形象定位:** (请直接分析视频中创作者的语言风格、情绪表达、视觉形象和出镜状态) 总结其整体人设（例如：专业导师、搞笑朋友、生活分享家）。
    * **核心内容类型:** (请结合视频内容和元数据) 明确其内容垂类（美妆、美食、剧情、知识科普等），并判断其内容是偏向娱乐性、实用性还是情感共鸣。
    * **目标受众画像:** 根据其内容和风格，描绘其核心粉丝群体的特征。

    ### 二、近期内容深度分析
    * **爆款视频剖析:** 从这10个视频中，识别出表现最出色的1-3个“爆款”视频。**请直接分析视频文件的视觉元素、剪辑节奏、声音设计和叙事钩子**，深入解释它们成功的核心原因。
    * **内容趋势与优化点:** 总结这10个视频中是否存在内容系列化或固定的创意模式。**从视频本身出发**，指出其内容制作上的优点和可以改进的明显短板（例如：光线、收音、字幕美观度等）。

    ### 三、观众互动与商业价值
    * **观众互动评估:** 根据互动统计数据，计算并评估其内容的整体观众反响。请计算平均互动率（计算公式: (总点赞 + 总评论) / 总播放量）。
    * **商业转化潜力:** 结合创作者的风格、内容与观众反馈，评估其与“${commercialData['产品名称']}”这款产品的契合度。分析其带货或推广的潜在说服力有多强。

    ### 四、最终合作建议
    * **合作评级:** (给出明确评级：强烈推荐 / 值得考虑 / 建议观望 / 不推荐)
    * **合作策略建议:** - 如果推荐合作，应该采用哪种最能发挥其优势的内容形式？(例如：基于视频风格，建议原生Vlog植入、效果对比实测、或创意短剧等)
        - 合作中需要注意的关键点是什么？
    
    ---SEPARATOR---

    ### 任务二：生成精简审核意见 (50字以内)
    请在这里输出一句话审核意见。
    `;

    // 1. 提取所有视频的下载链接
    const videoUrls = tiktokVideos.map(video => 
        video.video.play_addr.url_list[0].replace('playwm', 'play')
    );
    
    console.log(`✅ **【日志】已收集 ${videoUrls.length} 个视频链接，准备发送给 Vercel 总指挥...**`);

    // 2. 构建一个极小的 JSON 请求体，只包含指令和链接
    const requestBody = {
        prompt: prompt,
        videoUrls: videoUrls // 发送链接数组，而不是文件数据
    };

    // 3. 发送轻量级的 JSON 请求
    const response = await fetch(VERCEL_PROXY_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`从您的 Vercel Gemini 服务收到错误: ${errorText}`);
    }

    const result = await response.json();
    
    // @ts-ignore
    const responseText = result.text || result.response;
    if (!responseText) {
        throw new Error(`无法从 Vercel 服务解析出有效的文本响应。完整响应: ${JSON.stringify(result)}`);
    }

    // 4. 分割逻辑保持不变
    const parts = responseText.split('---SEPARATOR---');
	if (parts.length < 2) {
		throw new Error(`AI 响应中不包含分隔符 ---SEPARATOR---。响应内容: ${responseText}`);
	}

	const reportMarkdown = parts[0].trim();
	const reviewOpinion = parts[1].replace('### 任务二：生成精简审核意见 (50字以内)', '').trim();

	return { reportMarkdown, reviewOpinion };
}