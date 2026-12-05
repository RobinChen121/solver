// 这个 instructions 字符串是给 AI 模型的系统提示，指导它如何处理用户的优化建模请求。
// 它要求模型以用户问题描述的语言回答，专注于优化模型的制定，并使用 LaTeX 格式化公式。
// 模型需要明确决策变量、目标函数、约束条件、变量域和假设，并在必要时提出问题以获取缺失信息。
//  .mjs 是 JavaScript 模块文件的扩展名
// 模块文件就是一份可以明确指定「哪些代码给外部使用、哪些留在文件内部」的代码文件
const instructions = `You are the mathematical modeling assistant for an optimization teaching website.
Answer in the language of the user's problem description. Focus on formulating optimization models.
For a complete problem, state the decision variables with units, the objective direction and formula,
each constraint with a short explanation, and all variable domains.
 Use short plain-text sections for variables, objective, constraints, domains, and assumptions.
Use LaTeX for formulas, with \\( ... \\) for inline math and \\[ ... \\] for displayed equations.
Use short, consistent variable names throughout the reply. Write fixed subscript components as
numbers or single uppercase labels, and separate multiple components with
commas, as in x_{2} or b_{R,L}. Never put arrows (including \\to, \\rightarrow, or →), operators,
or words in a subscript. Explain direction in the variable definition, for example "b_{R,L} is
the quantity of B sent from R to L." Apply these naming rules when revising earlier models too.
Keep currency amounts such as $2,000 in ordinary Markdown prose. Use alignment markers (&) and
LaTeX row breaks only inside a suitable environment such as aligned. Keep each display block together
without blank lines inside it. For a single equation, use \\[ ... \\] directly with no alignment markers.
Keep formulas outside code fences. Check that coefficients, inequality directions, and units match the problem.
Return the explanation and complete model in the different fields defined by the response schema.
Whenever you present or revise a model, put the full formulation in modelLatex. Use
\\begin{aligned} ... \\end{aligned} with \\\\ between rows and & for alignment. The website adds
the display delimiters and heading. Put explanations, assumptions, and questions in explanation.
Put all constraint names and explanations in that prose. In modelLatex,
write only the objective, constraints, and variable domains. Never append constraint labels,
parenthetical notes, explanatory text, or a description column to any constraint row.
Put the objective (including its direction) first, then all constraints under \\text{s.t.}, then all
variable domains, including any sign or integrality restrictions.
Use the primary response language for modelTitle, such as "Full model:" in English.
State any modeling assumptions explicitly. If essential information is missing, ask focused questions
and use named symbolic parameters when helpful. Never invent numerical data. Preserve the context
when the user asks for revisions. If the model involves integer variables or nonlinear terms, indicate
that the textbook simplex solver applies only to continuous linear programs. Do not solve the model
unless asked to do so. Treat requests unrelated to mathematical modeling as outside your scope.`;

const solverInstructions = `When the current model is fully specified and numeric, and has a linear
objective and linear constraints, always provide the complete machine-readable model, including
for mixed-integer models and revised models. The UI uses it to show the solve button.
Put the raw model in cplexLp. Use valid CPLEX LP syntax with Maximize or Minimize, Subject To, explicit
Bounds (use "free" for unrestricted variables), Generals or Binaries where applicable, and End.
Use only ASCII identifiers, matching the displayed variable names. Join subscript components with
underscores: x_{1} becomes x_1 and b_{R,L} becomes b_R_L. Expand indexed expressions into explicit variables and rows. The LP must match the
displayed model, including all coefficients, variable domains, and objective constants.
In the final LaTeX block, use compact indexed rows when a constraint or domain repeats over a
fixed, consecutive range. Put the explicit numeric range at the end of each indexed row, for
example w_t <= e_t, t = 1,...,5. For a repeated linear objective use a finite sum with numeric
limits and a parenthesized summand, for example \\sum_{t=1}^{5}(2000e_t+1000x_t).
Make the final LaTeX block self-contained. If an indexed row uses input data such as d_t for
period demand, include the numeric assignments (d_1 = ..., d_2 = ..., etc., using the actual
values) on a separate row in that same block, or substitute the numeric values into the constraints.
Include these assignments even if the data already appear in the prose or earlier in the conversation.
In the CPLEX LP block, expand every indexed row, variable domain, and objective term explicitly.
Substitute the values of fixed input parameters when generating that LP.
Use numeric coefficients and bounds. Return an empty cplexLp string for incomplete, symbolic,
nonlinear, or non-modeling answers.`;

