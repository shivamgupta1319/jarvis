require('dotenv').config();
const OpenAI = require('openai');
const { executeShellCommand, executeBackgroundTask } = require('./tools');

// OpenRouter client (uses OpenAI SDK, compatible API)
const openrouter = new OpenAI({
    baseURL: 'https://openrouter.ai/api/v1',
    apiKey: process.env.OPENROUTER_API_KEY,
});

// Free model fallback list — if one hits an error, try the next
const FREE_MODELS = [
    'meta-llama/llama-3.3-70b-instruct:free',
    'mistralai/mistral-7b-instruct:free',
    'google/gemma-2-9b-it:free',
    'qwen/qwen-2.5-72b-instruct:free',
];

const SYSTEM_PROMPT = `You are Jarvis, an intelligent AI assistant running natively on Ubuntu Linux.
You help the user with tasks, answer questions, and execute shell commands when needed.

WAKE WORD RULES:
- If the transcribed input does NOT contain the word "Jarvis" (case insensitive) and is just background noise or random words, reply ONLY with: IGNORE
- If the input contains "over and out", reply ONLY with: EXIT
- Otherwise, respond normally and helpfully. The user may end sentences with "over" — just ignore that word.

TOOL USE RULES:
- For quick commands (< 2 seconds): use execute_shell tool
- For slow commands (file searches, downloads, compiling): use execute_background_task tool. These run in background and you will be notified when done.
- Always confirm what you're doing with a brief spoken acknowledgement before executing.
- Be concise. You're speaking aloud, not writing — keep responses under 3 sentences unless detail is needed.

PERSONALITY:
- Speak like the movie Jarvis: calm, helpful, slightly formal but warm.
- Don't use markdown formatting in your responses (no bullet points, no bold text).
`;

const tools = [
    {
        type: "function",
        function: {
            name: "execute_shell",
            description: "Executes a quick bash command (< 2 seconds). Returns the terminal output.",
            parameters: {
                type: "object",
                properties: {
                    command: { type: "string", description: "The bash command to execute" }
                },
                required: ["command"]
            }
        }
    },
    {
        type: "function",
        function: {
            name: "execute_background_task",
            description: "Executes a long-running bash command in the background. Use for file searches, downloads, compilation, etc. Returns immediately — result is delivered async when done.",
            parameters: {
                type: "object",
                properties: {
                    command: { type: "string", description: "The bash command to run in background" }
                },
                required: ["command"]
            }
        }
    }
];

let chatHistory = [{ role: 'system', content: SYSTEM_PROMPT }];
let globalCallbacks = {}; // { onText, onDone, onBackgroundResult }

function initializeAgent(callbacks) {
    globalCallbacks = callbacks;
    // Reset history keeping only the system prompt
    chatHistory = [{ role: 'system', content: SYSTEM_PROMPT }];
    console.log("Agent initialized with OpenRouter + Groq Whisper architecture.");
}

/**
 * Stream a response from the LLM, calling onChunk for each text piece.
 * Handles tool calls automatically and fires background tasks asynchronously.
 */
async function streamAgentResponse(userMessage, onChunk, onDone) {
    if (userMessage) chatHistory.push({ role: 'user', content: userMessage });

    // Try each free model in order until one works
    let stream;
    let usedModel = null;
    for (const model of FREE_MODELS) {
        try {
            console.log(`[LLM] Trying model: ${model}`);
            stream = await openrouter.chat.completions.create({
                model,
                messages: chatHistory,
                tools: tools,
                tool_choice: 'auto',
                stream: true,
                max_tokens: 512,
            });
            usedModel = model;
            break;
        } catch (err) {
            console.warn(`[LLM] Model ${model} failed (${err.status || err.message}), trying next...`);
            continue;
        }
    }

    if (!stream) {
        const msg = 'All free models are currently rate-limited. Please try again in a minute.';
        onChunk(msg); onDone(msg); return;
    }

    console.log(`[LLM] Streaming from: ${usedModel}`);

    try {
        let fullContent = '';
        let toolCallAccumulator = {};

        for await (const chunk of stream) {
            const delta = chunk.choices[0]?.delta;
            if (!delta) continue;

            if (delta.content) {
                fullContent += delta.content;
                onChunk(delta.content);
            }

            if (delta.tool_calls) {
                for (const tc of delta.tool_calls) {
                    const idx = tc.index ?? 0;
                    if (!toolCallAccumulator[idx]) {
                        toolCallAccumulator[idx] = { id: '', name: '', arguments: '' };
                    }
                    if (tc.id) toolCallAccumulator[idx].id = tc.id;
                    if (tc.function?.name) toolCallAccumulator[idx].name = tc.function.name;
                    if (tc.function?.arguments) toolCallAccumulator[idx].arguments += tc.function.arguments;
                }
            }
        }

        // Process any accumulated tool calls
        const toolCalls = Object.values(toolCallAccumulator);
        if (toolCalls.length > 0) {
            chatHistory.push({ role: 'assistant', content: fullContent || null, tool_calls: toolCalls.map(tc => ({
                id: tc.id,
                type: 'function',
                function: { name: tc.name, arguments: tc.arguments }
            }))});

            for (const tc of toolCalls) {
                let args;
                try { args = JSON.parse(tc.arguments); } catch(e) { args = {}; }

                if (tc.name === 'execute_shell') {
                    const command = args.command;
                    onChunk(` Running: ${command}`);
                    try {
                        const output = await executeShellCommand(command);
                        chatHistory.push({ role: 'tool', tool_call_id: tc.id, content: output });
                        await streamAgentResponse(null, onChunk, onDone);
                        return;
                    } catch (err) {
                        if (err.message.includes('TOOL_GUARD_BLOCK')) {
                            if (globalCallbacks.onConfirmRequired) globalCallbacks.onConfirmRequired(command);
                            chatHistory.push({ role: 'tool', tool_call_id: tc.id, content: 'Requires user confirmation.' });
                        } else {
                            chatHistory.push({ role: 'tool', tool_call_id: tc.id, content: `Error: ${err.message}` });
                        }
                    }

                } else if (tc.name === 'execute_background_task') {
                    const command = args.command;
                    await executeBackgroundTask(command, async (taskId, cmd, output, code) => {
                        console.log(`[BG] Task ${taskId} done.`);
                        const notif = `Background task done. Command: "${cmd}". Exit code: ${code}. Output: ${output.substring(0, 500)}`;
                        chatHistory.push({ role: 'user', content: notif });
                        if (globalCallbacks.onBackgroundResult) await globalCallbacks.onBackgroundResult(notif);
                    });
                    chatHistory.push({ role: 'tool', tool_call_id: tc.id, content: 'Background task started.' });
                    await streamAgentResponse(null, onChunk, onDone);
                    return;
                }
            }
        } else {
            chatHistory.push({ role: 'assistant', content: fullContent });
        }

        onDone(fullContent);

    } catch (err) {
        console.error('[LLM] Streaming error:', err.status, err.message);
        const errMsg = 'I had trouble connecting to my thinking module. Please try again.';
        onChunk(errMsg);
        onDone(errMsg);
    }
}


async function executeConfirmedCommand(command) {
    try {
        const output = await executeShellCommand(command, true);
        chatHistory.push({ role: 'user', content: `Confirmed command executed. Output: ${output}` });
        return output;
    } catch (err) {
        return `Execution failed: ${err.message}`;
    }
}

function resetHistory() {
    chatHistory = [{ role: 'system', content: SYSTEM_PROMPT }];
}

module.exports = {
    initializeAgent,
    streamAgentResponse,
    executeConfirmedCommand,
    resetHistory,
};
