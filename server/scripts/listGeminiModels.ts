import dns from 'dns';
import dotenv from 'dotenv';
import path from 'path';

dns.setDefaultResultOrder('ipv4first');
dotenv.config({ path: path.resolve(__dirname, '../.env') });

interface GeminiModelInfo {
  name?: string;
  supportedGenerationMethods?: string[];
}

interface ListModelsResponse {
  models?: GeminiModelInfo[];
  nextPageToken?: string;
  error?: { code?: number; message?: string; status?: string };
}

async function listGeminiModels(): Promise<void> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey.includes('your_gemini_api_key')) {
    console.error('Lỗi: GEMINI_API_KEY chưa được cấu hình hoặc đang là giá trị mẫu trong server/.env.');
    process.exit(1);
  }

  const allModels: string[] = [];
  let pageToken: string | undefined;

  try {
    do {
      const url = new URL('https://generativelanguage.googleapis.com/v1beta/models');
      url.searchParams.set('pageSize', '100');
      if (pageToken) {
        url.searchParams.set('pageToken', pageToken);
      }

      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'x-goog-api-key': apiKey,
        },
      });

      const data = (await response.json().catch(() => ({}))) as ListModelsResponse;
      if (!response.ok) {
        const msg = data?.error?.message || response.statusText || 'Lỗi không xác định';
        console.error(`Lỗi gọi ListModels (${response.status}): ${msg}`);
        process.exit(1);
      }

      for (const m of data.models || []) {
        const methods = m.supportedGenerationMethods || [];
        if (methods.includes('generateContent') && m.name) {
          allModels.push(m.name.replace(/^models\//, ''));
        }
      }
      pageToken = data.nextPageToken;
    } while (pageToken);
  } catch (err: any) {
    const msg = err?.message || String(err);
    console.error(`Lỗi kết nối tới Google Generative AI API: ${msg}`);
    process.exit(1);
  }

  if (allModels.length === 0) {
    console.log('Không tìm thấy model nào hỗ trợ generateContent.');
    return;
  }

  for (const name of allModels) {
    console.log(name);
  }
}

listGeminiModels();
