export * from './providers';
export * from './config';
export * from './workflow-compiler';

// 默认单例
import { LLMService } from './providers';
export const llm = new LLMService();