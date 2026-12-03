import { createServer } from 'node:http';

const { OPENAI_API_KEY, OPENAI_MODEL = 'gpt-4.1-mini',
    MODELING_ORIGIN = 'http://localhost:4000', PORT = '8787' } = process.env;

const instructions = `You are the mathematical modeling assistant for an optimization teaching website.
Answer in the language of the user's problem description. Focus on formulating optimization models.
For a complete problem, state the decision variables with units, the objective direction and formula,
each constraint with a short explanation, and all variable domains. Prefer clear plain-text formulas.
State any modeling assumptions explicitly. If essential information is missing, ask focused questions
and use named symbolic parameters when helpful. Never invent numerical data. Preserve the context
when the user asks for revisions. If the model involves integer variables or nonlinear terms, indicate
that the textbook simplex solver applies only to continuous linear programs. Do not solve the model
unless asked to do so. Treat requests unrelated to mathematical modeling as outside your scope.`;

function send(response, status, body) {
    response.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
    });
    response.end(JSON.stringify(body));
}

async function readMessages(request) {
    let bytes = 0;
    const chunks = [];
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        bytes += chunk.length;
        if (bytes > 128 * 1024) {
            request.resume();
            return null;
        }
        chunks.push(chunk);
    }
    const { messages } = JSON.parse(Buffer.concat(chunks).toString('utf8')) ?? {};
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

const server = createServer(async (request, response) => {
    if (request.url !== '/api/ai-modeling') {
        return send(response, 404, { error: 'Endpoint not found.' });
    }

    const origin = request.headers.origin;
    if (origin && origin !== MODELING_ORIGIN) {
        return send(response, 403, { error: 'Origin not allowed.' });
    }
    if (origin) {
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Vary', 'Origin');
    }
    if (request.method === 'OPTIONS') {
        response.writeHead(204, {
            'Access-Control-Allow-Methods': 'POST',
            'Access-Control-Allow-Headers': 'Content-Type'
        });
        return response.end();
    }
    if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST, OPTIONS');
        return send(response, 405, { error: 'Use POST to send a modeling message.' });
    }
    if (!OPENAI_API_KEY) {
        return send(response, 503, { error: 'The AI modeling service has not been configured.' });
    }

    const messages = await readMessages(request).catch(() => null);
    if (!messages) {
        return send(response, 400, { error: 'Invalid or oversized conversation. Try a shorter description or start a new conversation.' });
    }

    try {
        const upstream = await fetch('https://api.openai.com/v1/responses', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + OPENAI_API_KEY, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: OPENAI_MODEL,
                instructions,
                input: messages,
                max_output_tokens: 2000,
                store: false
            }),
            signal: AbortSignal.timeout(35000)
        });
        if (!upstream.ok) {
            console.error('OpenAI Responses API status:', upstream.status);
            return send(response, 502, { error: 'The AI provider is unavailable. Please try again later.' });
        }

        const result = await upstream.json();
        const reply = (result.output ?? [])
            .filter(item => item.type === 'message')
            .flatMap(item => item.content)
            .map(part => part.type === 'output_text' ? part.text : part.refusal)
            .filter(Boolean)
            .join('\n')
            .trim();
        if (result.status !== 'completed' || !reply || reply.length > 16000) {
            return send(response, 502, { error: 'The AI returned an incomplete response. Try asking for a shorter model.' });
        }

        return send(response, 200, { reply });
    } catch {
        return send(response, 502, { error: 'Could not reach the AI provider. Please try again later.' });
    }
});

server.listen(Number(PORT), () => console.log('AI modeling API listening on port ' + server.address().port));
