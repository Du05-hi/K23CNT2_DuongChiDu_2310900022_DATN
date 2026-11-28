import { Request, Response, NextFunction } from 'express';
import { getCurrentAiMeta, runWithAiMetaTracking } from '../services/geminiService';

/**
 * Middleware tự động theo dõi nguồn AI (gemini | fallback) trong request
 * và gắn trường `meta: { source, model? }` vào phản hồi JSON thành công.
 */
export const attachAiMeta = (_req: Request, res: Response, next: NextFunction): void => {
  void runWithAiMetaTracking(
    () =>
      new Promise<void>((resolve) => {
        const originalJson = res.json.bind(res);
        res.json = ((body: unknown) => {
          if (
            body &&
            typeof body === 'object' &&
            !Array.isArray(body) &&
            (body as Record<string, unknown>).success === true &&
            !(body as Record<string, unknown>).meta
          ) {
            (body as Record<string, unknown>).meta = getCurrentAiMeta();
          }
          return originalJson(body);
        }) as Response['json'];

        res.once('finish', resolve);
        res.once('close', resolve);
        next();
      })
  );
};
