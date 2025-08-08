import { marked } from 'marked';
import satori from 'satori';
import { html } from 'satori-html';
// ⬇️ 引入 WASM 版本的 Resvg 和初始化函数
import { initWasm, Resvg } from '@resvg/resvg-wasm';

// ⬇️ 直接从包中导入 WASM 二进制文件
// @ts-ignore - 告诉 TypeScript 我们可以这样导入 .wasm 文件
import resvgWasm from '@resvg/resvg-wasm/index_bg.wasm';

// ⬇️ 创建一个全局的初始化Promise，确保只执行一次
let wasmInitialized: Promise<any>;
function initializeWasm() {
  if (!wasmInitialized) {
    wasmInitialized = initWasm(resvgWasm);
  }
  return wasmInitialized;
}


/**
 * 将 Markdown 报告渲染为 PNG 图片 Buffer
 */
export async function generateReportImage(markdownContent: string, creatorName: string): Promise<ArrayBuffer> {
	// 确保 WASM 已被初始化
	await initializeWasm();

	// 将 Markdown 转换为 HTML
	const contentHtml = marked.parse(markdownContent);
    
    // 加载字体文件 (中文渲染必须)
    // 使用兼容的字体文件
    const fontData = await fetch('https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-sc@5.0.0/files/noto-sans-sc-chinese-simplified-400-normal.woff').then(res => res.arrayBuffer());

	// 定义图片模板 (类似HTML和CSS)
	const template = html(`
    <div style="display: flex; flex-direction: column; width: 800px; padding: 40px; background-color: #f9f9f9; border: 1px solid #ddd; font-family: 'Noto Sans SC';">
      <div style="display: flex; flex-direction: column; background-color: white; padding: 20px 40px; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.08);">
        <h1 style="font-size: 28px; text-align: center; margin-bottom: 20px; color: #1a1a1a;">合作评估报告: ${creatorName}</h1>
        ${contentHtml}
      </div>
    </div>
  `);

	// 步骤 1: 使用 Satori 将 HTML 模板转换为 SVG
	const svg = await satori(template, {
		width: 800,
		fonts: [
			{
				name: 'Noto Sans SC',
				data: fontData,
				weight: 400,
				style: 'normal',
			},
		],
	});

	// 步骤 2: 使用 Resvg 将 SVG 转换为 PNG
	const resvg = new Resvg(svg);
	const pngData = resvg.render();
	return pngData.asPng();
}