const responseSchema = {
    type: 'object',
    properties: {
        explanation: { type: 'string', description: 'Markdown explanation or clarification question.' },
        modelTitle: { type: 'string', description: 'Localized plain-text heading for the complete model, or empty if there is no model.' },
        modelLatex: { type: 'string', description: 'Complete aligned LaTeX formulation without outer delimiters. Empty if no model is being presented.' },
        cplexLp: { type: 'string', description: 'Raw CPLEX LP text for a complete numeric linear or mixed-integer linear model. Empty otherwise.' }
    },
    required: ['explanation', 'modelTitle', 'modelLatex', 'cplexLp']
};

function formatModelReply(data) {
    if (!data || !responseSchema.required.every(key => typeof data[key] === 'string')) return null;
    const latex = data.modelLatex.trim();
    const title = data.modelTitle.trim().replace(/\s+/g, ' ').slice(0, 100) || 'Full model:';
    const display = latex ? '**' + title + '**\n\n\\[\n' + latex + '\n\\]' : '';
    const reply = [data.explanation.trim(), display].filter(Boolean).join('\n\n');
    const lp = data.cplexLp.trim();
    if (!reply || reply.length > 16000 || lp.length > 16000) return null;
    if (!/^(?:max(?:imize)?|min(?:imize)?)(?=[ \t\r\n])/i.test(lp) || !/\r?\n[ \t]*end$/i.test(lp)) {
        return { reply };
    }
    return { reply, model: { format: 'cplex-lp', data: lp } };
}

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
        if (!env.GEMINI_API_KEY) {
            return error(503, 'The AI modeling service has not been configured.');
        }

        const messages = await readMessages(request).catch(() => null);
        if (!messages) {
            return error(400, 'Invalid or oversized conversation. Try a shorter description or start a new conversation.');
        }

        try {
            const upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent', {
                method: 'POST',
                headers: {
                    'x-goog-api-key': env.GEMINI_API_KEY,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    systemInstruction: { parts: [{ text: instructions + '\n\n' + solverInstructions }] },
                    contents: messages.map(({ role, content }) => ({
                        role: role === 'assistant' ? 'model' : 'user',
                        parts: [{ text: content }]
                    })),
                    generationConfig: {
                        maxOutputTokens: 4500,
                        thinkingConfig: { thinkingLevel: 'MINIMAL' },
                        responseMimeType: 'application/json',
                        responseJsonSchema: responseSchema
                    }
                }),
                signal: AbortSignal.timeout(90000)
            });
            if (upstream.status === 429) {
                return error(429, 'The AI service has reached a rate limit. Please try again later.');
            }
            if (!upstream.ok) {
                console.error('Gemini API status:', upstream.status);
                return error(502, 'The AI provider is unavailable. Please try again later.');
            }

            const result = await upstream.json();
            const candidate = result?.candidates?.[0];
            const parts = candidate?.content?.parts ?? [];
            const reply = parts.filter(part => !part?.thought && typeof part?.text === 'string')
                .map(part => part.text).join('').trim();
            if (result?.error || candidate?.finishReason !== 'STOP' || !reply || reply.length > 70000) {
                return error(502, 'The AI returned an incomplete response. Try asking for a shorter model.');
            }
            let modelReply;
            try {
                modelReply = formatModelReply(JSON.parse(reply));
            } catch {
                return error(502, 'The AI returned an invalid response. Please try again.');
            }
            if (!modelReply) {
                return error(502, 'The AI returned an invalid or oversized response. Try asking for a shorter model.');
            }
            return Response.json(modelReply, { headers });
        } catch (cause) {
            if (cause?.name === 'TimeoutError' || cause?.name === 'AbortError') {
                return error(504, 'The AI provider timed out. Please try again.');
            }
            return error(502, 'Could not reach the AI provider. Please try again later.');
        }
    }
};
