import { ChatOpenAI } from '@langchain/openai';

async function main() {
    try {
        const llm = new ChatOpenAI({
            apiKey: process.env.NEXT_PUBLIC_KIMI_API_KEY,
            openAIApiKey: process.env.NEXT_PUBLIC_KIMI_API_KEY,
            modelName: 'moonshot-v1-8k',
            temperature: 0.2,
            configuration: {
                baseURL: 'https://api.moonshot.cn/v1',
            }
        });
        console.log("LLM instance created.");
        const res = await llm.invoke("Hello, who are you? Reply in one sentence.");
        console.log("Response:", res.content);
    } catch (e) {
        console.error("Error:", e);
    }
}

main();
