import { ChatOpenAI } from '@langchain/openai';

try {
    const llm = new ChatOpenAI({
        openAIApiKey: 'test-key',
        apiKey: 'test-key',
        configuration: {
            baseURL: 'https://api.moonshot.cn/v1',
        }
    });
    console.log("LLM config API key:", llm.apiKey ?? llm.openAIApiKey);
} catch (e) {
    console.error("Error init fallback:", e.message);
}
