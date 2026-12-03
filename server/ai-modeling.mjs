const instructions = `You are the mathematical modeling assistant for an optimization teaching website.
Answer in the language of the user's problem description. Focus on formulating optimization models.
For a complete problem, state the decision variables with units, the objective direction and formula,
each constraint with a short explanation, and all variable domains. Use short plain-text sections for variables, objective, constraints, domains, and assumptions.
Use LaTeX for formulas, with \\( ... \\) for inline math and \\[ ... \\] for displayed equations.
Keep formulas outside code fences. Check that coefficients, inequality directions, and units match the problem.
State any modeling assumptions explicitly. If essential information is missing, ask focused questions
and use named symbolic parameters when helpful. Never invent numerical data. Preserve the context
when the user asks for revisions. If the model involves integer variables or nonlinear terms, indicate
that the textbook simplex solver applies only to continuous linear programs. Do not solve the model
unless asked to do so. Treat requests unrelated to mathematical modeling as outside your scope.`;

const maxBodyBytes = 512 * 1024;

async function readMessages(request) {
    if (!request.body || Number(request.headers.get('Content-Length')) > maxBodyBytes) return null;

    const reader = request.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let bytes = 0;
    let body = '';
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > maxBodyBytes) {
                await reader.cancel();
                return null;
            }
            body += decoder.decode(value, { stream: true });
        }
    } finally {
        reader.releaseLock();
    }

    const { messages } = JSON.parse(body + decoder.decode()) ?? {};
    if (!Array.isArray(messages) || messages.length < 1 || messages.length > 9 ||
        messages.length % 2 !== 1) return null;

    const valid = messages.every((message, index) => {
        const role = index % 2 === 0 ? 'user' : 'assistant';
        return message?.role === role && typeof message.content === 'string' &&
            message.content.trim().length > 0 &&
            message.content.length <= (role === 'user' ? 4000 : 16000);
    });
    return valid ? messages.map(({ role, content }) => ({ role, content })) : null;
}

export default {
    async fetch(request, env) {
        const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' });
        const error = (status, message) => Response.json({ error: message }, { status, headers });

        if (new URL(request.url).pathname !== '/api/ai-modeling') {
            return error(404, 'Endpoint not found.');
        }

        const origin = request.headers.get('Origin');
        if (origin && origin !== env.MODELING_ORIGIN) {
            return error(403, 'Origin not allowed.');
        }
        if (origin) headers.set('Access-Control-Allow-Origin', origin);

        if (request.method === 'OPTIONS') {
            headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
            headers.set('Access-Control-Allow-Headers', 'Content-Type');
            return new Response(null, { status: 204, headers });
        }
        if (request.method !== 'POST') {
            headers.set('Allow', 'POST, OPTIONS');
            return error(405, 'Use POST to send a modeling message.');
        }
        const contentType = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
        if (contentType !== 'application/json') {
            return error(415, 'Send the conversation as JSON.');
        }
        if (!env.OPENROUTER_API_KEY) {
            return error(503, 'The AI modeling service has not been configured.');
        }

        const messages = await readMessages(request).catch(() => null);
        if (!messages) {
            return error(400, 'Invalid or oversized conversation. Try a shorter description or start a new conversation.');
        }

        try {
            const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                method: 'POST',
                headers: {
                    Authorization: 'Bearer ' + env.OPENROUTER_API_KEY,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: 'openrouter/free',
                    messages: [{ role: 'system', content: instructions }, ...messages],
                    max_tokens: 3000
                }),
                signal: AbortSignal.timeout(35000)
            });
            if (upstream.status === 429) {
                return error(429, 'The free AI service has reached a rate limit. Please try again later.');
            }
            if (!upstream.ok) {
                console.error('OpenRouter API status:', upstream.status);
                return error(502, 'The AI provider is unavailable. Please try again later.');
            }

            const result = await upstream.json();
            const choice = result?.choices?.[0];
            const content = choice?.message?.content;
            const reply = typeof content === 'string' ? content.trim() : '';
            if (result?.error || choice?.finish_reason !== 'stop' || !reply || reply.length > 16000) {
                return error(502, 'The AI returned an incomplete response. Try asking for a shorter model.');
            }
            return Response.json({ reply }, { headers });
        } catch (cause) {
            if (cause?.name === 'TimeoutError' || cause?.name === 'AbortError') {
                return error(504, 'The AI provider timed out. Please try again.');
            }
            return error(502, 'Could not reach the AI provider. Please try again later.');
        }
    }
};
